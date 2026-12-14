import {
  addDaysToDateString,
  formatTime12h,
  parseLocalDate,
  sortShiftsChronologically,
  timeStringToMinutes,
  toLocalDateString,
} from '@/lib/staff-helpers';
import type {
  AppSettings,
  ApprovalStatus,
  AttendanceLog,
  CanonicalAttendanceStatus,
  StaffShift,
} from '@/types/database';

export const MAX_OPEN_SHIFT_HOURS = 20;

export interface AttendanceRules {
  full_day_hours: number;
  half_day_hours: number;
  grace_minutes: number;
  day_cutoff_time: string; // 'HH:MM' 24h local time (default '06:00')
}

export const DEFAULT_ATTENDANCE_RULES: AttendanceRules = {
  full_day_hours: 8,
  half_day_hours: 4,
  grace_minutes: 10,
  day_cutoff_time: '06:00',
};

export function normalizeDayCutoffTime(raw?: string | null): string {
  const trimmed = (raw || '').trim();
  const match = /^(\d{1,2}):(\d{2})/.exec(trimmed);
  if (!match) return DEFAULT_ATTENDANCE_RULES.day_cutoff_time;
  const h = Number(match[1]);
  const m = Number(match[2]);
  if (!Number.isFinite(h) || !Number.isFinite(m) || h < 0 || h > 23 || m < 0 || m > 59) {
    return DEFAULT_ATTENDANCE_RULES.day_cutoff_time;
  }
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export function formatCutoffTimeLabel(time24?: string | null): string {
  return formatTime12h(normalizeDayCutoffTime(time24));
}

export function normalizeAttendanceRules(
  raw?: Partial<
    Pick<AppSettings, 'full_day_hours' | 'half_day_hours' | 'grace_minutes' | 'day_cutoff_time'>
  > | null
): AttendanceRules {
  const fullRaw = Number(raw?.full_day_hours);
  const fullDayHours =
    Number.isFinite(fullRaw) && fullRaw > 0 && fullRaw <= 24
      ? Number(fullRaw.toFixed(2))
      : DEFAULT_ATTENDANCE_RULES.full_day_hours;

  const halfRaw = Number(raw?.half_day_hours);
  const defaultHalf = Math.min(DEFAULT_ATTENDANCE_RULES.half_day_hours, Number((fullDayHours / 2).toFixed(2)));
  const halfDayHours =
    Number.isFinite(halfRaw) && halfRaw > 0 && halfRaw < fullDayHours
      ? Number(halfRaw.toFixed(2))
      : defaultHalf;

  const graceRaw = Number(raw?.grace_minutes);
  const graceMinutes =
    Number.isFinite(graceRaw) && graceRaw >= 0 && graceRaw <= 180
      ? Math.round(graceRaw)
      : DEFAULT_ATTENDANCE_RULES.grace_minutes;

  const dayCutoffTime = normalizeDayCutoffTime(raw?.day_cutoff_time);

  return {
    full_day_hours: fullDayHours,
    half_day_hours: halfDayHours,
    grace_minutes: graceMinutes,
    day_cutoff_time: dayCutoffTime,
  };
}

/**
 * Determines whether an unclosed Punch-In record (`punch_out_time` is null)
 * is still eligible for Punch Out.
 * - Same calendar day: always eligible.
 * - Previous calendar day (yesterday): eligible while current local time is before
 *   the configured `day_cutoff_time` (default 06:00 AM) AND total elapsed duration
 *   from `punch_in_time` does not exceed MAX_OPEN_SHIFT_HOURS (20 hours).
 */
export function isOpenLogStillPunchOutEligible(
  log: Pick<AttendanceLog, 'date' | 'punch_in_time' | 'punch_out_time'>,
  rules: AttendanceRules = DEFAULT_ATTENDANCE_RULES,
  now: Date = new Date()
): boolean {
  if (!log.punch_in_time || log.punch_out_time) return false;

  const todayStr = toLocalDateString(now);
  if (log.date === todayStr) return true;

  const yesterdayStr = addDaysToDateString(todayStr, -1);
  if (log.date !== yesterdayStr) return false;

  const punchInMs = new Date(log.punch_in_time).getTime();
  if (!Number.isFinite(punchInMs)) return false;

  const elapsedMs = now.getTime() - punchInMs;
  if (elapsedMs < 0 || elapsedMs > MAX_OPEN_SHIFT_HOURS * 3600 * 1000) {
    return false;
  }

  const cutoffMinutes = timeStringToMinutes(normalizeDayCutoffTime(rules.day_cutoff_time));
  const nowMinutes = now.getHours() * 60 + now.getMinutes();

  return nowMinutes < cutoffMinutes;
}

export function getLogShiftSlot(log: Pick<AttendanceLog, 'shift_slot'>): number {
  const n = Number(log.shift_slot);
  return Number.isFinite(n) && n >= 1 ? Math.round(n) : 1;
}

export function sortAttendanceLogsBySlot(logs: AttendanceLog[]): AttendanceLog[] {
  return [...logs].sort((a, b) => {
    const slotDiff = getLogShiftSlot(a) - getLogShiftSlot(b);
    if (slotDiff !== 0) return slotDiff;
    const aMs = a.punch_in_time ? new Date(a.punch_in_time).getTime() : 0;
    const bMs = b.punch_in_time ? new Date(b.punch_in_time).getTime() : 0;
    return aMs - bMs;
  });
}

export function sortStaffShiftsOrdered(shifts: StaffShift[]): StaffShift[] {
  return [...shifts].sort((a, b) => {
    const orderA = a.shift_order ?? 999;
    const orderB = b.shift_order ?? 999;
    if (orderA !== orderB) return orderA - orderB;
    return timeStringToMinutes(a.start_time) - timeStringToMinutes(b.start_time);
  });
}

export function matchLogToShift(
  log: Pick<AttendanceLog, 'shift_id' | 'shift_slot'>,
  dayShifts: StaffShift[]
): StaffShift | null {
  if (dayShifts.length === 0) return null;
  const ordered = sortStaffShiftsOrdered(dayShifts);
  if (log.shift_id) {
    const byId = ordered.find((s) => s.id === log.shift_id);
    if (byId) return byId;
  }
  const slot = getLogShiftSlot(log);
  const byOrder = ordered.find((s) => (s.shift_order ?? 0) === slot);
  if (byOrder) return byOrder;
  return ordered[slot - 1] ?? ordered[0] ?? null;
}

/**
 * Finds the most recent active open attendance record (today or eligible yesterday
 * overnight shift) for the user, supporting multiple shift slots per day.
 */
export function findActiveOpenAttendanceLog(
  logs: AttendanceLog[],
  rules: AttendanceRules = DEFAULT_ATTENDANCE_RULES,
  now: Date = new Date()
): AttendanceLog | null {
  const candidates = logs.filter((log) => isOpenLogStillPunchOutEligible(log, rules, now));
  if (candidates.length === 0) return null;

  candidates.sort((a, b) => {
    if (a.date !== b.date) return b.date.localeCompare(a.date);
    const slotDiff = getLogShiftSlot(b) - getLogShiftSlot(a);
    if (slotDiff !== 0) return slotDiff;
    const aMs = a.punch_in_time ? new Date(a.punch_in_time).getTime() : 0;
    const bMs = b.punch_in_time ? new Date(b.punch_in_time).getTime() : 0;
    return bMs - aMs;
  });

  return candidates[0];
}

export function formatHoursCompact(hours: number): string {
  const rounded = Number(Number(hours || 0).toFixed(2));
  return `${rounded}h`;
}

export function formatHoursAsHHMM(hours: number): string {
  const totalMins = Math.max(0, Math.round(Number(hours || 0) * 60));
  const h = Math.floor(totalMins / 60);
  const m = totalMins % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export function formatMinutesAsDuration(minutes: number): string {
  const safe = Math.max(0, Math.round(minutes));
  const h = Math.floor(safe / 60);
  const m = safe % 60;
  if (h === 0) return `${m}m`;
  if (m === 0) return `${h}h 0m`;
  return `${h}h ${m}m`;
}

export function isShiftOpen(shift: Pick<StaffShift, 'shift_name' | 'is_open_shift'>): boolean {
  if (shift.is_open_shift) return true;
  return shift.shift_name.trim().toLowerCase() === 'open shift';
}

function parseLocalDateTime(dateStr: string, time24: string): Date {
  const d = parseLocalDate(dateStr);
  const [hStr, mStr] = time24.split(':');
  const h = Number(hStr);
  const m = Number(mStr ?? 0);
  return new Date(
    d.getFullYear(),
    d.getMonth(),
    d.getDate(),
    Number.isFinite(h) ? h : 0,
    Number.isFinite(m) ? m : 0,
    0,
    0
  );
}

export function getFixedShiftsForDate(shifts: StaffShift[], dateStr: string): StaffShift[] {
  const dayShifts = shifts.filter((s) => s.shift_date === dateStr && !isShiftOpen(s));
  return sortShiftsChronologically(dayShifts);
}

export function calculateSpannedBreakMinutes(
  punchInMs: number,
  punchOutMs: number,
  fixedShifts: StaffShift[]
): number {
  if (fixedShifts.length < 2 || punchOutMs <= punchInMs) return 0;
  let totalGapMinutes = 0;

  for (let i = 1; i < fixedShifts.length; i += 1) {
    const prev = fixedShifts[i - 1];
    const next = fixedShifts[i];
    const gapStartMs = parseLocalDateTime(prev.shift_date, prev.end_time).getTime();
    const gapEndMs = parseLocalDateTime(next.shift_date, next.start_time).getTime();

    if (gapEndMs > gapStartMs) {
      const overlapStart = Math.max(punchInMs, gapStartMs);
      const overlapEnd = Math.min(punchOutMs, gapEndMs);
      if (overlapEnd > overlapStart) {
        totalGapMinutes += Math.round((overlapEnd - overlapStart) / 60000);
      }
    }
  }

  return Math.max(0, totalGapMinutes);
}

export function computePunchInLateCheck(
  punchInDate: Date,
  dayShifts: StaffShift[],
  graceMinutes: number,
  dateStr: string
): { isLate: boolean; lateMinutes: number } {
  const fixedShifts = sortShiftsChronologically(dayShifts.filter((s) => !isShiftOpen(s)));
  if (fixedShifts.length === 0) {
    // Open Shift skips fixed-shift late checks
    return { isLate: false, lateMinutes: 0 };
  }

  const earliest = fixedShifts[0];
  const shiftStartMs = parseLocalDateTime(dateStr, earliest.start_time).getTime();
  const diffMinutes = Math.floor((punchInDate.getTime() - shiftStartMs) / 60000);

  if (diffMinutes > graceMinutes) {
    return { isLate: true, lateMinutes: diffMinutes };
  }
  return { isLate: false, lateMinutes: 0 };
}

export function computePunchOutEarlyCheck(
  punchOutDate: Date,
  dayShifts: StaffShift[],
  graceMinutes: number,
  dateStr: string
): { isEarly: boolean; earlyMinutes: number } {
  const fixedShifts = sortShiftsChronologically(dayShifts.filter((s) => !isShiftOpen(s)));
  if (fixedShifts.length === 0) {
    // Open Shift skips fixed-shift early checks
    return { isEarly: false, earlyMinutes: 0 };
  }

  const latest = fixedShifts[fixedShifts.length - 1];
  const startMins = timeStringToMinutes(latest.start_time);
  const endMins = timeStringToMinutes(latest.end_time);
  const endDateStr = endMins <= startMins ? addDaysToDateString(dateStr, 1) : dateStr;

  const shiftEndMs = parseLocalDateTime(endDateStr, latest.end_time).getTime();
  const earlyMinutes = Math.floor((shiftEndMs - punchOutDate.getTime()) / 60000);

  if (earlyMinutes > graceMinutes) {
    return { isEarly: true, earlyMinutes };
  }
  return { isEarly: false, earlyMinutes: 0 };
}

export interface EvaluatedAttendance {
  attendanceStatus: CanonicalAttendanceStatus;
  displayLabel: 'Full Day' | 'Half Day' | 'Invalid' | 'Absent' | 'Active Shift';
  isActiveShift: boolean;
  isInvalid: boolean;
  isMissingPunchOut: boolean;
  isLate: boolean;
  lateMinutes: number;
  isEarly: boolean;
  earlyMinutes: number;
  workedMinutes: number;
  breakMinutes: number;
  statusReason: string;
}

export function computePunchOutEvaluation(params: {
  punchInIso: string;
  punchOutIso: string;
  dateStr: string;
  dayShifts: StaffShift[];
  rules: AttendanceRules;
  explicitBreakMinutes?: number | null;
  targetShift?: StaffShift | null;
  otherCompletedWorkedMinutes?: number;
}): {
  attendanceStatus: CanonicalAttendanceStatus;
  statusReason: string;
  workedMinutes: number;
  combinedWorkedMinutes: number;
  breakMinutes: number;
  isLate: boolean;
  lateMinutes: number;
  isEarly: boolean;
  earlyMinutes: number;
} {
  const {
    punchInIso,
    punchOutIso,
    dateStr,
    dayShifts,
    rules,
    explicitBreakMinutes,
    targetShift,
    otherCompletedWorkedMinutes = 0,
  } = params;
  const punchInDate = new Date(punchInIso);
  const punchOutDate = new Date(punchOutIso);
  const inMs = punchInDate.getTime();
  const outMs = punchOutDate.getTime();

  const shiftScope = targetShift ? [targetShift] : dayShifts;
  const fixedShifts = sortShiftsChronologically(shiftScope.filter((s) => !isShiftOpen(s)));
  const grossMinutes =
    Number.isFinite(inMs) && Number.isFinite(outMs) && outMs > inMs
      ? Math.round((outMs - inMs) / 60000)
      : 0;

  const breakMinutes =
    explicitBreakMinutes != null && Number(explicitBreakMinutes) > 0
      ? Math.round(Number(explicitBreakMinutes))
      : targetShift
        ? 0
        : calculateSpannedBreakMinutes(inMs, outMs, fixedShifts);

  const workedMinutes = Math.max(0, grossMinutes - breakMinutes);
  const combinedWorkedMinutes = workedMinutes + Math.max(0, Math.round(otherCompletedWorkedMinutes));
  const fullDayMinutes = Math.round(rules.full_day_hours * 60);
  const halfDayMinutes = Math.round(rules.half_day_hours * 60);

  let attendanceStatus: CanonicalAttendanceStatus = 'present';
  let statusReason = '';

  if (combinedWorkedMinutes >= fullDayMinutes) {
    attendanceStatus = 'present';
  } else if (combinedWorkedMinutes >= halfDayMinutes) {
    attendanceStatus = 'half_day';
  } else {
    attendanceStatus = 'invalid';
    statusReason = 'Minimum duty hours not completed';
  }

  const lateCheck = computePunchInLateCheck(punchInDate, shiftScope, rules.grace_minutes, dateStr);
  const earlyCheck = computePunchOutEarlyCheck(
    punchOutDate,
    shiftScope,
    rules.grace_minutes,
    dateStr
  );

  return {
    attendanceStatus,
    statusReason,
    workedMinutes,
    combinedWorkedMinutes,
    breakMinutes,
    isLate: lateCheck.isLate,
    lateMinutes: lateCheck.lateMinutes,
    isEarly: earlyCheck.isEarly,
    earlyMinutes: earlyCheck.earlyMinutes,
  };
}

export function evaluateAttendanceLog(
  log: AttendanceLog,
  allShifts: StaffShift[],
  rules: AttendanceRules,
  todayStr: string,
  now: Date = new Date()
): EvaluatedAttendance {
  const dayShifts = allShifts.filter(
    (s) => s.shift_date === log.date && s.user_id === log.user_id
  );
  const matchedShift =
    log.shift_id || getLogShiftSlot(log) > 1 ? matchLogToShift(log, dayShifts) : null;
  const effectiveShifts = matchedShift ? [matchedShift] : dayShifts;
  const fixedShifts = sortShiftsChronologically(effectiveShifts.filter((s) => !isShiftOpen(s)));

  // Respect explicit Admin overrides
  const isAdminOverride = log.status_reason === 'Updated by Admin';

  if (log.approval_status === 'rejected') {
    return {
      attendanceStatus: 'invalid',
      displayLabel: 'Invalid',
      isActiveShift: false,
      isInvalid: true,
      isMissingPunchOut: false,
      isLate: Boolean(log.is_late || log.status === 'late'),
      lateMinutes: Number(log.late_minutes || 0),
      isEarly: Boolean(log.is_early),
      earlyMinutes: Number(log.early_minutes || 0),
      workedMinutes: Number(log.worked_minutes || 0),
      breakMinutes: Number(log.break_minutes || 0),
      statusReason: log.status_reason || 'Attendance rejected by admin',
    };
  }

  if (
    (log.status === 'absent' || log.attendance_status === 'absent') &&
    (!log.punch_in_time || isAdminOverride)
  ) {
    return {
      attendanceStatus: 'absent',
      displayLabel: 'Absent',
      isActiveShift: false,
      isInvalid: false,
      isMissingPunchOut: false,
      isLate: false,
      lateMinutes: 0,
      isEarly: false,
      earlyMinutes: 0,
      workedMinutes: 0,
      breakMinutes: 0,
      statusReason: log.status_reason || '',
    };
  }

  // Missing punch-in (manual entry)
  if (!log.punch_in_time) {
    const manualStatus: CanonicalAttendanceStatus =
      log.attendance_status === 'half_day' || log.status === 'half_day'
        ? 'half_day'
        : log.attendance_status === 'invalid' ||
            log.status === 'invalid' ||
            log.status === 'punch_error'
          ? 'invalid'
          : log.attendance_status === 'absent'
            ? 'absent'
            : 'present';

    return {
      attendanceStatus: manualStatus,
      displayLabel:
        manualStatus === 'half_day'
          ? 'Half Day'
          : manualStatus === 'invalid'
            ? 'Invalid'
            : manualStatus === 'absent'
              ? 'Absent'
              : 'Full Day',
      isActiveShift: false,
      isInvalid: manualStatus === 'invalid',
      isMissingPunchOut: false,
      isLate: Boolean(log.is_late || log.status === 'late'),
      lateMinutes: Number(log.late_minutes || 0),
      isEarly: Boolean(log.is_early),
      earlyMinutes: Number(log.early_minutes || 0),
      workedMinutes:
        log.worked_minutes != null
          ? Number(log.worked_minutes)
          : manualStatus === 'present'
            ? Math.round(rules.full_day_hours * 60)
            : manualStatus === 'half_day'
              ? Math.round(rules.half_day_hours * 60)
              : 0,
      breakMinutes: Number(log.break_minutes || 0),
      statusReason: log.status_reason || '',
    };
  }

  // Punched in, not yet punched out
  if (!log.punch_out_time) {
    const lateCheck =
      fixedShifts.length > 0
        ? computePunchInLateCheck(
            new Date(log.punch_in_time),
            effectiveShifts,
            rules.grace_minutes,
            log.date
          )
        : {
            isLate: Boolean(log.is_late || log.status === 'late'),
            lateMinutes: Number(log.late_minutes || 0),
          };

    const stillOpenForPunchOut = isOpenLogStillPunchOutEligible(log, rules, now);

    if (log.date < todayStr && !isAdminOverride && !stillOpenForPunchOut) {
      return {
        attendanceStatus: 'invalid',
        displayLabel: 'Invalid',
        isActiveShift: false,
        isInvalid: true,
        isMissingPunchOut: true,
        isLate: lateCheck.isLate,
        lateMinutes: lateCheck.lateMinutes,
        isEarly: false,
        earlyMinutes: 0,
        workedMinutes: 0,
        breakMinutes: 0,
        statusReason: log.status_reason || 'Missing punch out',
      };
    }

    const activeStatus: CanonicalAttendanceStatus = isAdminOverride
      ? log.attendance_status || (log.status === 'half_day' ? 'half_day' : 'present')
      : 'present';

    return {
      attendanceStatus: activeStatus,
      displayLabel: stillOpenForPunchOut ? 'Active Shift' : 'Full Day',
      isActiveShift: stillOpenForPunchOut,
      isInvalid: false,
      isMissingPunchOut: false,
      isLate: lateCheck.isLate,
      lateMinutes: lateCheck.lateMinutes,
      isEarly: false,
      earlyMinutes: 0,
      workedMinutes: 0,
      breakMinutes: 0,
      statusReason: '',
    };
  }

  // Complete Punch In + Punch Out
  const computed = computePunchOutEvaluation({
    punchInIso: log.punch_in_time,
    punchOutIso: log.punch_out_time,
    dateStr: log.date,
    dayShifts,
    rules,
    explicitBreakMinutes: log.break_minutes,
    targetShift: matchedShift,
  });

  // Preserve DB late/early flags if no shifts were loaded into context for that log
  const isLate =
    fixedShifts.length > 0 ? computed.isLate : Boolean(log.is_late || log.status === 'late');
  const lateMinutes =
    fixedShifts.length > 0 ? computed.lateMinutes : Number(log.late_minutes || 0);
  const isEarly = fixedShifts.length > 0 ? computed.isEarly : Boolean(log.is_early);
  const earlyMinutes =
    fixedShifts.length > 0 ? computed.earlyMinutes : Number(log.early_minutes || 0);

  let finalStatus: CanonicalAttendanceStatus = computed.attendanceStatus;
  let finalReason = computed.statusReason;

  if (isAdminOverride) {
    finalStatus =
      log.attendance_status ||
      (log.status === 'half_day'
        ? 'half_day'
        : log.status === 'invalid' || log.status === 'punch_error'
          ? 'invalid'
          : log.status === 'absent'
            ? 'absent'
            : 'present');
    finalReason = finalStatus === 'invalid' ? log.status_reason || 'Marked invalid by Admin' : '';
  }

  return {
    attendanceStatus: finalStatus,
    displayLabel:
      finalStatus === 'present'
        ? 'Full Day'
        : finalStatus === 'half_day'
          ? 'Half Day'
          : finalStatus === 'invalid'
            ? 'Invalid'
            : 'Absent',
    isActiveShift: false,
    isInvalid: finalStatus === 'invalid',
    isMissingPunchOut: false,
    isLate,
    lateMinutes,
    isEarly,
    earlyMinutes,
    workedMinutes: computed.workedMinutes,
    breakMinutes: computed.breakMinutes,
    statusReason: finalReason,
  };
}

/**
 * Evaluates all attendance_logs belonging to the same user on a single calendar date.
 * - Single-log days delegate to `evaluateAttendanceLog`.
 * - Multi-shift / split-shift days aggregate combined worked minutes across all shifts
 *   of that date for daily Full Day / Half Day status while computing late/early per shift.
 */
export function evaluateDailyAttendanceLogs(
  dayLogs: AttendanceLog[],
  allShifts: StaffShift[],
  rules: AttendanceRules,
  todayStr: string,
  now: Date = new Date()
): EvaluatedAttendance {
  if (dayLogs.length === 0) {
    return {
      attendanceStatus: 'absent',
      displayLabel: 'Absent',
      isActiveShift: false,
      isInvalid: false,
      isMissingPunchOut: false,
      isLate: false,
      lateMinutes: 0,
      isEarly: false,
      earlyMinutes: 0,
      workedMinutes: 0,
      breakMinutes: 0,
      statusReason: '',
    };
  }

  if (dayLogs.length === 1) {
    return evaluateAttendanceLog(dayLogs[0], allShifts, rules, todayStr, now);
  }

  const orderedLogs = sortAttendanceLogsBySlot(dayLogs);
  const nonRejected = orderedLogs.filter((l) => l.approval_status !== 'rejected');
  if (nonRejected.length === 0) {
    return evaluateAttendanceLog(orderedLogs[0], allShifts, rules, todayStr, now);
  }

  const firstLog = nonRejected[0];
  const dayShifts = allShifts.filter(
    (s) => s.shift_date === firstLog.date && s.user_id === firstLog.user_id
  );

  let totalWorkedMinutes = 0;
  let totalBreakMinutes = 0;
  let anyLate = false;
  let totalLateMinutes = 0;
  let anyEarly = false;
  let totalEarlyMinutes = 0;
  let hasActiveShift = false;
  let hasMissingPunchOut = false;

  for (const log of nonRejected) {
    const matchedShift = matchLogToShift(log, dayShifts);
    const shiftScope = matchedShift ? [matchedShift] : [];
    const fixedScope = shiftScope.filter((s) => !isShiftOpen(s));
    const isAdminOverride = log.status_reason === 'Updated by Admin';

    if (!log.punch_in_time) {
      totalWorkedMinutes += Number(log.worked_minutes || 0);
      totalBreakMinutes += Number(log.break_minutes || 0);
      if (log.is_late || log.status === 'late') {
        anyLate = true;
        totalLateMinutes += Number(log.late_minutes || 0);
      }
      continue;
    }

    if (!log.punch_out_time) {
      const lateCheck =
        fixedScope.length > 0
          ? computePunchInLateCheck(
              new Date(log.punch_in_time),
              shiftScope,
              rules.grace_minutes,
              log.date
            )
          : {
              isLate: Boolean(log.is_late || log.status === 'late'),
              lateMinutes: Number(log.late_minutes || 0),
            };
      if (lateCheck.isLate) {
        anyLate = true;
        totalLateMinutes += lateCheck.lateMinutes;
      }

      if (isOpenLogStillPunchOutEligible(log, rules, now)) {
        hasActiveShift = true;
      } else if (log.date < todayStr && !isAdminOverride) {
        hasMissingPunchOut = true;
      }
      continue;
    }

    const computed = computePunchOutEvaluation({
      punchInIso: log.punch_in_time,
      punchOutIso: log.punch_out_time,
      dateStr: log.date,
      dayShifts,
      rules,
      explicitBreakMinutes: log.break_minutes,
      targetShift: matchedShift,
    });

    totalWorkedMinutes += computed.workedMinutes;
    totalBreakMinutes += computed.breakMinutes;

    const shiftIsLate =
      fixedScope.length > 0 ? computed.isLate : Boolean(log.is_late || log.status === 'late');
    const shiftLateMins =
      fixedScope.length > 0 ? computed.lateMinutes : Number(log.late_minutes || 0);
    const shiftIsEarly = fixedScope.length > 0 ? computed.isEarly : Boolean(log.is_early);
    const shiftEarlyMins =
      fixedScope.length > 0 ? computed.earlyMinutes : Number(log.early_minutes || 0);

    if (shiftIsLate) {
      anyLate = true;
      totalLateMinutes += shiftLateMins;
    }
    if (shiftIsEarly) {
      anyEarly = true;
      totalEarlyMinutes += shiftEarlyMins;
    }
  }

  const fullDayMinutes = Math.round(rules.full_day_hours * 60);
  const halfDayMinutes = Math.round(rules.half_day_hours * 60);

  if (hasActiveShift) {
    const interimStatus: CanonicalAttendanceStatus =
      totalWorkedMinutes >= fullDayMinutes
        ? 'present'
        : totalWorkedMinutes >= halfDayMinutes
          ? 'half_day'
          : 'present';
    return {
      attendanceStatus: interimStatus,
      displayLabel: 'Active Shift',
      isActiveShift: true,
      isInvalid: false,
      isMissingPunchOut: false,
      isLate: anyLate,
      lateMinutes: totalLateMinutes,
      isEarly: anyEarly,
      earlyMinutes: totalEarlyMinutes,
      workedMinutes: totalWorkedMinutes,
      breakMinutes: totalBreakMinutes,
      statusReason: '',
    };
  }

  if (hasMissingPunchOut && totalWorkedMinutes < halfDayMinutes) {
    return {
      attendanceStatus: 'invalid',
      displayLabel: 'Invalid',
      isActiveShift: false,
      isInvalid: true,
      isMissingPunchOut: true,
      isLate: anyLate,
      lateMinutes: totalLateMinutes,
      isEarly: anyEarly,
      earlyMinutes: totalEarlyMinutes,
      workedMinutes: totalWorkedMinutes,
      breakMinutes: totalBreakMinutes,
      statusReason: 'Missing punch out',
    };
  }

  let finalStatus: CanonicalAttendanceStatus = 'present';
  let statusReason = '';
  if (totalWorkedMinutes >= fullDayMinutes) {
    finalStatus = 'present';
  } else if (totalWorkedMinutes >= halfDayMinutes) {
    finalStatus = 'half_day';
  } else {
    finalStatus = 'invalid';
    statusReason = hasMissingPunchOut
      ? 'Missing punch out'
      : 'Minimum duty hours not completed';
  }

  return {
    attendanceStatus: finalStatus,
    displayLabel:
      finalStatus === 'present'
        ? 'Full Day'
        : finalStatus === 'half_day'
          ? 'Half Day'
          : 'Invalid',
    isActiveShift: false,
    isInvalid: finalStatus === 'invalid',
    isMissingPunchOut: hasMissingPunchOut && finalStatus === 'invalid',
    isLate: anyLate,
    lateMinutes: totalLateMinutes,
    isEarly: anyEarly,
    earlyMinutes: totalEarlyMinutes,
    workedMinutes: totalWorkedMinutes,
    breakMinutes: totalBreakMinutes,
    statusReason,
  };
}

export interface AutoApprovalOutcome {
  approvalStatus: ApprovalStatus;
  attendanceStatus: CanonicalAttendanceStatus;
  tier: 'full_day' | 'half_day' | 'pending_hours' | 'pending_location' | 'pending_incomplete';
  toastMessage: string;
  isAutoApproved: boolean;
}

/**
 * Evaluates whether a completed Punch Out qualifies for automatic approval
 * based on configured `full_day_hours` and `half_day_hours` from `app_settings`
 * across combined single or split shifts on that date.
 */
export function computeAutoApprovalOutcome(params: {
  combinedWorkedMinutes: number;
  rules: AttendanceRules;
  isLocationSuspicious?: boolean | null;
  hasPunchOut?: boolean;
}): AutoApprovalOutcome {
  const {
    combinedWorkedMinutes,
    rules,
    isLocationSuspicious = false,
    hasPunchOut = true,
  } = params;

  const fullDayMinutes = Math.round(rules.full_day_hours * 60);
  const halfDayMinutes = Math.round(rules.half_day_hours * 60);

  if (!hasPunchOut) {
    return {
      approvalStatus: 'pending',
      attendanceStatus: 'invalid',
      tier: 'pending_incomplete',
      toastMessage: 'Duty hours below minimum threshold — Sent for Admin Approval',
      isAutoApproved: false,
    };
  }

  const attendanceStatus: CanonicalAttendanceStatus =
    combinedWorkedMinutes >= fullDayMinutes
      ? 'present'
      : combinedWorkedMinutes >= halfDayMinutes
        ? 'half_day'
        : 'invalid';

  if (isLocationSuspicious) {
    return {
      approvalStatus: 'pending',
      attendanceStatus,
      tier: 'pending_location',
      toastMessage:
        combinedWorkedMinutes < halfDayMinutes
          ? 'Duty hours below minimum threshold — Sent for Admin Approval'
          : 'GPS location flagged — Sent for Admin Approval',
      isAutoApproved: false,
    };
  }

  if (combinedWorkedMinutes >= fullDayMinutes) {
    return {
      approvalStatus: 'approved',
      attendanceStatus: 'present',
      tier: 'full_day',
      toastMessage: 'Full Day Completed — Attendance Auto-Approved',
      isAutoApproved: true,
    };
  }

  if (combinedWorkedMinutes >= halfDayMinutes) {
    return {
      approvalStatus: 'approved',
      attendanceStatus: 'half_day',
      tier: 'half_day',
      toastMessage: 'Half Day Completed — Attendance Auto-Approved',
      isAutoApproved: true,
    };
  }

  return {
    approvalStatus: 'pending',
    attendanceStatus: 'invalid',
    tier: 'pending_hours',
    toastMessage: 'Duty hours below minimum threshold — Sent for Admin Approval',
    isAutoApproved: false,
  };
}

/**
 * Identifies attendance logs that were automatically approved by completing
 * configured Full Day or Half Day duty hours without GPS flags or Admin manual override.
 */
export function isAutoApprovedAttendanceLog(
  log: Pick<
    AttendanceLog,
    'approval_status' | 'is_location_suspicious' | 'punch_in_time' | 'punch_out_time' | 'status_reason'
  >,
  combinedWorkedMinutes: number,
  rules: AttendanceRules = DEFAULT_ATTENDANCE_RULES
): boolean {
  if (log.approval_status !== 'approved') return false;
  if (log.is_location_suspicious) return false;
  if (!log.punch_in_time || !log.punch_out_time) return false;
  if (log.status_reason === 'Updated by Admin') return false;
  const halfDayMinutes = Math.round(rules.half_day_hours * 60);
  return combinedWorkedMinutes >= halfDayMinutes;
}

/**
 * Returns a concise admin exception label explaining why an attendance record is Pending.
 */
export function getPendingReviewReason(
  log: Pick<AttendanceLog, 'is_location_suspicious' | 'punch_in_time' | 'punch_out_time'>,
  evaluated: Pick<EvaluatedAttendance, 'isActiveShift' | 'isMissingPunchOut' | 'workedMinutes'>,
  rules: AttendanceRules = DEFAULT_ATTENDANCE_RULES
): string {
  if (log.is_location_suspicious) return 'Location Flagged';
  if (!log.punch_out_time) {
    return evaluated.isMissingPunchOut ? 'Missing Punch Out' : 'Shift Active';
  }
  const halfDayMinutes = Math.round(rules.half_day_hours * 60);
  if (evaluated.workedMinutes < halfDayMinutes) {
    return 'Short Hours';
  }
  return 'Pending Review';
}

