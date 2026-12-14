import {
  DEFAULT_ATTENDANCE_RULES,
  evaluateDailyAttendanceLogs,
  type AttendanceRules,
} from '@/lib/attendance-rules';
import type { AttendanceLog, StaffShift, UserProfile } from '@/types/database';

export interface ComputedPayrollSummary {
  user: UserProfile;
  monthYear: string;
  totalDaysInMonth: number;
  presentCount: number;
  halfDayCount: number;
  lateCount: number;
  absentCount: number;
  invalidCount: number;
  effectivePresentDays: number;
  workedHours: number;
  overtimeHours: number;
  overtimePay: number;
  baseEarnedPay: number;
  deductions: number;
  netSalary: number;
}

export function getDaysInMonth(monthYear: string): number {
  const [yearStr, monthStr] = monthYear.split('-');
  const year = Number(yearStr);
  const month = Number(monthStr);
  if (!year || !month || month < 1 || month > 12) {
    return 30;
  }
  return new Date(year, month, 0).getDate();
}

export function getCurrentMonthYear(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  return `${y}-${m}`;
}

export function getTodayLocalDate(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function formatMonthLabel(monthYear: string): string {
  const [y, m] = monthYear.split('-').map(Number);
  if (!y || !m) return monthYear;
  return new Date(y, m - 1, 1).toLocaleDateString('en-IN', {
    month: 'long',
    year: 'numeric',
  });
}

export function formatCurrency(amount: number): string {
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 2,
  }).format(Number.isFinite(amount) ? amount : 0);
}

export function calculateWorkedHours(punchIn: string | null, punchOut: string | null): number {
  if (!punchIn || !punchOut) return 0;
  const start = new Date(punchIn).getTime();
  const end = new Date(punchOut).getTime();
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) return 0;
  return Number(((end - start) / 3600000).toFixed(2));
}

export function computeEmployeePayroll(
  user: UserProfile,
  logs: AttendanceLog[],
  monthYear: string,
  options?: {
    deductions?: number;
    overtimeMultiplier?: number;
    standardShiftHours?: number;
    rules?: AttendanceRules;
    shifts?: StaffShift[];
  }
): ComputedPayrollSummary {
  const totalDaysInMonth = getDaysInMonth(monthYear);
  const rules = options?.rules ?? {
    ...DEFAULT_ATTENDANCE_RULES,
    full_day_hours: options?.standardShiftHours ?? DEFAULT_ATTENDANCE_RULES.full_day_hours,
  };
  const standardShiftHours = options?.standardShiftHours ?? rules.full_day_hours;
  const overtimeMultiplier = options?.overtimeMultiplier ?? 1.5;
  const deductions = Math.max(0, Number(options?.deductions ?? 0));
  const todayStr = getTodayLocalDate();
  const allShifts = options?.shifts ?? [];

  // Group non-rejected logs by date so split-shift days aggregate combined hours without double-counting
  const validLogs = logs.filter(
    (log) => log.user_id === user.id && log.approval_status !== 'rejected'
  );
  const logsByDate = new Map<string, AttendanceLog[]>();
  for (const log of validLogs) {
    const bucket = logsByDate.get(log.date) || [];
    bucket.push(log);
    logsByDate.set(log.date, bucket);
  }

  let presentCount = 0;
  let halfDayCount = 0;
  let lateCount = 0;
  let absentCount = 0;
  let invalidCount = 0;
  let workedHours = 0;
  let overtimeHours = 0;

  for (const dateLogs of logsByDate.values()) {
    const evaluated = evaluateDailyAttendanceLogs(dateLogs, allShifts, rules, todayStr);
    if (evaluated.isLate) {
      lateCount += 1;
    }

    if (evaluated.attendanceStatus === 'present') {
      presentCount += 1;
    } else if (evaluated.attendanceStatus === 'half_day') {
      halfDayCount += 1;
    } else if (evaluated.attendanceStatus === 'invalid') {
      invalidCount += 1;
      continue; // Incomplete / invalid duty does not accrue payable attendance or overtime
    } else if (evaluated.attendanceStatus === 'absent') {
      absentCount += 1;
      continue;
    }

    const hrs =
      evaluated.workedMinutes > 0
        ? Number((evaluated.workedMinutes / 60).toFixed(2))
        : dateLogs.reduce(
            (sum, log) => sum + calculateWorkedHours(log.punch_in_time, log.punch_out_time),
            0
          );

    if (hrs > 0) {
      workedHours += hrs;
      if (hrs > standardShiftHours) {
        overtimeHours += hrs - standardShiftHours;
      }
    } else if (evaluated.attendanceStatus === 'present') {
      workedHours += standardShiftHours;
    } else if (evaluated.attendanceStatus === 'half_day') {
      workedHours += rules.half_day_hours;
    }
  }

  workedHours = Number(workedHours.toFixed(2));
  overtimeHours = Number(overtimeHours.toFixed(2));

  const effectivePresentDays = Number((presentCount + halfDayCount * 0.5).toFixed(2));
  const baseSalary = Number(user.base_salary || 0);

  let baseEarnedPay = 0;
  let hourlyRate = 0;

  if (user.salary_type === 'hourly') {
    hourlyRate = baseSalary;
    const regularHours = Math.max(0, workedHours - overtimeHours);
    baseEarnedPay = hourlyRate * regularHours;
  } else {
    // Monthly formula: (Base Salary / Total Days in Month) * Effective Present Days
    const perDayPay = totalDaysInMonth > 0 ? baseSalary / totalDaysInMonth : 0;
    hourlyRate = standardShiftHours > 0 ? perDayPay / standardShiftHours : 0;
    baseEarnedPay = perDayPay * effectivePresentDays;
  }

  const overtimePay = Number((overtimeHours * hourlyRate * overtimeMultiplier).toFixed(2));
  baseEarnedPay = Number(baseEarnedPay.toFixed(2));

  const netSalary = Math.max(
    0,
    Number((baseEarnedPay + overtimePay - deductions).toFixed(2))
  );

  return {
    user,
    monthYear,
    totalDaysInMonth,
    presentCount,
    halfDayCount,
    lateCount,
    absentCount,
    invalidCount,
    effectivePresentDays,
    workedHours,
    overtimeHours,
    overtimePay,
    baseEarnedPay,
    deductions,
    netSalary,
  };
}
