import {
  addDaysToDateString,
  parseLocalDate,
  sortShiftsChronologically,
  timeStringToMinutes,
} from '@/lib/staff-helpers';
import type {
  AppSettings,
  AttendanceLog,
  CanonicalAttendanceStatus,
  StaffShift,
} from '@/types/database';

export interface AttendanceRules {
  full_day_hours: number;
  half_day_hours: number;
  grace_minutes: number;
}

export const DEFAULT_ATTENDANCE_RULES: AttendanceRules = {
  full_day_hours: 8,
  half_day_hours: 4,
  grace_minutes: 10,
};

export function normalizeAttendanceRules(
  raw?: Partial<Pick<AppSettings, 'full_day_hours' | 'half_day_hours' | 'grace_minutes'>> | null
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

  return {
    full_day_hours: fullDayHours,
    half_day_hours: halfDayHours,
    grace_minutes: graceMinutes,
  };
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
}): {
  attendanceStatus: CanonicalAttendanceStatus;
  statusReason: string;
  workedMinutes: number;
  breakMinutes: number;
  isLate: boolean;
  lateMinutes: number;
  isEarly: boolean;
  earlyMinutes: number;
} {
  const { punchInIso, punchOutIso, dateStr, dayShifts, rules, explicitBreakMinutes } = params;
  const punchInDate = new Date(punchInIso);
  const punchOutDate = new Date(punchOutIso);
  const inMs = punchInDate.getTime();
  const outMs = punchOutDate.getTime();

  const fixedShifts = sortShiftsChronologically(dayShifts.filter((s) => !isShiftOpen(s)));
  const grossMinutes =
    Number.isFinite(inMs) && Number.isFinite(outMs) && outMs > inMs
      ? Math.round((outMs - inMs) / 60000)
      : 0;

  const breakMinutes =
    explicitBreakMinutes != null && Number(explicitBreakMinutes) > 0
      ? Math.round(Number(explicitBreakMinutes))
      : calculateSpannedBreakMinutes(inMs, outMs, fixedShifts);

  const workedMinutes = Math.max(0, grossMinutes - breakMinutes);
  const fullDayMinutes = Math.round(rules.full_day_hours * 60);
  const halfDayMinutes = Math.round(rules.half_day_hours * 60);

  let attendanceStatus: CanonicalAttendanceStatus = 'present';
  let statusReason = '';

  if (workedMinutes >= fullDayMinutes) {
    attendanceStatus = 'present';
  } else if (workedMinutes >= halfDayMinutes) {
    attendanceStatus = 'half_day';
  } else {
    attendanceStatus = 'invalid';
    statusReason = 'Minimum duty hours not completed';
  }

  const lateCheck = computePunchInLateCheck(punchInDate, dayShifts, rules.grace_minutes, dateStr);
  const earlyCheck = computePunchOutEarlyCheck(punchOutDate, dayShifts, rules.grace_minutes, dateStr);

  return {
    attendanceStatus,
    statusReason,
    workedMinutes,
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
  todayStr: string
): EvaluatedAttendance {
  const dayShifts = allShifts.filter(
    (s) => s.shift_date === log.date && s.user_id === log.user_id
  );
  const fixedShifts = sortShiftsChronologically(dayShifts.filter((s) => !isShiftOpen(s)));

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
            dayShifts,
            rules.grace_minutes,
            log.date
          )
        : {
            isLate: Boolean(log.is_late || log.status === 'late'),
            lateMinutes: Number(log.late_minutes || 0),
          };

    if (log.date < todayStr && !isAdminOverride) {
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
      displayLabel: log.date === todayStr ? 'Active Shift' : 'Full Day',
      isActiveShift: log.date === todayStr,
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
  });

  // Preserve DB late/early flags if no shifts were loaded into context for that log
  const isLate = fixedShifts.length > 0 ? computed.isLate : Boolean(log.is_late || log.status === 'late');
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
