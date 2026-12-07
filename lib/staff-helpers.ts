import type { LeaveBalance, LeaveRequest, LeaveType } from '@/types/database';

export function getTimeOfDayGreeting(date: Date): string {
  const hour = date.getHours();
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  return 'Good evening';
}

export function getInitials(fullName: string): string {
  const parts = fullName.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'TG';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export function toLocalDateString(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function parseLocalDate(dateStr: string): Date {
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1);
}

export function formatReadableDate(dateStr: string): string {
  const d = parseLocalDate(dateStr);
  return d.toLocaleDateString('en-IN', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

export function formatShortDate(dateStr: string): string {
  const d = parseLocalDate(dateStr);
  return d.toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

export function formatTime12h(time24: string): string {
  const [hourStr, minStr] = time24.split(':');
  const h = Number(hourStr);
  const m = Number(minStr ?? 0);
  if (!Number.isFinite(h)) return time24;
  const suffix = h >= 12 ? 'PM' : 'AM';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${String(m).padStart(2, '0')} ${suffix}`;
}

export function formatDurationMinutes(minutes: number): string {
  const safe = Math.max(0, Math.round(minutes));
  const hrs = Math.floor(safe / 60);
  const mins = safe % 60;
  if (mins === 0) return `${hrs}h 0m`;
  return `${hrs}h ${mins}m`;
}

export function formatDurationCompact(minutes: number): string {
  const safe = Math.max(0, Math.round(minutes));
  const hrs = Math.floor(safe / 60);
  const mins = safe % 60;
  return mins === 0 ? `${hrs}h` : `${hrs}h ${mins}m`;
}

export function formatElapsedTimer(startIso: string, now: Date): string {
  const startMs = new Date(startIso).getTime();
  const diffSec = Math.max(0, Math.floor((now.getTime() - startMs) / 1000));
  const hours = Math.floor(diffSec / 3600);
  const minutes = Math.floor((diffSec % 3600) / 60);
  const seconds = diffSec % 60;
  return [hours, minutes, seconds].map((v) => String(v).padStart(2, '0')).join(':');
}

export function calculateInclusiveDays(startDate: string, endDate: string): number {
  if (!startDate || !endDate) return 0;
  const start = parseLocalDate(startDate);
  const end = parseLocalDate(endDate);
  const diffMs = end.getTime() - start.getTime();
  if (diffMs < 0) return 0;
  return Math.floor(diffMs / 86400000) + 1;
}

export function calculateDurationMinutesBetween(startTime: string, endTime: string): number {
  const [sh, sm] = startTime.split(':').map(Number);
  const [eh, em] = endTime.split(':').map(Number);
  if (!Number.isFinite(sh) || !Number.isFinite(eh)) return 540;
  const startTotal = sh * 60 + (sm || 0);
  const endTotal = eh * 60 + (em || 0);
  if (endTotal > startTotal) return endTotal - startTotal;
  return 24 * 60 - startTotal + endTotal;
}

export interface ComputedLeaveCategory {
  type: LeaveType;
  label: string;
  total: number | null; // null for unpaid (no fixed cap)
  used: number;
  pending: number;
  available: number | null;
}

export function computeLeaveSummary(
  balance: LeaveBalance | null,
  requests: LeaveRequest[]
): ComputedLeaveCategory[] {
  const totals = {
    casual: balance ? Number(balance.casual_total) : 6,
    paid: balance ? Number(balance.paid_total) : 12,
    sick: balance ? Number(balance.sick_total) : 6,
  };

  const approvedByType: Record<LeaveType, number> = {
    casual: 0,
    paid: 0,
    sick: 0,
    unpaid: balance ? Number(balance.unpaid_used) : 0,
  };
  const pendingByType: Record<LeaveType, number> = {
    casual: 0,
    paid: 0,
    sick: 0,
    unpaid: 0,
  };

  let unpaidApprovedFromRequests = 0;

  for (const req of requests) {
    const days = Number(req.days_count || 0);
    if (req.status === 'approved') {
      if (req.leave_type === 'unpaid') {
        unpaidApprovedFromRequests += days;
      } else {
        approvedByType[req.leave_type] += days;
      }
    } else if (req.status === 'pending') {
      pendingByType[req.leave_type] += days;
    }
  }

  const unpaidUsed = Math.max(approvedByType.unpaid, unpaidApprovedFromRequests);

  return [
    {
      type: 'casual',
      label: 'Casual Leave',
      total: totals.casual,
      used: approvedByType.casual,
      pending: pendingByType.casual,
      available: Math.max(0, totals.casual - approvedByType.casual - pendingByType.casual),
    },
    {
      type: 'paid',
      label: 'Paid Leave',
      total: totals.paid,
      used: approvedByType.paid,
      pending: pendingByType.paid,
      available: Math.max(0, totals.paid - approvedByType.paid - pendingByType.paid),
    },
    {
      type: 'sick',
      label: 'Sick Leave',
      total: totals.sick,
      used: approvedByType.sick,
      pending: pendingByType.sick,
      available: Math.max(0, totals.sick - approvedByType.sick - pendingByType.sick),
    },
    {
      type: 'unpaid',
      label: 'Unpaid Leave',
      total: null,
      used: unpaidUsed,
      pending: pendingByType.unpaid,
      available: null,
    },
  ];
}

export function isDateWithinRange(dateStr: string, startStr: string, endStr: string): boolean {
  return dateStr >= startStr && dateStr <= endStr;
}

export function timeStringToMinutes(time24: string): number {
  const [hStr, mStr] = time24.split(':');
  const h = Number(hStr);
  const m = Number(mStr ?? 0);
  if (!Number.isFinite(h)) return 0;
  return h * 60 + (Number.isFinite(m) ? m : 0);
}

export function sortShiftsChronologically<
  T extends { shift_date?: string; start_time: string; shift_order?: number }
>(shifts: T[]): T[] {
  return [...shifts].sort((a, b) => {
    if (a.shift_date && b.shift_date && a.shift_date !== b.shift_date) {
      return a.shift_date.localeCompare(b.shift_date);
    }
    const timeDiff = timeStringToMinutes(a.start_time) - timeStringToMinutes(b.start_time);
    if (timeDiff !== 0) return timeDiff;
    return (a.shift_order ?? 1) - (b.shift_order ?? 1);
  });
}

export function getTotalShiftMinutes(shifts: Array<{ duration_minutes: number }>): number {
  return shifts.reduce((acc, s) => acc + Math.max(0, Number(s.duration_minutes || 0)), 0);
}

/** Returns Monday (YYYY-MM-DD) of the week containing the given local date string */
export function getWeekStartMonday(dateStr: string): string {
  const dt = parseLocalDate(dateStr);
  const day = dt.getDay(); // 0=Sun, 1=Mon...
  const diffToMonday = day === 0 ? -6 : 1 - day;
  const monday = new Date(dt.getFullYear(), dt.getMonth(), dt.getDate() + diffToMonday);
  return toLocalDateString(monday);
}

/** Returns an array of 7 YYYY-MM-DD strings starting from startDateStr */
export function getDateRangeList(startDateStr: string, daysCount: number): string[] {
  const start = parseLocalDate(startDateStr);
  return Array.from({ length: daysCount }, (_, i) =>
    toLocalDateString(new Date(start.getFullYear(), start.getMonth(), start.getDate() + i))
  );
}

export function addDaysToDateString(dateStr: string, offsetDays: number): string {
  const dt = parseLocalDate(dateStr);
  return toLocalDateString(new Date(dt.getFullYear(), dt.getMonth(), dt.getDate() + offsetDays));
}

/**
 * Checks if a punch-in time is late relative to the earliest scheduled fixed shift for today
 * (using the configured grace buffer, default 10 minutes). Skips Open Shifts.
 */
export function isPunchInLateForShifts(
  punchDate: Date,
  todayShifts: Array<{ start_time: string; shift_order?: number; shift_name?: string; is_open_shift?: boolean | null }>,
  graceMinutes = 10
): boolean {
  const fixedShifts = sortShiftsChronologically(
    todayShifts.filter(
      (s) => !s.is_open_shift && (s.shift_name || '').trim().toLowerCase() !== 'open shift'
    )
  );
  if (fixedShifts.length === 0) {
    return false;
  }
  const punchMinutes = punchDate.getHours() * 60 + punchDate.getMinutes();
  const earliest = fixedShifts[0];
  const cutoffMinutes = timeStringToMinutes(earliest.start_time) + Math.max(0, graceMinutes);
  return punchMinutes > cutoffMinutes;
}
