'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  CalendarDays,
  List,
  ChevronLeft,
  ChevronRight,
  Clock,
  AlertTriangle,
  AlertCircle,
  CheckCircle2,
  Camera,
  MapPin,
  ExternalLink,
  X,
  Loader2,
  Edit3,
  Save,
  RotateCcw,
  Sparkles,
} from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { getTodayLocalDate } from '@/lib/payroll';
import { getGoogleMapsUrl } from '@/lib/geo';
import { getDisplayEmpCode } from '@/lib/hr-letters';
import {
  addDaysToDateString,
  formatReadableDate,
  formatTime12h,
  isDateWithinRange,
  sortShiftsChronologically,
} from '@/lib/staff-helpers';
import {
  DEFAULT_ATTENDANCE_RULES,
  computePunchInLateCheck,
  computePunchOutEvaluation,
  evaluateAttendanceLog,
  formatHoursCompact,
  formatMinutesAsDuration,
  isShiftOpen,
  normalizeAttendanceRules,
  type AttendanceRules,
  type EvaluatedAttendance,
} from '@/lib/attendance-rules';
import type {
  Announcement,
  AttendanceLog,
  AttendanceStatus,
  Branch,
  CanonicalAttendanceStatus,
  LeaveRequest,
  StaffShift,
  UserProfile,
} from '@/types/database';

export interface AdminCalendarStaffTarget {
  id: string;
  full_name: string;
  emp_code?: string | null;
  branch_id?: string | null;
  branch_name?: string | null;
  role?: string;
  email?: string;
  branches?: Pick<Branch, 'name'> | null;
}

interface AdminStaffCalendarModalProps {
  open: boolean;
  staff: AdminCalendarStaffTarget | null;
  canEdit: boolean;
  initialMonth?: string; // Optional 'YYYY-MM'
  onClose: () => void;
  onAttendanceSaved?: () => void;
}

type DayCategory =
  | 'present'
  | 'absent'
  | 'on_leave'
  | 'half_day'
  | 'week_off'
  | 'holiday'
  | 'invalid'
  | 'future'
  | 'none';

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

function formatMonthYear(year: number, monthIndex: number): string {
  return new Date(year, monthIndex, 1).toLocaleDateString('en-US', {
    month: 'long',
    year: 'numeric',
  });
}

function buildDateKey(year: number, monthIndex: number, day: number): string {
  return `${year}-${String(monthIndex + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

function formatClockTime(iso: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleTimeString('en-IN', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  });
}

function isoToLocalTimeInput(iso: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

function buildLocalDateFromTime(dateStr: string, timeHHMM: string): Date {
  const [y, m, d] = dateStr.split('-').map(Number);
  const [hh, mm] = timeHHMM.split(':').map(Number);
  return new Date(y, (m || 1) - 1, d || 1, hh || 0, mm || 0, 0, 0);
}

function parseInitialMonth(initialMonth?: string): { year: number; month: number } {
  if (initialMonth && /^\d{4}-\d{2}$/.test(initialMonth)) {
    const [y, m] = initialMonth.split('-').map(Number);
    if (Number.isFinite(y) && Number.isFinite(m) && m >= 1 && m <= 12) {
      return { year: y, month: m - 1 };
    }
  }
  const now = new Date();
  return { year: now.getFullYear(), month: now.getMonth() };
}

function getTileStyle(category: DayCategory): string {
  switch (category) {
    case 'present':
      return 'bg-[#0F3322] text-[#6EE7B7] border border-[#4D7C3E]/35';
    case 'absent':
      return 'bg-[#A31C1B]/25 text-[#FCA5A5] border border-[#A31C1B]/45';
    case 'half_day':
      return 'bg-amber-950/75 text-amber-300 border border-amber-500/35';
    case 'on_leave':
      return 'bg-sky-950/70 text-sky-300 border border-sky-500/30';
    case 'holiday':
      return 'bg-purple-950/70 text-purple-300 border border-purple-500/30';
    case 'week_off':
      return 'bg-[#242424] text-[#9CA3AF] border border-white/[0.06]';
    case 'invalid':
      return 'bg-[#241616] text-[#FCA5A5] border border-[#A31C1B]/50';
    case 'future':
      return 'bg-[#1E1E1E] text-[#6B7280] border border-white/[0.04]';
    default:
      return 'bg-[#202020] text-[#D1D5DB] border border-white/[0.06]';
  }
}

export default function AdminStaffCalendarModal({
  open,
  staff,
  canEdit,
  initialMonth,
  onClose,
  onAttendanceSaved,
}: AdminStaffCalendarModalProps) {
  if (!open || !staff) return null;

  return (
    <AdminStaffCalendarModalInner
      key={`${staff.id}:${initialMonth ?? ''}`}
      staff={staff}
      canEdit={canEdit}
      initialMonth={initialMonth}
      onClose={onClose}
      onAttendanceSaved={onAttendanceSaved}
    />
  );
}

interface AdminStaffCalendarModalInnerProps {
  staff: AdminCalendarStaffTarget;
  canEdit: boolean;
  initialMonth?: string;
  onClose: () => void;
  onAttendanceSaved?: () => void;
}

function AdminStaffCalendarModalInner({
  staff,
  canEdit,
  initialMonth,
  onClose,
  onAttendanceSaved,
}: AdminStaffCalendarModalInnerProps) {
  const todayStr = getTodayLocalDate();

  const [viewMode, setViewMode] = useState<'grid' | 'list'>('grid');
  const [viewYear, setViewYear] = useState(() => parseInitialMonth(initialMonth).year);
  const [viewMonth, setViewMonth] = useState(() => parseInitialMonth(initialMonth).month);

  const [resolvedStaff, setResolvedStaff] = useState<AdminCalendarStaffTarget>(staff);
  const [logs, setLogs] = useState<AttendanceLog[]>([]);
  const [shifts, setShifts] = useState<StaffShift[]>([]);
  const [leaveRequests, setLeaveRequests] = useState<LeaveRequest[]>([]);
  const [announcements, setAnnouncements] = useState<Announcement[]>([]);
  const [rules, setRules] = useState<AttendanceRules>(DEFAULT_ATTENDANCE_RULES);

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  // Selected date bottom-sheet editor state
  const [editingDateKey, setEditingDateKey] = useState<string | null>(null);
  const [punchInInput, setPunchInInput] = useState('');
  const [punchOutInput, setPunchOutInput] = useState('');
  const [breakMinutesInput, setBreakMinutesInput] = useState('0');
  const [remarkInput, setRemarkInput] = useState('');
  const [savingPunch, setSavingPunch] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  const [previewSelfie, setPreviewSelfie] = useState<{ url: string; label: string } | null>(null);

  const staffId = staff.id;

  const loadStaffCalendarData = useCallback(async () => {
    setLoading(true);
    setLoadError(null);

    try {
      const [userRes, logsRes, shiftsRes, leavesRes, holidaysRes, settingsRes] = await Promise.all([
        supabase
          .from('users')
          .select('id, full_name, emp_code, branch_id, role, email, branches(id, name)')
          .eq('id', staffId)
          .maybeSingle(),
        supabase
          .from('attendance_logs')
          .select('*, branches(id, name)')
          .eq('user_id', staffId)
          .order('date', { ascending: false }),
        supabase
          .from('staff_shifts')
          .select('*')
          .eq('user_id', staffId)
          .order('shift_date', { ascending: false }),
        supabase
          .from('leave_requests')
          .select('*')
          .eq('user_id', staffId)
          .eq('status', 'approved'),
        supabase
          .from('announcements')
          .select('*')
          .eq('category', 'holiday'),
        supabase.from('app_settings').select('*').eq('id', 1).maybeSingle(),
      ]);

      if (logsRes.error) throw logsRes.error;

      if (!userRes.error && userRes.data) {
        const fetchedUser = userRes.data as unknown as UserProfile;
        setResolvedStaff({
          id: fetchedUser.id,
          full_name: fetchedUser.full_name,
          emp_code: fetchedUser.emp_code,
          branch_id: fetchedUser.branch_id,
          branch_name: fetchedUser.branches?.name ?? null,
          role: fetchedUser.role,
          email: fetchedUser.email,
          branches: fetchedUser.branches ?? null,
        });
      }

      setLogs((logsRes.data as AttendanceLog[]) ?? []);
      setShifts(!shiftsRes.error ? ((shiftsRes.data as StaffShift[]) ?? []) : []);
      setLeaveRequests(!leavesRes.error ? ((leavesRes.data as LeaveRequest[]) ?? []) : []);
      setAnnouncements(!holidaysRes.error ? ((holidaysRes.data as Announcement[]) ?? []) : []);

      if (!settingsRes.error && settingsRes.data) {
        setRules(normalizeAttendanceRules(settingsRes.data));
      }
    } catch (err) {
      setLoadError(
        err instanceof Error ? err.message : 'Unable to load staff attendance calendar.'
      );
    } finally {
      setLoading(false);
    }
  }, [staffId]);

  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => {
      if (active) return loadStaffCalendarData();
    });
    return () => {
      active = false;
    };
  }, [loadStaffCalendarData]);

  // Escape key closes editor first, then selfie preview, then modal
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (previewSelfie) {
        setPreviewSelfie(null);
      } else if (editingDateKey) {
        setEditingDateKey(null);
      } else {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [previewSelfie, editingDateKey, onClose]);

  const monthPrefix = `${viewYear}-${String(viewMonth + 1).padStart(2, '0')}`;

  const logsByDate = useMemo(() => {
    const map = new Map<string, AttendanceLog>();
    for (const log of logs) {
      map.set(log.date, log);
    }
    return map;
  }, [logs]);

  const evaluatedByDate = useMemo(() => {
    const map = new Map<string, EvaluatedAttendance>();
    for (const log of logs) {
      map.set(log.date, evaluateAttendanceLog(log, shifts, rules, todayStr));
    }
    return map;
  }, [logs, shifts, rules, todayStr]);

  const holidayDates = useMemo(() => {
    const map = new Map<string, Announcement>();
    for (const item of announcements) {
      if (item.category === 'holiday' && item.event_date) {
        map.set(item.event_date, item);
      }
    }
    return map;
  }, [announcements]);

  const approvedLeaves = useMemo(
    () => leaveRequests.filter((req) => req.status === 'approved'),
    [leaveRequests]
  );

  const shiftsByDateSet = useMemo(() => {
    const set = new Set<string>();
    for (const s of shifts) {
      set.add(s.shift_date);
    }
    return set;
  }, [shifts]);

  const classifyDay = useCallback(
    (dateKey: string, dayOfWeekSun0: number): { category: DayCategory; hasLateOrEarly: boolean } => {
      const ev = evaluatedByDate.get(dateKey);

      if (ev) {
        if (ev.isInvalid) {
          return { category: 'invalid', hasLateOrEarly: ev.isLate || ev.isEarly };
        }
        if (ev.attendanceStatus === 'half_day') {
          return { category: 'half_day', hasLateOrEarly: ev.isLate || ev.isEarly };
        }
        if (ev.attendanceStatus === 'absent') {
          return { category: 'absent', hasLateOrEarly: false };
        }
        return { category: 'present', hasLateOrEarly: ev.isLate || ev.isEarly };
      }

      if (holidayDates.has(dateKey)) return { category: 'holiday', hasLateOrEarly: false };

      const onLeave = approvedLeaves.some((req) =>
        isDateWithinRange(dateKey, req.start_date, req.end_date)
      );
      if (onLeave) return { category: 'on_leave', hasLateOrEarly: false };

      // Sunday with no shift or punch -> Week Off
      if (dayOfWeekSun0 === 0 && !shiftsByDateSet.has(dateKey)) {
        return { category: 'week_off', hasLateOrEarly: false };
      }

      if (dateKey > todayStr) return { category: 'future', hasLateOrEarly: false };
      if (dateKey === todayStr) return { category: 'none', hasLateOrEarly: false };

      return { category: 'absent', hasLateOrEarly: false };
    },
    [evaluatedByDate, holidayDates, approvedLeaves, shiftsByDateSet, todayStr]
  );

  const calendarCells = useMemo(() => {
    const firstOfMonth = new Date(viewYear, viewMonth, 1);
    const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();
    const startOffset = (firstOfMonth.getDay() + 6) % 7; // Mon=0..Sun=6

    const cells: Array<
      | { empty: true; key: string }
      | {
          empty: false;
          key: string;
          day: number;
          dateKey: string;
          category: DayCategory;
          hasLateOrEarly: boolean;
          isToday: boolean;
        }
    > = [];

    for (let i = 0; i < startOffset; i += 1) {
      cells.push({ empty: true, key: `pad-${i}` });
    }

    for (let day = 1; day <= daysInMonth; day += 1) {
      const dt = new Date(viewYear, viewMonth, day);
      const dateKey = buildDateKey(viewYear, viewMonth, day);
      const { category, hasLateOrEarly } = classifyDay(dateKey, dt.getDay());
      cells.push({
        empty: false,
        key: dateKey,
        day,
        dateKey,
        category,
        hasLateOrEarly,
        isToday: dateKey === todayStr,
      });
    }

    return cells;
  }, [viewYear, viewMonth, classifyDay, todayStr]);

  const monthStats = useMemo(() => {
    let fullDays = 0;
    let halfDays = 0;
    let lateOrEarly = 0;
    let absentOrError = 0;

    for (const cell of calendarCells) {
      if (cell.empty) continue;
      if (cell.category === 'present') fullDays += 1;
      if (cell.category === 'half_day') halfDays += 1;
      if (cell.hasLateOrEarly) lateOrEarly += 1;
      if (cell.category === 'absent' || cell.category === 'invalid') absentOrError += 1;
    }

    return { fullDays, halfDays, lateOrEarly, absentOrError };
  }, [calendarCells]);

  const monthLogs = useMemo(
    () =>
      logs
        .filter((l) => l.date.startsWith(monthPrefix))
        .sort((a, b) => b.date.localeCompare(a.date)),
    [logs, monthPrefix]
  );

  const pendingOrErrorLogs = useMemo(() => {
    return monthLogs.filter((log) => {
      const ev = evaluatedByDate.get(log.date);
      return log.approval_status === 'pending' || Boolean(ev?.isInvalid);
    });
  }, [monthLogs, evaluatedByDate]);

  const openDateEditor = (dateKey: string) => {
    const existingLog = logsByDate.get(dateKey) || null;
    setEditingDateKey(dateKey);
    setPunchInInput(isoToLocalTimeInput(existingLog?.punch_in_time ?? null));
    setPunchOutInput(isoToLocalTimeInput(existingLog?.punch_out_time ?? null));
    setBreakMinutesInput(String(existingLog?.break_minutes ?? 0));
    setRemarkInput(
      existingLog?.status_reason && existingLog.status_reason !== 'Missing punch out'
        ? existingLog.status_reason
        : ''
    );
    setSaveError(null);
  };

  const handlePrevMonth = () => {
    if (viewMonth === 0) {
      setViewYear((y) => y - 1);
      setViewMonth(11);
    } else {
      setViewMonth((m) => m - 1);
    }
  };

  const handleNextMonth = () => {
    if (viewMonth === 11) {
      setViewYear((y) => y + 1);
      setViewMonth(0);
    } else {
      setViewMonth((m) => m + 1);
    }
  };

  const editingExistingLog = editingDateKey ? logsByDate.get(editingDateKey) || null : null;
  const editingEvaluated = editingDateKey ? evaluatedByDate.get(editingDateKey) || null : null;
  const editingHoliday = editingDateKey ? holidayDates.get(editingDateKey) || null : null;
  const editingLeave = editingDateKey
    ? approvedLeaves.find((req) =>
        isDateWithinRange(editingDateKey, req.start_date, req.end_date)
      ) || null
    : null;

  const editingDayShifts = useMemo(() => {
    if (!editingDateKey) return [];
    return sortShiftsChronologically(shifts.filter((s) => s.shift_date === editingDateKey));
  }, [editingDateKey, shifts]);

  const editingFixedShifts = useMemo(
    () => editingDayShifts.filter((s) => !isShiftOpen(s)),
    [editingDayShifts]
  );

  const isOvernightOut = Boolean(
    punchInInput && punchOutInput && punchOutInput <= punchInInput
  );

  // Live preview calculation of duty hours & status as Admin edits times
  const livePreview = useMemo(() => {
    if (!editingDateKey) return null;

    const cleanIn = punchInInput.trim();
    const cleanOut = punchOutInput.trim();
    const parsedBreak = Math.max(0, Math.min(480, Math.round(Number(breakMinutesInput) || 0)));

    if (!cleanIn && !cleanOut) {
      return {
        valid: true as const,
        mode: 'absent' as const,
        attendanceStatus: 'absent' as CanonicalAttendanceStatus,
        legacyStatus: 'absent' as AttendanceStatus,
        label: 'Absent',
        workedMinutes: 0,
        breakMinutes: 0,
        isLate: false,
        lateMinutes: 0,
        isEarly: false,
        earlyMinutes: 0,
        statusReason: 'Marked Absent by Admin',
        punchInIso: null as string | null,
        punchOutIso: null as string | null,
      };
    }

    if (!cleanIn && cleanOut) {
      return {
        valid: false as const,
        error: 'Please enter a Punch-In time before saving a Punch-Out time.',
      };
    }

    const punchInDate = buildLocalDateFromTime(editingDateKey, cleanIn);
    const punchInIso = punchInDate.toISOString();

    if (!cleanOut) {
      const lateCheck = computePunchInLateCheck(
        punchInDate,
        editingDayShifts,
        rules.grace_minutes,
        editingDateKey
      );
      const isPast = editingDateKey < todayStr;
      return {
        valid: true as const,
        mode: isPast ? ('missing_out' as const) : ('active' as const),
        attendanceStatus: (isPast ? 'invalid' : 'present') as CanonicalAttendanceStatus,
        legacyStatus: (isPast
          ? 'invalid'
          : lateCheck.isLate
            ? 'late'
            : 'present') as AttendanceStatus,
        label: isPast ? 'Invalid (Missing Punch Out)' : 'Active Shift',
        workedMinutes: 0,
        breakMinutes: 0,
        isLate: lateCheck.isLate,
        lateMinutes: lateCheck.lateMinutes,
        isEarly: false,
        earlyMinutes: 0,
        statusReason: isPast ? 'Missing punch out' : '',
        punchInIso,
        punchOutIso: null as string | null,
      };
    }

    const outDateStr =
      cleanOut <= cleanIn ? addDaysToDateString(editingDateKey, 1) : editingDateKey;
    const punchOutDate = buildLocalDateFromTime(outDateStr, cleanOut);
    const punchOutIso = punchOutDate.toISOString();

    const evaluated = computePunchOutEvaluation({
      punchInIso,
      punchOutIso,
      dateStr: editingDateKey,
      dayShifts: editingDayShifts,
      rules,
      explicitBreakMinutes: parsedBreak > 0 ? parsedBreak : null,
    });

    const legacyStatus: AttendanceStatus =
      evaluated.attendanceStatus === 'present' && evaluated.isLate
        ? 'late'
        : evaluated.attendanceStatus;

    const label =
      evaluated.attendanceStatus === 'present'
        ? 'Full Day'
        : evaluated.attendanceStatus === 'half_day'
          ? 'Half Day'
          : 'Invalid / Incomplete';

    return {
      valid: true as const,
      mode: 'complete' as const,
      attendanceStatus: evaluated.attendanceStatus,
      legacyStatus,
      label,
      workedMinutes: evaluated.workedMinutes,
      breakMinutes: evaluated.breakMinutes,
      isLate: evaluated.isLate,
      lateMinutes: evaluated.lateMinutes,
      isEarly: evaluated.isEarly,
      earlyMinutes: evaluated.earlyMinutes,
      statusReason: evaluated.statusReason,
      punchInIso,
      punchOutIso,
    };
  }, [editingDateKey, punchInInput, punchOutInput, breakMinutesInput, editingDayShifts, rules, todayStr]);

  const handleFillShiftTimes = () => {
    if (editingFixedShifts.length > 0) {
      const first = editingFixedShifts[0];
      const last = editingFixedShifts[editingFixedShifts.length - 1];
      setPunchInInput(first.start_time.slice(0, 5));
      setPunchOutInput(last.end_time.slice(0, 5));
    } else {
      const fullMins = Math.round(rules.full_day_hours * 60);
      const startH = 9;
      const startM = 0;
      const totalEndMins = (startH * 60 + startM + fullMins) % (24 * 60);
      const endH = Math.floor(totalEndMins / 60);
      const endM = totalEndMins % 60;
      setPunchInInput(`${String(startH).padStart(2, '0')}:${String(startM).padStart(2, '0')}`);
      setPunchOutInput(`${String(endH).padStart(2, '0')}:${String(endM).padStart(2, '0')}`);
    }
    setSaveError(null);
  };

  const handleClearToAbsent = () => {
    setPunchInInput('');
    setPunchOutInput('');
    setBreakMinutesInput('0');
    setSaveError(null);
  };

  const handleSavePunchTimes = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEdit || !resolvedStaff || !editingDateKey || !livePreview) return;

    if (!livePreview.valid) {
      setSaveError(livePreview.error);
      return;
    }

    setSavingPunch(true);
    setSaveError(null);

    try {
      const trimmedRemark = remarkInput.trim();
      const computedReason = trimmedRemark || livePreview.statusReason || '';
      const targetBranchId =
        editingExistingLog?.branch_id ?? resolvedStaff.branch_id ?? null;

      const fullPayload = {
        user_id: resolvedStaff.id,
        branch_id: targetBranchId,
        date: editingDateKey,
        punch_in_time: livePreview.punchInIso,
        punch_out_time: livePreview.punchOutIso,
        status: livePreview.legacyStatus,
        attendance_status: livePreview.attendanceStatus,
        worked_minutes: livePreview.workedMinutes,
        break_minutes: livePreview.breakMinutes,
        is_late: livePreview.isLate,
        late_minutes: livePreview.lateMinutes,
        is_early: livePreview.isEarly,
        early_minutes: livePreview.earlyMinutes,
        status_reason: computedReason,
        approval_status: 'approved' as const,
      };

      const { error: upsertErr } = await supabase
        .from('attendance_logs')
        .upsert(fullPayload, { onConflict: 'user_id,date' });

      if (upsertErr) {
        const msg = upsertErr.message.toLowerCase();
        if (
          msg.includes('column') ||
          msg.includes('schema cache') ||
          msg.includes('attendance_logs_status_check')
        ) {
          const fallbackStatus: AttendanceStatus =
            livePreview.legacyStatus === 'invalid' || livePreview.legacyStatus === 'punch_error'
              ? 'absent'
              : livePreview.legacyStatus;
          const { error: fallbackErr } = await supabase.from('attendance_logs').upsert(
            {
              user_id: resolvedStaff.id,
              branch_id: targetBranchId,
              date: editingDateKey,
              punch_in_time: livePreview.punchInIso,
              punch_out_time: livePreview.punchOutIso,
              status: fallbackStatus,
              approval_status: 'approved',
            },
            { onConflict: 'user_id,date' }
          );
          if (fallbackErr) {
            throw new Error(fallbackErr.message || 'Unable to save attendance record.');
          }
        } else {
          throw new Error(upsertErr.message || 'Unable to save attendance record.');
        }
      }

      const savedDateLabel = formatReadableDate(editingDateKey);
      setEditingDateKey(null);
      setToastMessage(`Attendance saved for ${savedDateLabel} (${livePreview.label}).`);
      await loadStaffCalendarData();
      onAttendanceSaved?.();
    } catch (err) {
      setSaveError(
        err instanceof Error ? err.message : 'Unable to save attendance changes.'
      );
    } finally {
      setSavingPunch(false);
    }
  };

  const displayStaff = resolvedStaff;
  const empCode = getDisplayEmpCode({
    id: displayStaff.id,
    emp_code: displayStaff.emp_code ?? null,
  });
  const branchLabel =
    displayStaff.branches?.name || displayStaff.branch_name || 'Unassigned Branch';

  return (
    <div
      className="fixed inset-0 z-50 flex items-stretch sm:items-center justify-center bg-[#06110C]/85 backdrop-blur-sm sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label={`Attendance Calendar for ${displayStaff.full_name}`}
    >
      {/* Responsive Mobile-First & Tablet Landscape Calendar Shell */}
      <div className="w-full max-w-md md:max-w-3xl lg:max-w-4xl mx-auto bg-[#06110C] h-full sm:h-auto sm:max-h-[92vh] sm:rounded-3xl shadow-[0_18px_48px_rgba(0,0,0,0.75)] border border-white/[0.08] flex flex-col overflow-hidden">
        {/* Sticky Top Header */}
        <header className="bg-[#171717] border-b border-white/[0.08] px-4 py-3.5 flex items-center justify-between gap-2.5 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={onClose}
              aria-label="Back to staff list"
              className="w-9 h-9 rounded-full bg-white/[0.06] hover:bg-white/[0.12] text-[#F5F5F0] flex items-center justify-center shrink-0 transition-colors"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
            <div className="min-w-0">
              <h2 className="font-serif text-[15px] font-bold text-[#F5F5F0] truncate leading-tight">
                {displayStaff.full_name}
              </h2>
              <p className="text-[11px] text-[#9CA3AF] truncate mt-0.5">
                <span className="font-mono font-semibold text-[#D1D5DB]">{empCode}</span>
                <span className="mx-1.5 text-white/20">·</span>
                <span>{branchLabel}</span>
              </p>
            </div>
          </div>

          {/* Grid / List View Switcher */}
          <div
            role="group"
            aria-label="Calendar view mode"
            className="bg-[#0D1410] border border-white/[0.08] rounded-full p-1 inline-flex items-center gap-0.5 shrink-0"
          >
            <button
              type="button"
              onClick={() => setViewMode('grid')}
              aria-label="Grid calendar view"
              aria-pressed={viewMode === 'grid'}
              className={`w-8 h-7 rounded-full flex items-center justify-center transition-colors ${
                viewMode === 'grid'
                  ? 'bg-[#A31C1B] text-[#F5F5F0] shadow-xs'
                  : 'text-[#9CA3AF] hover:text-[#F5F5F0]'
              }`}
            >
              <CalendarDays className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => setViewMode('list')}
              aria-label="List attendance view"
              aria-pressed={viewMode === 'list'}
              className={`w-8 h-7 rounded-full flex items-center justify-center transition-colors ${
                viewMode === 'list'
                  ? 'bg-[#A31C1B] text-[#F5F5F0] shadow-xs'
                  : 'text-[#9CA3AF] hover:text-[#F5F5F0]'
              }`}
            >
              <List className="w-4 h-4" />
            </button>
          </div>
        </header>

        {/* Scrollable Calendar Body */}
        <div className="flex-1 overflow-y-auto px-4 md:px-6 pt-4 pb-6 space-y-4">
          {toastMessage && (
            <div className="flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl bg-[#0F3322] border border-[#4D7C3E]/40 text-xs text-[#6EE7B7]">
              <div className="flex items-center gap-2 min-w-0">
                <CheckCircle2 className="w-4 h-4 text-[#86EFAC] shrink-0" />
                <span className="font-medium truncate">{toastMessage}</span>
              </div>
              <button
                type="button"
                onClick={() => setToastMessage(null)}
                aria-label="Dismiss notification"
                className="text-[#86EFAC] hover:text-[#F5F5F0] p-0.5 shrink-0"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {loadError && (
            <div className="flex items-center gap-2 px-3.5 py-2.5 rounded-xl bg-[#A31C1B]/15 border border-[#A31C1B]/45 text-xs text-[#FCA5A5]">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{loadError}</span>
            </div>
          )}

          {/* Month Navigator */}
          <div className="flex items-center justify-between gap-3 px-1">
            <button
              type="button"
              onClick={handlePrevMonth}
              aria-label="Previous month"
              className="w-10 h-10 rounded-full bg-[#171717] border border-white/[0.08] text-[#F5F5F0] hover:bg-white/[0.08] active:scale-95 flex items-center justify-center transition-all"
            >
              <ChevronLeft className="w-5 h-5" />
            </button>

            <div className="text-center">
              <h3 className="font-serif text-base font-bold text-[#F5F5F0] tabular-nums">
                {formatMonthYear(viewYear, viewMonth)}
              </h3>
              <p className="text-[11px] text-[#9CA3AF]">
                {canEdit
                  ? 'Tap any date to edit Punch-In / Punch-Out'
                  : 'Tap any date to inspect attendance'}
              </p>
            </div>

            <button
              type="button"
              onClick={handleNextMonth}
              aria-label="Next month"
              className="w-10 h-10 rounded-full bg-[#171717] border border-white/[0.08] text-[#F5F5F0] hover:bg-white/[0.08] active:scale-95 flex items-center justify-center transition-all"
            >
              <ChevronRight className="w-5 h-5" />
            </button>
          </div>

          {/* Compact Monthly Summary Strip */}
          <div className="grid grid-cols-4 gap-2">
            <div className="bg-[#171717] rounded-xl px-2.5 py-2 border border-white/[0.08] text-center">
              <p className="text-[10px] font-medium text-[#9CA3AF] uppercase tracking-wide">Full</p>
              <p className="text-sm font-bold font-mono tabular-nums text-[#6EE7B7] mt-0.5">
                {monthStats.fullDays}
              </p>
            </div>
            <div className="bg-[#171717] rounded-xl px-2.5 py-2 border border-white/[0.08] text-center">
              <p className="text-[10px] font-medium text-[#9CA3AF] uppercase tracking-wide">Half</p>
              <p className="text-sm font-bold font-mono tabular-nums text-amber-300 mt-0.5">
                {monthStats.halfDays}
              </p>
            </div>
            <div className="bg-[#171717] rounded-xl px-2.5 py-2 border border-white/[0.08] text-center">
              <p className="text-[10px] font-medium text-[#9CA3AF] uppercase tracking-wide">Late</p>
              <p className="text-sm font-bold font-mono tabular-nums text-orange-300 mt-0.5">
                {monthStats.lateOrEarly}
              </p>
            </div>
            <div className="bg-[#171717] rounded-xl px-2.5 py-2 border border-white/[0.08] text-center">
              <p className="text-[10px] font-medium text-[#9CA3AF] uppercase tracking-wide">Abs/Err</p>
              <p className="text-sm font-bold font-mono tabular-nums text-[#FCA5A5] mt-0.5">
                {monthStats.absentOrError}
              </p>
            </div>
          </div>

          {viewMode === 'grid' ? (
            <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-start">
              {/* 7-Column Color-Coded Calendar Grid */}
              <section className="md:col-span-7 bg-[#171717] rounded-2xl p-4 shadow-[0_10px_28px_rgba(0,0,0,0.4)] border border-white/[0.08] space-y-4">
                <div className="grid grid-cols-7 gap-1.5 text-center">
                  {WEEKDAYS.map((day) => (
                    <span
                      key={day}
                      className="text-[11px] font-semibold text-[#9CA3AF] tracking-tight"
                    >
                      {day}
                    </span>
                  ))}
                </div>

                {loading ? (
                  <div className="grid grid-cols-7 gap-1.5">
                    {Array.from({ length: 35 }).map((_, idx) => (
                      <div
                        key={idx}
                        className="aspect-square rounded-lg bg-white/[0.06] animate-pulse"
                      />
                    ))}
                  </div>
                ) : (
                  <div className="grid grid-cols-7 gap-1.5">
                    {calendarCells.map((cell) => {
                      if (cell.empty) {
                        return <div key={cell.key} className="aspect-square" />;
                      }

                      const showBottomStrip =
                        cell.category === 'invalid' || cell.hasLateOrEarly;

                      return (
                        <button
                          key={cell.key}
                          type="button"
                          onClick={() => openDateEditor(cell.dateKey)}
                          aria-label={`${formatReadableDate(cell.dateKey)}, ${
                            cell.category === 'invalid'
                              ? 'punch error'
                              : cell.category.replace('_', ' ')
                          }${cell.hasLateOrEarly ? ', late or early punch' : ''}`}
                          className={`relative aspect-square rounded-lg font-semibold text-xs tabular-nums flex flex-col items-center justify-center overflow-hidden transition-transform hover:brightness-110 active:scale-95 ${getTileStyle(
                            cell.category
                          )} ${
                            cell.isToday
                              ? 'ring-2 ring-[#A31C1B] ring-offset-2 ring-offset-[#171717]'
                              : ''
                          }`}
                        >
                          <span className={showBottomStrip ? '-mt-2' : ''}>{cell.day}</span>

                          {cell.category === 'invalid' ? (
                            <span className="absolute inset-x-0 bottom-0 h-3.5 bg-amber-950/95 flex items-center justify-center">
                              <AlertTriangle className="w-2.5 h-2.5 text-amber-400" />
                            </span>
                          ) : cell.hasLateOrEarly ? (
                            <span className="absolute inset-x-0 bottom-0 h-3.5 bg-orange-950/95 flex items-center justify-center">
                              <Clock className="w-2.5 h-2.5 text-orange-400" />
                            </span>
                          ) : null}
                        </button>
                      );
                    })}
                  </div>
                )}

                {/* Full 2-Row Status Legend */}
                <div className="pt-3 border-t border-white/[0.08] space-y-2 text-[11px] text-[#9CA3AF]">
                  <div className="flex flex-wrap items-center gap-x-3.5 gap-y-1.5">
                    <span className="inline-flex items-center gap-1.5">
                      <span className="w-2.5 h-2.5 rounded-full border-2 border-[#A31C1B] bg-[#171717]" />
                      <span>Today</span>
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <span className="w-2.5 h-2.5 rounded-full bg-[#4D7C3E]" />
                      <span>Present</span>
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <span className="w-2.5 h-2.5 rounded-full bg-[#A31C1B]" />
                      <span>Absent</span>
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <span className="w-2.5 h-2.5 rounded-full bg-sky-400" />
                      <span>On leave</span>
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <span className="w-2.5 h-2.5 rounded-full bg-amber-400" />
                      <span>Half Day</span>
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-x-3.5 gap-y-1.5">
                    <span className="inline-flex items-center gap-1.5">
                      <span className="w-2.5 h-2.5 rounded-full bg-[#6B7280]" />
                      <span>Week Off</span>
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <span className="w-2.5 h-2.5 rounded-full bg-purple-400" />
                      <span>Holiday</span>
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <Clock className="w-3 h-3 text-orange-400" />
                      <span>Late</span>
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <AlertTriangle className="w-3 h-3 text-amber-400" />
                      <span>Punch Error</span>
                    </span>
                  </div>
                </div>
              </section>

              {/* Pending / Punch Errors Quick Fix List */}
              <section className="md:col-span-5 space-y-2.5">
                <div className="flex items-center justify-between px-1">
                  <h4 className="font-serif text-sm font-bold text-[#F5F5F0]">
                    Missing Punches &amp; Pending Review
                  </h4>
                  {pendingOrErrorLogs.length > 0 && (
                    <span className="text-xs font-semibold tabular-nums text-[#FCA5A5]">
                      {pendingOrErrorLogs.length} item{pendingOrErrorLogs.length === 1 ? '' : 's'}
                    </span>
                  )}
                </div>

                {pendingOrErrorLogs.length === 0 ? (
                  <div className="bg-[#171717] rounded-2xl p-5 border border-white/[0.08] shadow-[0_10px_28px_rgba(0,0,0,0.4)] text-center space-y-1">
                    <p className="text-xs font-semibold text-[#F5F5F0]">
                      No punch errors or pending entries
                    </p>
                    <p className="text-[11px] text-[#9CA3AF]">
                      {canEdit
                        ? 'Tap any date tile above to edit or add punch times.'
                        : `All logs for ${formatMonthYear(viewYear, viewMonth)} are clear.`}
                    </p>
                  </div>
                ) : (
                  <div className="space-y-2">
                    {pendingOrErrorLogs.map((log) => {
                      const ev = evaluatedByDate.get(log.date);
                      const isInvalid = Boolean(ev?.isInvalid);
                      return (
                        <button
                          key={log.id}
                          type="button"
                          onClick={() => openDateEditor(log.date)}
                          className="w-full text-left bg-[#171717] hover:bg-white/[0.04] rounded-2xl p-3.5 shadow-[0_10px_28px_rgba(0,0,0,0.4)] border border-white/[0.08] flex items-center justify-between gap-3 transition-colors"
                        >
                          <div className="flex items-start gap-3 min-w-0">
                            <div
                              className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 border ${
                                isInvalid
                                  ? 'bg-amber-950/75 border-amber-500/35 text-amber-300'
                                  : 'bg-[#A31C1B]/20 border-[#A31C1B]/45 text-[#FCA5A5]'
                              }`}
                            >
                              {isInvalid ? (
                                <AlertTriangle className="w-4 h-4" />
                              ) : (
                                <Clock className="w-4 h-4" />
                              )}
                            </div>
                            <div className="min-w-0">
                              <p className="text-xs font-bold text-[#F5F5F0]">
                                {formatReadableDate(log.date)}
                              </p>
                              <p className="text-[11px] text-[#9CA3AF] mt-0.5 truncate">
                                {isInvalid && ev?.statusReason
                                  ? `${ev.statusReason} · In ${formatClockTime(log.punch_in_time)}`
                                  : `In ${formatClockTime(log.punch_in_time)} · Out ${
                                      log.punch_out_time
                                        ? formatClockTime(log.punch_out_time)
                                        : 'Missing'
                                    }`}
                              </p>
                            </div>
                          </div>
                          <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#86EFAC] shrink-0">
                            <Edit3 className="w-3.5 h-3.5" />
                            <span>{canEdit ? 'Fix' : 'View'}</span>
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </section>
            </div>
          ) : (
            /* List View for Selected Month */
            <section className="space-y-2.5">
              {loading ? (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {[1, 2, 3, 4].map((r) => (
                    <div key={r} className="h-24 rounded-2xl bg-[#171717] animate-pulse" />
                  ))}
                </div>
              ) : monthLogs.length === 0 ? (
                <div className="bg-[#171717] rounded-2xl p-8 border border-white/[0.08] shadow-[0_10px_28px_rgba(0,0,0,0.4)] text-center space-y-2">
                  <Clock className="w-8 h-8 text-[#6B7280] mx-auto" />
                  <p className="text-sm font-semibold text-[#F5F5F0]">
                    No attendance logs in {formatMonthYear(viewYear, viewMonth)}
                  </p>
                  <p className="text-xs text-[#9CA3AF]">
                    Switch to Grid view to tap any date and add attendance entries.
                  </p>
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {monthLogs.map((log) => {
                  const ev = evaluatedByDate.get(log.date);
                  const statusColor = ev?.isInvalid
                    ? 'text-[#FCA5A5]'
                    : ev?.attendanceStatus === 'absent'
                      ? 'text-[#FCA5A5]'
                      : ev?.attendanceStatus === 'half_day'
                        ? 'text-amber-300'
                        : 'text-[#6EE7B7]';

                  return (
                    <article
                      key={log.id}
                      className="bg-[#171717] rounded-2xl p-4 shadow-[0_10px_28px_rgba(0,0,0,0.4)] border border-white/[0.08] space-y-3"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <p className="text-sm font-bold text-[#F5F5F0]">
                            {formatReadableDate(log.date)}
                          </p>
                          <p className="text-xs text-[#9CA3AF] mt-0.5">
                            {log.branches?.name || branchLabel}
                          </p>
                        </div>
                        <div className="flex items-center gap-2">
                          <div className="text-right text-xs">
                            <p className={`font-semibold ${statusColor}`}>
                              {ev?.displayLabel || log.status.replace('_', ' ')}
                            </p>
                            <p className="text-[11px] text-[#9CA3AF] capitalize mt-0.5">
                              {log.approval_status}
                            </p>
                          </div>
                          {canEdit && (
                            <button
                              type="button"
                              onClick={() => openDateEditor(log.date)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#A31C1B]/20 hover:bg-[#A31C1B]/35 border border-[#A31C1B]/45 text-[#FCA5A5] text-xs font-semibold transition-colors"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                              <span>Edit</span>
                            </button>
                          )}
                        </div>
                      </div>

                      {ev && (ev.isLate || ev.isEarly || ev.statusReason) && (
                        <div className="space-y-1">
                          {(ev.isLate || ev.isEarly) && (
                            <div className="flex flex-wrap items-center gap-1.5">
                              {ev.isLate && (
                                <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-orange-950/75 border border-orange-500/35 text-[10px] font-semibold text-orange-300">
                                  Late{ev.lateMinutes > 0 ? ` by ${ev.lateMinutes}m` : ''}
                                </span>
                              )}
                              {ev.isEarly && (
                                <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-amber-950/75 border border-amber-500/35 text-[10px] font-semibold text-amber-300">
                                  Early{ev.earlyMinutes > 0 ? ` by ${ev.earlyMinutes}m` : ''}
                                </span>
                              )}
                            </div>
                          )}
                          {ev.statusReason && (
                            <p className="text-[11px] font-medium text-[#FCA5A5] flex items-center gap-1.5">
                              <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                              <span>{ev.statusReason}</span>
                            </p>
                          )}
                        </div>
                      )}

                      <div className="grid grid-cols-3 gap-2 pt-2.5 border-t border-white/[0.06] text-xs">
                        <div>
                          <p className="text-[11px] text-[#9CA3AF]">Punch In</p>
                          <p className="font-mono tabular-nums font-semibold text-[#F5F5F0] mt-0.5">
                            {formatClockTime(log.punch_in_time)}
                          </p>
                        </div>
                        <div>
                          <p className="text-[11px] text-[#9CA3AF]">Punch Out</p>
                          <p className="font-mono tabular-nums font-semibold text-[#F5F5F0] mt-0.5">
                            {log.punch_out_time
                              ? formatClockTime(log.punch_out_time)
                              : log.date === todayStr
                                ? 'Active'
                                : 'Missing'}
                          </p>
                        </div>
                        <div className="text-right">
                          <p className="text-[11px] text-[#9CA3AF]">Net Worked</p>
                          <p className="font-mono tabular-nums font-semibold text-[#86EFAC] mt-0.5">
                            {ev && ev.workedMinutes > 0
                              ? formatMinutesAsDuration(ev.workedMinutes)
                              : '—'}
                          </p>
                        </div>
                      </div>
                    </article>
                  );
                })}
                </div>
              )}
            </section>
          )}
        </div>
      </div>

      {/* Bottom Sheet: Admin Punch-In & Punch-Out Time Editor for Selected Date */}
      {editingDateKey && (
        <div
          className="fixed inset-0 z-[60] flex items-end sm:items-center justify-center bg-[#06110C]/80 backdrop-blur-sm sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-label={`Edit attendance for ${editingDateKey}`}
          onClick={(e) => {
            if (e.target === e.currentTarget && !savingPunch) {
              setEditingDateKey(null);
            }
          }}
        >
          <div className="w-full max-w-md bg-[#171717] rounded-t-3xl sm:rounded-3xl shadow-[0_18px_48px_rgba(0,0,0,0.75)] border border-white/[0.08] overflow-hidden max-h-[90vh] flex flex-col">
            {/* Sheet Header */}
            <div className="px-5 pt-4 pb-3.5 border-b border-white/[0.08] flex items-start justify-between gap-3">
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-wider text-[#86EFAC]">
                  {canEdit ? 'Edit Attendance Timing' : 'Attendance Details'}
                </p>
                <h3 className="font-serif text-base font-bold text-[#F5F5F0] mt-0.5">
                  {formatReadableDate(editingDateKey)}
                </h3>
                <p className="text-xs text-[#9CA3AF] mt-0.5">
                  {displayStaff.full_name} · <span className="font-mono">{editingDateKey}</span>
                </p>
              </div>
              <button
                type="button"
                disabled={savingPunch}
                onClick={() => setEditingDateKey(null)}
                aria-label="Close date editor"
                className="w-9 h-9 rounded-full bg-white/[0.06] hover:bg-white/[0.12] text-[#D1D5DB] flex items-center justify-center shrink-0 transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form
              onSubmit={handleSavePunchTimes}
              className="flex-1 overflow-y-auto px-5 py-4 space-y-4"
            >
              {/* Current Record & Shift Summary Banner */}
              <div className="rounded-2xl bg-[#0D1410] border border-white/[0.08] p-3.5 space-y-2.5 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[#9CA3AF] font-medium">Current Record</span>
                  <span
                    className={`font-bold ${
                      !editingExistingLog
                        ? 'text-[#9CA3AF]'
                        : editingEvaluated?.isInvalid
                          ? 'text-[#FCA5A5]'
                          : editingEvaluated?.attendanceStatus === 'half_day'
                            ? 'text-amber-300'
                            : editingEvaluated?.attendanceStatus === 'absent'
                              ? 'text-[#FCA5A5]'
                              : 'text-[#6EE7B7]'
                    }`}
                  >
                    {editingExistingLog
                      ? editingEvaluated?.displayLabel || editingExistingLog.status
                      : editingHoliday
                        ? `Holiday (${editingHoliday.title})`
                        : editingLeave
                          ? `Approved ${editingLeave.leave_type} leave`
                          : 'No Record'}
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-2 pt-2 border-t border-white/[0.06]">
                  <div>
                    <p className="text-[11px] text-[#9CA3AF]">Saved Punch In</p>
                    <p className="font-mono font-semibold text-[#F5F5F0] mt-0.5">
                      {editingExistingLog?.punch_in_time
                        ? formatClockTime(editingExistingLog.punch_in_time)
                        : 'No Record'}
                    </p>
                  </div>
                  <div>
                    <p className="text-[11px] text-[#9CA3AF]">Saved Punch Out</p>
                    <p
                      className={`font-mono font-semibold mt-0.5 ${
                        editingExistingLog?.punch_in_time && !editingExistingLog?.punch_out_time
                          ? 'text-amber-300'
                          : 'text-[#F5F5F0]'
                      }`}
                    >
                      {editingExistingLog?.punch_out_time
                        ? formatClockTime(editingExistingLog.punch_out_time)
                        : editingExistingLog?.punch_in_time
                          ? 'Missing Punch Out'
                          : 'No Record'}
                    </p>
                  </div>
                </div>

                <div className="pt-2 border-t border-white/[0.06] flex items-center justify-between gap-2 text-[11px] text-[#9CA3AF]">
                  <span>Scheduled Shift</span>
                  <span className="font-semibold text-[#F5F5F0]">
                    {editingFixedShifts.length > 0
                      ? editingFixedShifts
                          .map((s) => `${formatTime12h(s.start_time)} – ${formatTime12h(s.end_time)}`)
                          .join(', ')
                      : 'Open Shift'}
                  </span>
                </div>

                {/* Original Selfie / GPS Links if present */}
                {editingExistingLog &&
                  (editingExistingLog.punch_in_selfie_url ||
                    editingExistingLog.punch_out_selfie_url ||
                    (editingExistingLog.punch_in_lat !== null &&
                      editingExistingLog.punch_in_lng !== null)) && (
                    <div className="pt-2 border-t border-white/[0.06] flex flex-wrap items-center gap-2">
                      {editingExistingLog.punch_in_selfie_url && (
                        <button
                          type="button"
                          onClick={() =>
                            setPreviewSelfie({
                              url: editingExistingLog.punch_in_selfie_url!,
                              label: `Punch-In Selfie · ${formatReadableDate(editingDateKey)}`,
                            })
                          }
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#171717] border border-white/[0.08] text-[11px] font-medium text-[#D1D5DB] hover:text-[#F5F5F0] hover:border-white/20"
                        >
                          <Camera className="w-3 h-3" />
                          <span>In Selfie</span>
                        </button>
                      )}
                      {editingExistingLog.punch_out_selfie_url && (
                        <button
                          type="button"
                          onClick={() =>
                            setPreviewSelfie({
                              url: editingExistingLog.punch_out_selfie_url!,
                              label: `Punch-Out Selfie · ${formatReadableDate(editingDateKey)}`,
                            })
                          }
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#171717] border border-white/[0.08] text-[11px] font-medium text-[#D1D5DB] hover:text-[#F5F5F0] hover:border-white/20"
                        >
                          <Camera className="w-3 h-3" />
                          <span>Out Selfie</span>
                        </button>
                      )}
                      {editingExistingLog.punch_in_lat !== null &&
                        editingExistingLog.punch_in_lng !== null && (
                          <a
                            href={getGoogleMapsUrl(
                              editingExistingLog.punch_in_lat,
                              editingExistingLog.punch_in_lng
                            )}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#0F3322] border border-[#4D7C3E]/35 text-[11px] font-medium text-[#86EFAC] hover:underline ml-auto"
                          >
                            <MapPin className="w-3 h-3" />
                            <span>GPS Map</span>
                            <ExternalLink className="w-3 h-3" />
                          </a>
                        )}
                    </div>
                  )}
              </div>

              {canEdit ? (
                <>
                  {/* Quick Fill Actions */}
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={handleFillShiftTimes}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0F3322] hover:bg-[#1F5E3B] border border-[#4D7C3E]/35 text-[#86EFAC] text-xs font-semibold transition-colors"
                    >
                      <Sparkles className="w-3.5 h-3.5" />
                      <span>
                        {editingFixedShifts.length > 0 ? 'Fill Shift Times' : 'Fill Full Day'}
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={handleClearToAbsent}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.08] text-[#D1D5DB] text-xs font-semibold transition-colors"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      <span>Mark Absent</span>
                    </button>
                  </div>

                  {/* Interactive Punch-In & Punch-Out Time Pickers */}
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-semibold text-[#D1D5DB] mb-1.5">
                        Punch In Time
                      </label>
                      <input
                        type="time"
                        value={punchInInput}
                        onChange={(e) => {
                          setPunchInInput(e.target.value);
                          setSaveError(null);
                        }}
                        className="w-full px-3 py-2.5 text-sm font-mono tabular-nums border border-[#F5F5F0]/14 rounded-xl bg-[#0D1410] text-[#F5F5F0] focus:outline-none focus:ring-2 focus:ring-[#4D7C3E]/30 focus:border-[#4D7C3E]"
                      />
                    </div>

                    <div>
                      <div className="flex items-center justify-between mb-1.5">
                        <label className="block text-xs font-semibold text-[#D1D5DB]">
                          Punch Out Time
                        </label>
                        {isOvernightOut && (
                          <span className="text-[10px] font-semibold text-[#86EFAC]">
                            +1 day
                          </span>
                        )}
                      </div>
                      <input
                        type="time"
                        value={punchOutInput}
                        onChange={(e) => {
                          setPunchOutInput(e.target.value);
                          setSaveError(null);
                        }}
                        className="w-full px-3 py-2.5 text-sm font-mono tabular-nums border border-[#F5F5F0]/14 rounded-xl bg-[#0D1410] text-[#F5F5F0] focus:outline-none focus:ring-2 focus:ring-[#4D7C3E]/30 focus:border-[#4D7C3E]"
                      />
                    </div>
                  </div>

                  {/* Optional Break Minutes & Admin Remark */}
                  <div className="grid grid-cols-3 gap-3">
                    <div>
                      <label className="block text-xs font-semibold text-[#D1D5DB] mb-1.5">
                        Break (mins)
                      </label>
                      <input
                        type="number"
                        min={0}
                        max={480}
                        step={5}
                        value={breakMinutesInput}
                        onChange={(e) => setBreakMinutesInput(e.target.value)}
                        className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-[#F5F5F0]/14 rounded-xl bg-[#0D1410] text-[#F5F5F0] focus:outline-none focus:ring-2 focus:ring-[#4D7C3E]/30 focus:border-[#4D7C3E]"
                      />
                    </div>
                    <div className="col-span-2">
                      <label className="block text-xs font-semibold text-[#D1D5DB] mb-1.5">
                        Admin Remark
                      </label>
                      <input
                        type="text"
                        value={remarkInput}
                        onChange={(e) => setRemarkInput(e.target.value)}
                        placeholder="Updated by Admin"
                        className="w-full px-3 py-2 text-sm border border-[#F5F5F0]/14 rounded-xl bg-[#0D1410] text-[#F5F5F0] placeholder:text-[#6B7280] focus:outline-none focus:ring-2 focus:ring-[#4D7C3E]/30 focus:border-[#4D7C3E]"
                      />
                    </div>
                  </div>

                  {/* Live Recalculated Duty Hours & Status Preview */}
                  {livePreview && (
                    <div
                      className={`rounded-2xl p-3.5 border text-xs space-y-2 ${
                        !livePreview.valid
                          ? 'bg-[#A31C1B]/15 border-[#A31C1B]/45 text-[#FCA5A5]'
                          : livePreview.attendanceStatus === 'present'
                            ? 'bg-[#0F3322]/75 border-[#4D7C3E]/40 text-[#6EE7B7]'
                            : livePreview.attendanceStatus === 'half_day'
                              ? 'bg-amber-950/75 border-amber-500/35 text-amber-200'
                              : livePreview.attendanceStatus === 'absent'
                                ? 'bg-[#A31C1B]/20 border-[#A31C1B]/45 text-[#FCA5A5]'
                                : 'bg-[#242424] border-white/[0.1] text-[#D1D5DB]'
                      }`}
                    >
                      {!livePreview.valid ? (
                        <div className="flex items-center gap-2 font-medium">
                          <AlertCircle className="w-4 h-4 shrink-0" />
                          <span>{livePreview.error}</span>
                        </div>
                      ) : (
                        <>
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-semibold">Calculated Result</span>
                            <span className="font-bold">{livePreview.label}</span>
                          </div>
                          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] opacity-90">
                            <span className="font-mono tabular-nums">
                              Net Worked:{' '}
                              <strong>
                                {livePreview.workedMinutes > 0
                                  ? formatMinutesAsDuration(livePreview.workedMinutes)
                                  : '0h 0m'}
                              </strong>
                              {livePreview.breakMinutes > 0
                                ? ` (−${livePreview.breakMinutes}m break)`
                                : ''}
                            </span>
                            <span className="font-mono tabular-nums">
                              Full ≥ {formatHoursCompact(rules.full_day_hours)} · Half ≥{' '}
                              {formatHoursCompact(rules.half_day_hours)}
                            </span>
                          </div>
                          {(livePreview.isLate || livePreview.isEarly) && (
                            <div className="flex flex-wrap items-center gap-1.5 pt-1">
                              {livePreview.isLate && (
                                <span className="px-2 py-0.5 rounded-full bg-orange-950/80 border border-orange-500/35 text-[10px] font-bold text-orange-300">
                                  Late by {livePreview.lateMinutes}m
                                </span>
                              )}
                              {livePreview.isEarly && (
                                <span className="px-2 py-0.5 rounded-full bg-amber-950/80 border border-amber-500/35 text-[10px] font-bold text-amber-300">
                                  Early Out by {livePreview.earlyMinutes}m
                                </span>
                              )}
                            </div>
                          )}
                          {livePreview.statusReason && (
                            <p className="text-[11px] font-medium flex items-center gap-1.5 pt-0.5">
                              <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                              <span>{livePreview.statusReason}</span>
                            </p>
                          )}
                        </>
                      )}
                    </div>
                  )}

                  {saveError && (
                    <div className="flex items-start gap-2 p-3 rounded-xl bg-[#A31C1B]/15 border border-[#A31C1B]/45 text-xs text-[#FCA5A5]">
                      <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                      <span>{saveError}</span>
                    </div>
                  )}

                  {/* Action Footer */}
                  <div className="pt-2 flex items-center gap-2.5">
                    <button
                      type="button"
                      disabled={savingPunch}
                      onClick={() => setEditingDateKey(null)}
                      className="flex-1 py-2.5 px-4 rounded-xl border border-white/[0.08] bg-white/[0.04] hover:bg-white/[0.08] text-[#D1D5DB] text-xs font-semibold transition-colors"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={savingPunch || !livePreview?.valid}
                      className="flex-[1.5] py-2.5 px-4 rounded-xl bg-[#A31C1B] hover:bg-[#B92423] disabled:bg-white/10 disabled:text-[#6B7280] text-[#F5F5F0] text-xs font-semibold inline-flex items-center justify-center gap-2 transition-colors shadow-xs"
                    >
                      {savingPunch ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <Save className="w-4 h-4" />
                      )}
                      <span>{savingPunch ? 'Saving...' : 'Save Attendance'}</span>
                    </button>
                  </div>
                </>
              ) : (
                <div className="text-center py-2">
                  <p className="text-xs text-[#9CA3AF]">
                    Read-only view. Attendance edit access requires Admin or Attendance Approval permission.
                  </p>
                </div>
              )}
            </form>
          </div>
        </div>
      )}

      {/* Selfie Preview Lightbox */}
      {previewSelfie && (
        <div
          className="fixed inset-0 z-[70] flex items-center justify-center bg-[#06110C]/90 backdrop-blur-sm p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-[#171717] border border-white/[0.08] rounded-2xl overflow-hidden max-w-sm w-full shadow-2xl">
            <div className="px-4 py-3 border-b border-white/[0.08] flex items-center justify-between">
              <p className="text-xs font-semibold text-[#F5F5F0] truncate">
                {previewSelfie.label}
              </p>
              <button
                type="button"
                onClick={() => setPreviewSelfie(null)}
                aria-label="Close selfie preview"
                className="min-w-[36px] min-h-[36px] flex items-center justify-center rounded-lg text-[#9CA3AF] hover:bg-white/[0.06] hover:text-[#F5F5F0]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="bg-[#06110C] aspect-[4/3] relative flex items-center justify-center">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={previewSelfie.url}
                alt={previewSelfie.label}
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover"
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
