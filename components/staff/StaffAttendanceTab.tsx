'use client';

import React, { useMemo, useState } from 'react';
import {
  CalendarDays,
  List,
  ChevronLeft,
  ChevronRight,
  Clock,
  AlertTriangle,
  MapPin,
  Camera,
  ExternalLink,
  X,
} from 'lucide-react';
import { getTodayLocalDate } from '@/lib/payroll';
import { getGoogleMapsUrl } from '@/lib/geo';
import { formatReadableDate, isDateWithinRange } from '@/lib/staff-helpers';
import {
  DEFAULT_ATTENDANCE_RULES,
  evaluateAttendanceLog,
  evaluateDailyAttendanceLogs,
  formatMinutesAsDuration,
  getLogShiftSlot,
  matchLogToShift,
  sortAttendanceLogsBySlot,
  sortStaffShiftsOrdered,
  type AttendanceRules,
  type EvaluatedAttendance,
} from '@/lib/attendance-rules';
import type {
  Announcement,
  AttendanceLog,
  LeaveRequest,
  StaffShift,
} from '@/types/database';

interface StaffAttendanceTabProps {
  logs: AttendanceLog[];
  shifts: StaffShift[];
  leaveRequests: LeaveRequest[];
  announcements: Announcement[];
  rules?: AttendanceRules;
  loading: boolean;
  onSelectDateOnHome?: (dateStr: string) => void;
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
  return new Date(iso).toLocaleTimeString('en-IN', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  });
}

function EmptyRegularizationIllustration() {
  return (
    <svg
      width="96"
      height="84"
      viewBox="0 0 96 84"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      className="mx-auto"
    >
      <circle cx="48" cy="42" r="34" fill="#0D261B" />
      <rect
        x="24"
        y="14"
        width="40"
        height="52"
        rx="8"
        fill="#171717"
        stroke="#2E3B33"
        strokeWidth="2"
      />
      <rect x="32" y="25" width="24" height="4" rx="2" fill="#2E3B33" />
      <rect x="32" y="34" width="18" height="4" rx="2" fill="#26312A" />
      <rect x="32" y="43" width="22" height="4" rx="2" fill="#26312A" />
      <circle
        cx="62"
        cy="54"
        r="12"
        fill="#171717"
        stroke="#A31C1B"
        strokeWidth="2.5"
      />
      <path
        d="M71 63L78 70"
        stroke="#A31C1B"
        strokeWidth="3"
        strokeLinecap="round"
      />
      <path
        d="M58 54L60.8 56.8L66.5 51.2"
        stroke="#86EFAC"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export default function StaffAttendanceTab({
  logs,
  shifts,
  leaveRequests,
  announcements,
  rules = DEFAULT_ATTENDANCE_RULES,
  loading,
  onSelectDateOnHome,
}: StaffAttendanceTabProps) {
  const todayStr = getTodayLocalDate();
  const initialDate = new Date();
  const [viewMode, setViewMode] = useState<'grid' | 'list'>('grid');
  const [viewYear, setViewYear] = useState(initialDate.getFullYear());
  const [viewMonth, setViewMonth] = useState(initialDate.getMonth());
  const [selectedDayKey, setSelectedDayKey] = useState<string | null>(todayStr);
  const [previewSelfie, setPreviewSelfie] = useState<{ url: string; label: string } | null>(null);

  const monthPrefix = `${viewYear}-${String(viewMonth + 1).padStart(2, '0')}`;

  const logsByDate = useMemo(() => {
    const map = new Map<string, AttendanceLog[]>();
    for (const log of logs) {
      const bucket = map.get(log.date) || [];
      bucket.push(log);
      map.set(log.date, bucket);
    }
    for (const [key, bucket] of map.entries()) {
      map.set(key, sortAttendanceLogsBySlot(bucket));
    }
    return map;
  }, [logs]);

  const evaluatedByDate = useMemo(() => {
    const map = new Map<string, EvaluatedAttendance>();
    for (const [dateKey, dateLogs] of logsByDate.entries()) {
      map.set(dateKey, evaluateDailyAttendanceLogs(dateLogs, shifts, rules, todayStr));
    }
    return map;
  }, [logsByDate, shifts, rules, todayStr]);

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

  const shiftsByDate = useMemo(() => {
    const set = new Set<string>();
    for (const s of shifts) {
      set.add(s.shift_date);
    }
    return set;
  }, [shifts]);

  const classifyDay = (
    dateKey: string,
    dayOfWeekSun0: number
  ): { category: DayCategory; hasLateOrEarly: boolean } => {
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
    if (dayOfWeekSun0 === 0 && !shiftsByDate.has(dateKey)) {
      return { category: 'week_off', hasLateOrEarly: false };
    }

    if (dateKey > todayStr) return { category: 'future', hasLateOrEarly: false };
    if (dateKey === todayStr) return { category: 'none', hasLateOrEarly: false };

    // Past working day without a punch record
    return { category: 'absent', hasLateOrEarly: false };
  };

  // Build 7-column Mon–Sun calendar cells for viewed month
  const calendarCells = useMemo(() => {
    const firstOfMonth = new Date(viewYear, viewMonth, 1);
    const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();
    // Convert JS getDay() (0=Sun..6=Sat) to Mon-first index (0=Mon..6=Sun)
    const startOffset = (firstOfMonth.getDay() + 6) % 7;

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
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [viewYear, viewMonth, evaluatedByDate, holidayDates, approvedLeaves, shiftsByDate, todayStr]);

  const monthLogs = useMemo(
    () =>
      logs
        .filter((l) => l.date.startsWith(monthPrefix))
        .sort((a, b) => {
          const dateCmp = b.date.localeCompare(a.date);
          if (dateCmp !== 0) return dateCmp;
          return getLogShiftSlot(a) - getLogShiftSlot(b);
        }),
    [logs, monthPrefix]
  );

  // Pending Regularization items for the viewed month:
  // Any pending approval log or invalid/incomplete duty record
  const pendingRegularizations = useMemo(() => {
    return monthLogs.filter((log) => {
      const ev = evaluatedByDate.get(log.date);
      return log.approval_status === 'pending' || Boolean(ev?.isInvalid);
    });
  }, [monthLogs, evaluatedByDate]);

  const handlePrevMonth = () => {
    if (viewMonth === 0) {
      setViewYear((y) => y - 1);
      setViewMonth(11);
    } else {
      setViewMonth((m) => m - 1);
    }
    setSelectedDayKey(null);
  };

  const handleNextMonth = () => {
    if (viewMonth === 11) {
      setViewYear((y) => y + 1);
      setViewMonth(0);
    } else {
      setViewMonth((m) => m + 1);
    }
    setSelectedDayKey(null);
  };

  const selectedLogs = selectedDayKey ? logsByDate.get(selectedDayKey) || [] : [];
  const selectedLog = selectedLogs[0] || null;
  const selectedDayShifts = useMemo(
    () =>
      selectedDayKey
        ? sortStaffShiftsOrdered(shifts.filter((s) => s.shift_date === selectedDayKey))
        : [],
    [shifts, selectedDayKey]
  );
  const selectedEvaluated = selectedDayKey ? evaluatedByDate.get(selectedDayKey) || null : null;
  const selectedHoliday = selectedDayKey ? holidayDates.get(selectedDayKey) || null : null;
  const selectedLeave = selectedDayKey
    ? approvedLeaves.find((req) =>
        isDateWithinRange(selectedDayKey, req.start_date, req.end_date)
      ) || null
    : null;

  const getTileStyle = (category: DayCategory): string => {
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
  };

  return (
    <div className="px-4 md:px-6 pt-5 pb-6 space-y-4">
      {/* Header & View Switcher */}
      <header className="flex items-center justify-between gap-3">
        <h1 className="font-serif text-2xl font-bold text-[#F5F5F0] tracking-tight">Calendar</h1>

        <div
          role="group"
          aria-label="Calendar view mode"
          className="bg-[#171717] border border-white/[0.08] rounded-full p-1 inline-flex items-center gap-1"
        >
          <button
            type="button"
            onClick={() => setViewMode('grid')}
            aria-label="Grid calendar view"
            aria-pressed={viewMode === 'grid'}
            className={`w-9 h-8 rounded-full flex items-center justify-center transition-colors ${
              viewMode === 'grid'
                ? 'bg-[#A31C1B] text-[#F5F5F0] shadow-sm shadow-[#A31C1B]/35'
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
            className={`w-9 h-8 rounded-full flex items-center justify-center transition-colors ${
              viewMode === 'list'
                ? 'bg-[#A31C1B] text-[#F5F5F0] shadow-sm shadow-[#A31C1B]/35'
                : 'text-[#9CA3AF] hover:text-[#F5F5F0]'
            }`}
          >
            <List className="w-4 h-4" />
          </button>
        </div>
      </header>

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

        <h2 className="font-serif text-base font-bold text-[#F5F5F0] tabular-nums">
          {formatMonthYear(viewYear, viewMonth)}
        </h2>

        <button
          type="button"
          onClick={handleNextMonth}
          aria-label="Next month"
          className="w-10 h-10 rounded-full bg-[#171717] border border-white/[0.08] text-[#F5F5F0] hover:bg-white/[0.08] active:scale-95 flex items-center justify-center transition-all"
        >
          <ChevronRight className="w-5 h-5" />
        </button>
      </div>

      {viewMode === 'grid' ? (
        <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-start">
          {/* 7-Column Attendance Grid Card */}
          <section className="md:col-span-7 bg-[#171717] rounded-2xl p-4 shadow-[0_12px_32px_rgba(0,0,0,0.45)] border border-white/[0.08] space-y-4">
            {/* Weekday Headers */}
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

            {/* Date Tiles */}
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

                  const isSelected = selectedDayKey === cell.dateKey;
                  const showBottomStrip =
                    cell.category === 'invalid' || cell.hasLateOrEarly;

                  return (
                    <button
                      key={cell.key}
                      type="button"
                      onClick={() => setSelectedDayKey(cell.dateKey)}
                      aria-label={`${formatReadableDate(cell.dateKey)}, ${
                        cell.category === 'invalid' ? 'invalid punch' : cell.category.replace('_', ' ')
                      }${cell.hasLateOrEarly ? ', late or early punch' : ''}`}
                      className={`relative aspect-square rounded-lg font-semibold text-xs tabular-nums flex flex-col items-center justify-center overflow-hidden transition-transform active:scale-95 ${getTileStyle(
                        cell.category
                      )} ${
                        cell.isToday
                          ? 'ring-2 ring-[#A31C1B] ring-offset-2 ring-offset-[#171717]'
                          : isSelected
                            ? 'ring-2 ring-[#F5F5F0]/60 ring-offset-1 ring-offset-[#171717]'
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

            {/* Clean 2-Row Status Legend */}
            <div className="pt-3 border-t border-white/[0.08] space-y-2 text-[11px] text-[#9CA3AF]">
              <div className="flex flex-wrap items-center gap-x-3.5 gap-y-1.5">
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-full border-2 border-[#A31C1B] bg-[#171717]" />
                  <span>Today</span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-full bg-[#4D7C3E]" />
                  <span>Full Day</span>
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
                  <span>Late / Early</span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <AlertTriangle className="w-3 h-3 text-amber-400" />
                  <span>Invalid / Error</span>
                </span>
              </div>
            </div>
          </section>

          {/* Right Column on Tablet Landscape: Selected Day Detail + Pending Regularization */}
          <div className="md:col-span-5 space-y-4">
          {/* Selected Day Detail Card */}
          {selectedDayKey && (selectedLog || selectedHoliday || selectedLeave) && (
            <section className="bg-[#171717] rounded-2xl p-4 shadow-[0_12px_32px_rgba(0,0,0,0.45)] border border-white/[0.08] space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="text-xs font-bold text-[#F5F5F0]">
                    {formatReadableDate(selectedDayKey)}
                  </p>
                  <p className="text-[11px] text-[#9CA3AF] mt-0.5">
                    {selectedLog
                      ? `${selectedLog.branches?.name || 'Assigned Branch'} · ${selectedEvaluated?.displayLabel || selectedLog.status.replace('_', ' ')}`
                      : selectedHoliday
                        ? `Holiday · ${selectedHoliday.title}`
                        : selectedLeave
                          ? `Approved ${selectedLeave.leave_type} leave`
                          : ''}
                  </p>
                </div>

                {onSelectDateOnHome && (
                  <button
                    type="button"
                    onClick={() => onSelectDateOnHome(selectedDayKey)}
                    className="text-xs font-semibold text-[#86EFAC] hover:underline whitespace-nowrap"
                  >
                    Open Day
                  </button>
                )}
              </div>

              {selectedEvaluated && (selectedEvaluated.isLate || selectedEvaluated.isEarly || selectedEvaluated.statusReason) && (
                <div className="space-y-1.5">
                  {(selectedEvaluated.isLate || selectedEvaluated.isEarly) && (
                    <div className="flex flex-wrap items-center gap-1.5">
                      {selectedEvaluated.isLate && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-orange-950/80 border border-orange-500/35 text-[10px] font-semibold text-orange-300">
                          Late{selectedEvaluated.lateMinutes > 0 ? ` by ${selectedEvaluated.lateMinutes}m` : ''}
                        </span>
                      )}
                      {selectedEvaluated.isEarly && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-950/80 border border-amber-500/35 text-[10px] font-semibold text-amber-300">
                          Early{selectedEvaluated.earlyMinutes > 0 ? ` by ${selectedEvaluated.earlyMinutes}m` : ''}
                        </span>
                      )}
                    </div>
                  )}
                  {selectedEvaluated.statusReason && (
                    <p className="text-[11px] font-medium text-[#FCA5A5] flex items-center gap-1.5">
                      <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                      <span>{selectedEvaluated.statusReason}</span>
                    </p>
                  )}
                </div>
              )}

              {selectedLogs.length === 1 && selectedLog && (
                <div className="grid grid-cols-3 gap-2 pt-2.5 border-t border-white/[0.08] text-xs">
                  <div>
                    <p className="text-[11px] text-[#9CA3AF]">Punch In</p>
                    <p className="font-mono tabular-nums font-semibold text-[#F5F5F0] mt-0.5">
                      {formatClockTime(selectedLog.punch_in_time)}
                    </p>
                  </div>
                  <div>
                    <p className="text-[11px] text-[#9CA3AF]">Punch Out</p>
                    <p className="font-mono tabular-nums font-semibold text-[#F5F5F0] mt-0.5">
                      {selectedLog.punch_out_time
                        ? formatClockTime(selectedLog.punch_out_time)
                        : selectedDayKey === todayStr
                          ? 'Active'
                          : 'Missing'}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="text-[11px] text-[#9CA3AF]">Net Worked</p>
                    <p className="font-mono tabular-nums font-semibold text-[#86EFAC] mt-0.5">
                      {selectedEvaluated && selectedEvaluated.workedMinutes > 0
                        ? formatMinutesAsDuration(selectedEvaluated.workedMinutes)
                        : '—'}
                    </p>
                    {selectedEvaluated && selectedEvaluated.breakMinutes > 0 && (
                      <p className="text-[10px] text-[#9CA3AF]">
                        -{selectedEvaluated.breakMinutes}m break
                      </p>
                    )}
                  </div>
                </div>
              )}

              {selectedLogs.length >= 2 && (
                <div className="space-y-2 pt-2.5 border-t border-white/[0.08] text-xs">
                  {selectedLogs.map((slotLog) => {
                    const slotNum = getLogShiftSlot(slotLog);
                    const matched = matchLogToShift(slotLog, selectedDayShifts);
                    const slotEval = evaluateAttendanceLog(slotLog, shifts, rules, todayStr);
                    return (
                      <div
                        key={slotLog.id}
                        className="rounded-xl bg-[#0D1410] border border-white/[0.07] p-2.5 space-y-1.5"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[11px] font-bold text-[#86EFAC]">
                            Shift {slotNum}
                            {matched ? ` · ${matched.shift_name}` : ''}
                          </span>
                          <span className="font-mono tabular-nums text-[11px] font-semibold text-[#F5F5F0]">
                            {slotEval.workedMinutes > 0
                              ? formatMinutesAsDuration(slotEval.workedMinutes)
                              : slotLog.punch_out_time
                                ? '0m'
                                : 'Active'}
                          </span>
                        </div>
                        <div className="flex items-center justify-between gap-2 text-[11px] text-[#9CA3AF] font-mono tabular-nums">
                          <span>In {formatClockTime(slotLog.punch_in_time)}</span>
                          <span>
                            Out{' '}
                            {slotLog.punch_out_time
                              ? formatClockTime(slotLog.punch_out_time)
                              : selectedDayKey === todayStr
                                ? 'Active'
                                : 'Missing'}
                          </span>
                        </div>
                      </div>
                    );
                  })}
                  {selectedEvaluated && selectedEvaluated.workedMinutes > 0 && (
                    <div className="flex items-center justify-between pt-1 text-[11px]">
                      <span className="text-[#9CA3AF] font-medium">Combined Worked</span>
                      <span className="font-mono tabular-nums font-bold text-[#86EFAC]">
                        {formatMinutesAsDuration(selectedEvaluated.workedMinutes)}
                      </span>
                    </div>
                  )}
                </div>
              )}
            </section>
          )}

          {/* Pending Regularization Section (Grid View Right Column) */}
          <section className="space-y-3">
            <div className="flex items-center justify-between px-1">
              <h3 className="font-serif text-base font-bold text-[#F5F5F0]">
                Pending Regularization
              </h3>
              {pendingRegularizations.length > 0 && (
                <span className="text-xs font-semibold tabular-nums text-[#FCA5A5]">
                  {pendingRegularizations.length} pending
                </span>
              )}
            </div>

            {pendingRegularizations.length === 0 ? (
              <div className="bg-[#171717] rounded-2xl p-6 shadow-[0_10px_28px_rgba(0,0,0,0.4)] border border-white/[0.08] text-center space-y-2.5">
                <EmptyRegularizationIllustration />
                <p className="text-sm font-semibold text-[#F5F5F0]">
                  No pending regularizations
                </p>
                <p className="text-xs text-[#9CA3AF]">
                  All attendance entries for {formatMonthYear(viewYear, viewMonth)} are clear.
                </p>
              </div>
            ) : (
              <div className="space-y-2.5">
                {pendingRegularizations.map((log) => {
                  const ev = evaluatedByDate.get(log.date);
                  const isInvalid = Boolean(ev?.isInvalid);
                  return (
                    <article
                      key={log.id}
                      className="bg-[#171717] rounded-2xl p-4 shadow-[0_10px_28px_rgba(0,0,0,0.4)] border border-white/[0.08] flex items-center justify-between gap-3"
                    >
                      <div className="flex items-start gap-3 min-w-0">
                        <div
                          className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 border ${
                            isInvalid
                              ? 'bg-[#A31C1B]/20 border-[#A31C1B]/45 text-[#FCA5A5]'
                              : 'bg-amber-950/75 border-amber-500/35 text-amber-300'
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
                                  log.punch_out_time ? formatClockTime(log.punch_out_time) : 'Active'
                                }`}
                          </p>
                        </div>
                      </div>
                      <span
                        className={`text-[11px] font-semibold shrink-0 ${
                          isInvalid ? 'text-[#FCA5A5]' : 'text-amber-300'
                        }`}
                      >
                        {isInvalid ? 'Invalid' : 'Awaiting Approval'}
                      </span>
                    </article>
                  );
                })}
              </div>
            )}
          </section>
          </div>
        </div>
      ) : (
        /* List View for Selected Month */
        <section className="space-y-3">
          {monthLogs.length === 0 ? (
            <div className="bg-[#171717] rounded-2xl p-8 border border-white/[0.08] shadow-[0_12px_32px_rgba(0,0,0,0.45)] text-center space-y-2">
              <Clock className="w-8 h-8 text-[#6B7280] mx-auto" />
              <p className="text-sm font-semibold text-[#F5F5F0]">
                No attendance logs in {formatMonthYear(viewYear, viewMonth)}
              </p>
              <p className="text-xs text-[#9CA3AF]">
                Use the arrows above to browse other months.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {monthLogs.map((log) => {
              const dayLogsForLog = logsByDate.get(log.date) || [log];
              const isMultiLogDate = dayLogsForLog.length >= 2 || getLogShiftSlot(log) > 1;
              const dayShiftList = sortStaffShiftsOrdered(
                shifts.filter((s) => s.shift_date === log.date)
              );
              const matchedShift = matchLogToShift(log, dayShiftList);
              const singleEv = evaluateAttendanceLog(log, shifts, rules, todayStr);
              const ev = isMultiLogDate ? singleEv : evaluatedByDate.get(log.date) || singleEv;
              const dailyEv = evaluatedByDate.get(log.date) || singleEv;
              const statusColor = dailyEv?.isInvalid
                ? 'text-[#FCA5A5]'
                : dailyEv?.attendanceStatus === 'absent'
                  ? 'text-[#FCA5A5]'
                  : dailyEv?.attendanceStatus === 'half_day'
                    ? 'text-amber-300'
                    : 'text-[#86EFAC]';

              return (
                <article
                  key={log.id}
                  className="bg-[#171717] rounded-2xl p-4 shadow-[0_10px_28px_rgba(0,0,0,0.4)] border border-white/[0.08] space-y-3"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <p className="text-sm font-bold text-[#F5F5F0]">
                          {formatReadableDate(log.date)}
                        </p>
                        {isMultiLogDate && (
                          <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-[#0D261B] border border-[#4D7C3E]/40 text-[10px] font-bold text-[#86EFAC]">
                            Shift {getLogShiftSlot(log)}
                            {matchedShift ? ` · ${matchedShift.shift_name}` : ''}
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-[#9CA3AF] mt-0.5">
                        {log.branches?.name || 'Assigned Branch'}
                      </p>
                    </div>
                    <div className="text-right text-xs">
                      <p className={`font-semibold ${statusColor}`}>
                        {dailyEv?.displayLabel || log.status.replace('_', ' ')}
                      </p>
                      <p className="text-[11px] text-[#9CA3AF] capitalize mt-0.5">
                        {log.approval_status}
                      </p>
                    </div>
                  </div>

                  {ev && (ev.isLate || ev.isEarly || ev.statusReason) && (
                    <div className="space-y-1">
                      {(ev.isLate || ev.isEarly) && (
                        <div className="flex flex-wrap items-center gap-1.5">
                          {ev.isLate && (
                            <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-orange-950/80 border border-orange-500/35 text-[10px] font-semibold text-orange-300">
                              Late{ev.lateMinutes > 0 ? ` by ${ev.lateMinutes}m` : ''}
                            </span>
                          )}
                          {ev.isEarly && (
                            <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-amber-950/80 border border-amber-500/35 text-[10px] font-semibold text-amber-300">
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

                  <div className="grid grid-cols-3 gap-2 pt-2.5 border-t border-white/[0.08] text-xs">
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

                  {(log.punch_in_selfie_url ||
                    log.punch_out_selfie_url ||
                    (log.punch_in_lat !== null && log.punch_in_lng !== null) ||
                    (typeof log.punch_out_lat === 'number' &&
                      typeof log.punch_out_lng === 'number')) && (
                    <div className="flex flex-wrap items-center gap-2 pt-2.5 border-t border-white/[0.08]">
                      {log.punch_in_selfie_url && (
                        <button
                          type="button"
                          onClick={() =>
                            setPreviewSelfie({
                              url: log.punch_in_selfie_url!,
                              label: `Punch-In Selfie · ${formatReadableDate(log.date)}`,
                            })
                          }
                          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#0D1410] border border-white/[0.08] hover:border-[#4D7C3E]/50 text-xs font-medium text-[#D1D5DB] hover:text-[#86EFAC] transition-colors"
                        >
                          <Camera className="w-3.5 h-3.5" />
                          <span>In Selfie</span>
                        </button>
                      )}
                      {log.punch_out_selfie_url && (
                        <button
                          type="button"
                          onClick={() =>
                            setPreviewSelfie({
                              url: log.punch_out_selfie_url!,
                              label: `Punch-Out Selfie · ${formatReadableDate(log.date)}`,
                            })
                          }
                          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#0D1410] border border-white/[0.08] hover:border-[#4D7C3E]/50 text-xs font-medium text-[#D1D5DB] hover:text-[#86EFAC] transition-colors"
                        >
                          <Camera className="w-3.5 h-3.5" />
                          <span>Out Selfie</span>
                        </button>
                      )}
                      {log.punch_in_lat !== null && log.punch_in_lng !== null && (
                        <a
                          href={getGoogleMapsUrl(log.punch_in_lat, log.punch_in_lng)}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#0D1410] border border-white/[0.08] hover:border-[#4D7C3E]/50 text-xs font-medium text-[#D1D5DB] hover:text-[#86EFAC] transition-colors"
                        >
                          <MapPin className="w-3.5 h-3.5" />
                          <span>
                            {typeof log.punch_out_lat === 'number' &&
                            typeof log.punch_out_lng === 'number'
                              ? 'In Map'
                              : 'GPS Map'}
                          </span>
                          <ExternalLink className="w-3 h-3" />
                        </a>
                      )}
                      {typeof log.punch_out_lat === 'number' &&
                        typeof log.punch_out_lng === 'number' && (
                          <a
                            href={getGoogleMapsUrl(log.punch_out_lat, log.punch_out_lng)}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#0D1410] border border-white/[0.08] hover:border-[#4D7C3E]/50 text-xs font-medium text-[#D1D5DB] hover:text-[#86EFAC] transition-colors"
                          >
                            <MapPin className="w-3.5 h-3.5" />
                            <span>Out Map</span>
                            <ExternalLink className="w-3 h-3" />
                          </a>
                        )}
                    </div>
                  )}
                </article>
              );
            })}
            </div>
          )}
        </section>
      )}

      {/* Pending Regularization Section (List View) */}
      {viewMode === 'list' && (
        <section className="space-y-3 pt-1">
          <div className="flex items-center justify-between px-1">
            <h3 className="font-serif text-base font-bold text-[#F5F5F0]">
              Pending Regularization
            </h3>
            {pendingRegularizations.length > 0 && (
              <span className="text-xs font-semibold tabular-nums text-[#FCA5A5]">
                {pendingRegularizations.length} pending
              </span>
            )}
          </div>

          {pendingRegularizations.length === 0 ? (
            <div className="bg-[#171717] rounded-2xl p-6 shadow-[0_10px_28px_rgba(0,0,0,0.4)] border border-white/[0.08] text-center space-y-2.5">
              <EmptyRegularizationIllustration />
              <p className="text-sm font-semibold text-[#F5F5F0]">
                No pending regularizations
              </p>
              <p className="text-xs text-[#9CA3AF]">
                All attendance entries for {formatMonthYear(viewYear, viewMonth)} are clear.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
              {pendingRegularizations.map((log) => {
                const ev = evaluatedByDate.get(log.date);
                const isInvalid = Boolean(ev?.isInvalid);
                return (
                  <article
                    key={log.id}
                    className="bg-[#171717] rounded-2xl p-4 shadow-[0_10px_28px_rgba(0,0,0,0.4)] border border-white/[0.08] flex items-center justify-between gap-3"
                  >
                    <div className="flex items-start gap-3 min-w-0">
                      <div
                        className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 border ${
                          isInvalid
                            ? 'bg-[#A31C1B]/20 border-[#A31C1B]/45 text-[#FCA5A5]'
                            : 'bg-amber-950/75 border-amber-500/35 text-amber-300'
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
                                log.punch_out_time ? formatClockTime(log.punch_out_time) : 'Active'
                              }`}
                        </p>
                      </div>
                    </div>
                    <span
                      className={`text-[11px] font-semibold shrink-0 ${
                        isInvalid ? 'text-[#FCA5A5]' : 'text-amber-300'
                      }`}
                    >
                      {isInvalid ? 'Invalid' : 'Awaiting Approval'}
                    </span>
                  </article>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* Selfie Preview Lightbox */}
      {previewSelfie && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-[#171717] border border-white/[0.1] rounded-2xl overflow-hidden max-w-sm w-full shadow-2xl">
            <div className="px-4 py-3 border-b border-white/[0.08] flex items-center justify-between">
              <p className="text-xs font-semibold text-[#F5F5F0] truncate">
                {previewSelfie.label}
              </p>
              <button
                type="button"
                onClick={() => setPreviewSelfie(null)}
                aria-label="Close selfie preview"
                className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-lg text-[#9CA3AF] hover:bg-white/[0.08] hover:text-[#F5F5F0]"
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
