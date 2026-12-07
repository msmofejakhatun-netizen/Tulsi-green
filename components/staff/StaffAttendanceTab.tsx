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
  formatMinutesAsDuration,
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
      <circle cx="48" cy="42" r="34" fill="#EBF4FC" />
      <rect
        x="24"
        y="14"
        width="40"
        height="52"
        rx="8"
        fill="#FFFFFF"
        stroke="#CBD5E1"
        strokeWidth="2"
      />
      <rect x="32" y="25" width="24" height="4" rx="2" fill="#CBD5E1" />
      <rect x="32" y="34" width="18" height="4" rx="2" fill="#E2E8F0" />
      <rect x="32" y="43" width="22" height="4" rx="2" fill="#E2E8F0" />
      <circle
        cx="62"
        cy="54"
        r="12"
        fill="#FFFFFF"
        stroke="#1577C7"
        strokeWidth="2.5"
      />
      <path
        d="M71 63L78 70"
        stroke="#1577C7"
        strokeWidth="3"
        strokeLinecap="round"
      />
      <path
        d="M58 54L60.8 56.8L66.5 51.2"
        stroke="#15803D"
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
        .sort((a, b) => b.date.localeCompare(a.date)),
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

  const selectedLog = selectedDayKey ? logsByDate.get(selectedDayKey) || null : null;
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
        return 'bg-[#DCFCE7] text-[#15803D]';
      case 'absent':
        return 'bg-[#FEE2E2] text-[#DC2626]';
      case 'half_day':
        return 'bg-[#FEF08A] text-[#B45309]';
      case 'on_leave':
        return 'bg-[#DBEAFE] text-[#1D4ED8]';
      case 'holiday':
        return 'bg-[#EDE9FE] text-[#6D28D9]';
      case 'week_off':
        return 'bg-[#E5E7EB] text-[#4B5563]';
      case 'invalid':
        return 'bg-[#F3F4F6] text-[#B91C1C] border border-rose-200/80';
      case 'future':
        return 'bg-slate-50 text-slate-400';
      default:
        return 'bg-slate-50 text-slate-700';
    }
  };

  return (
    <div className="px-4 pt-5 pb-6 space-y-4">
      {/* Header & View Switcher */}
      <header className="flex items-center justify-between gap-3">
        <h1 className="text-xl font-bold text-slate-900 tracking-tight">Calendar</h1>

        <div
          role="group"
          aria-label="Calendar view mode"
          className="bg-white border border-slate-200/80 rounded-full p-1 shadow-2xs inline-flex items-center gap-1"
        >
          <button
            type="button"
            onClick={() => setViewMode('grid')}
            aria-label="Grid calendar view"
            aria-pressed={viewMode === 'grid'}
            className={`w-9 h-8 rounded-full flex items-center justify-center transition-colors ${
              viewMode === 'grid'
                ? 'bg-[#1577C7] text-white shadow-xs'
                : 'text-slate-500 hover:text-slate-800'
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
                ? 'bg-[#1577C7] text-white shadow-xs'
                : 'text-slate-500 hover:text-slate-800'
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
          className="w-10 h-10 rounded-full bg-[#EBF4FC] text-[#1577C7] hover:bg-[#dcebfa] active:scale-95 flex items-center justify-center transition-all"
        >
          <ChevronLeft className="w-5 h-5" />
        </button>

        <h2 className="text-base font-bold text-slate-900 tabular-nums">
          {formatMonthYear(viewYear, viewMonth)}
        </h2>

        <button
          type="button"
          onClick={handleNextMonth}
          aria-label="Next month"
          className="w-10 h-10 rounded-full bg-[#EBF4FC] text-[#1577C7] hover:bg-[#dcebfa] active:scale-95 flex items-center justify-center transition-all"
        >
          <ChevronRight className="w-5 h-5" />
        </button>
      </div>

      {viewMode === 'grid' ? (
        <>
          {/* 7-Column Attendance Grid Card */}
          <section className="bg-white rounded-2xl p-4 shadow-[0_2px_10px_rgba(15,23,42,0.04)] border border-slate-200/70 space-y-4">
            {/* Weekday Headers */}
            <div className="grid grid-cols-7 gap-1.5 text-center">
              {WEEKDAYS.map((day) => (
                <span
                  key={day}
                  className="text-[11px] font-semibold text-slate-400 tracking-tight"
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
                    className="aspect-square rounded-lg bg-slate-100 animate-pulse"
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
                          ? 'ring-2 ring-[#1577C7] ring-offset-1'
                          : isSelected
                            ? 'ring-2 ring-slate-800/40 ring-offset-1'
                            : ''
                      }`}
                    >
                      <span className={showBottomStrip ? '-mt-2' : ''}>{cell.day}</span>

                      {cell.category === 'invalid' ? (
                        <span className="absolute inset-x-0 bottom-0 h-3.5 bg-amber-100/95 flex items-center justify-center">
                          <AlertTriangle className="w-2.5 h-2.5 text-[#D97706]" />
                        </span>
                      ) : cell.hasLateOrEarly ? (
                        <span className="absolute inset-x-0 bottom-0 h-3.5 bg-amber-100/95 flex items-center justify-center">
                          <Clock className="w-2.5 h-2.5 text-[#EA580C]" />
                        </span>
                      ) : null}
                    </button>
                  );
                })}
              </div>
            )}

            {/* Clean 2-Row Status Legend */}
            <div className="pt-3 border-t border-slate-100 space-y-2 text-[11px] text-slate-600">
              <div className="flex flex-wrap items-center gap-x-3.5 gap-y-1.5">
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-full border-2 border-[#1577C7] bg-white" />
                  <span>Today</span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-full bg-[#22C55E]" />
                  <span>Full Day</span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-full bg-[#EF4444]" />
                  <span>Absent</span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-full bg-[#3B82F6]" />
                  <span>On leave</span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-full bg-[#EAB308]" />
                  <span>Half Day</span>
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-x-3.5 gap-y-1.5">
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-full bg-[#9CA3AF]" />
                  <span>Week Off</span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-full bg-[#8B5CF6]" />
                  <span>Holiday</span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <Clock className="w-3 h-3 text-[#EA580C]" />
                  <span>Late / Early</span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <AlertTriangle className="w-3 h-3 text-[#D97706]" />
                  <span>Invalid / Error</span>
                </span>
              </div>
            </div>
          </section>

          {/* Selected Day Detail Card */}
          {selectedDayKey && (selectedLog || selectedHoliday || selectedLeave) && (
            <section className="bg-white rounded-2xl p-4 shadow-[0_2px_10px_rgba(15,23,42,0.04)] border border-slate-200/70 space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="text-xs font-bold text-slate-900">
                    {formatReadableDate(selectedDayKey)}
                  </p>
                  <p className="text-[11px] text-slate-500 mt-0.5">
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
                    className="text-xs font-semibold text-[#1577C7] hover:underline whitespace-nowrap"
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
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-orange-50 border border-orange-200 text-[10px] font-semibold text-orange-700">
                          Late{selectedEvaluated.lateMinutes > 0 ? ` by ${selectedEvaluated.lateMinutes}m` : ''}
                        </span>
                      )}
                      {selectedEvaluated.isEarly && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-50 border border-amber-200 text-[10px] font-semibold text-amber-700">
                          Early{selectedEvaluated.earlyMinutes > 0 ? ` by ${selectedEvaluated.earlyMinutes}m` : ''}
                        </span>
                      )}
                    </div>
                  )}
                  {selectedEvaluated.statusReason && (
                    <p className="text-[11px] font-medium text-rose-600 flex items-center gap-1.5">
                      <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                      <span>{selectedEvaluated.statusReason}</span>
                    </p>
                  )}
                </div>
              )}

              {selectedLog && (
                <div className="grid grid-cols-3 gap-2 pt-2.5 border-t border-slate-100 text-xs">
                  <div>
                    <p className="text-[11px] text-slate-400">Punch In</p>
                    <p className="font-mono tabular-nums font-semibold text-slate-900 mt-0.5">
                      {formatClockTime(selectedLog.punch_in_time)}
                    </p>
                  </div>
                  <div>
                    <p className="text-[11px] text-slate-400">Punch Out</p>
                    <p className="font-mono tabular-nums font-semibold text-slate-900 mt-0.5">
                      {selectedLog.punch_out_time
                        ? formatClockTime(selectedLog.punch_out_time)
                        : selectedDayKey === todayStr
                          ? 'Active'
                          : 'Missing'}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="text-[11px] text-slate-400">Net Worked</p>
                    <p className="font-mono tabular-nums font-semibold text-[#1577C7] mt-0.5">
                      {selectedEvaluated && selectedEvaluated.workedMinutes > 0
                        ? formatMinutesAsDuration(selectedEvaluated.workedMinutes)
                        : '—'}
                    </p>
                    {selectedEvaluated && selectedEvaluated.breakMinutes > 0 && (
                      <p className="text-[10px] text-slate-400">
                        -{selectedEvaluated.breakMinutes}m break
                      </p>
                    )}
                  </div>
                </div>
              )}
            </section>
          )}
        </>
      ) : (
        /* List View for Selected Month */
        <section className="space-y-3">
          {monthLogs.length === 0 ? (
            <div className="bg-white rounded-2xl p-8 border border-slate-200/70 shadow-[0_2px_10px_rgba(15,23,42,0.04)] text-center space-y-2">
              <Clock className="w-8 h-8 text-slate-300 mx-auto" />
              <p className="text-sm font-semibold text-slate-800">
                No attendance logs in {formatMonthYear(viewYear, viewMonth)}
              </p>
              <p className="text-xs text-slate-500">
                Use the arrows above to browse other months.
              </p>
            </div>
          ) : (
            monthLogs.map((log) => {
              const ev = evaluatedByDate.get(log.date);
              const statusColor = ev?.isInvalid
                ? 'text-rose-700'
                : ev?.attendanceStatus === 'absent'
                  ? 'text-[#DC2626]'
                  : ev?.attendanceStatus === 'half_day'
                    ? 'text-[#B45309]'
                    : 'text-[#15803D]';

              return (
                <article
                  key={log.id}
                  className="bg-white rounded-2xl p-4 shadow-[0_2px_10px_rgba(15,23,42,0.04)] border border-slate-200/70 space-y-3"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="text-sm font-bold text-slate-900">
                        {formatReadableDate(log.date)}
                      </p>
                      <p className="text-xs text-slate-500 mt-0.5">
                        {log.branches?.name || 'Assigned Branch'}
                      </p>
                    </div>
                    <div className="text-right text-xs">
                      <p className={`font-semibold ${statusColor}`}>
                        {ev?.displayLabel || log.status.replace('_', ' ')}
                      </p>
                      <p className="text-[11px] text-slate-400 capitalize mt-0.5">
                        {log.approval_status}
                      </p>
                    </div>
                  </div>

                  {ev && (ev.isLate || ev.isEarly || ev.statusReason) && (
                    <div className="space-y-1">
                      {(ev.isLate || ev.isEarly) && (
                        <div className="flex flex-wrap items-center gap-1.5">
                          {ev.isLate && (
                            <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-orange-50 border border-orange-200 text-[10px] font-semibold text-orange-700">
                              Late{ev.lateMinutes > 0 ? ` by ${ev.lateMinutes}m` : ''}
                            </span>
                          )}
                          {ev.isEarly && (
                            <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-amber-50 border border-amber-200 text-[10px] font-semibold text-amber-700">
                              Early{ev.earlyMinutes > 0 ? ` by ${ev.earlyMinutes}m` : ''}
                            </span>
                          )}
                        </div>
                      )}
                      {ev.statusReason && (
                        <p className="text-[11px] font-medium text-rose-600 flex items-center gap-1.5">
                          <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                          <span>{ev.statusReason}</span>
                        </p>
                      )}
                    </div>
                  )}

                  <div className="grid grid-cols-3 gap-2 pt-2.5 border-t border-slate-100 text-xs">
                    <div>
                      <p className="text-[11px] text-slate-400">Punch In</p>
                      <p className="font-mono tabular-nums font-semibold text-slate-900 mt-0.5">
                        {formatClockTime(log.punch_in_time)}
                      </p>
                    </div>
                    <div>
                      <p className="text-[11px] text-slate-400">Punch Out</p>
                      <p className="font-mono tabular-nums font-semibold text-slate-900 mt-0.5">
                        {log.punch_out_time
                          ? formatClockTime(log.punch_out_time)
                          : log.date === todayStr
                            ? 'Active'
                            : 'Missing'}
                      </p>
                    </div>
                    <div className="text-right">
                      <p className="text-[11px] text-slate-400">Net Worked</p>
                      <p className="font-mono tabular-nums font-semibold text-[#1577C7] mt-0.5">
                        {ev && ev.workedMinutes > 0
                          ? formatMinutesAsDuration(ev.workedMinutes)
                          : '—'}
                      </p>
                    </div>
                  </div>

                  {(log.punch_in_selfie_url ||
                    log.punch_out_selfie_url ||
                    (log.punch_in_lat !== null && log.punch_in_lng !== null)) && (
                    <div className="flex flex-wrap items-center gap-2 pt-2.5 border-t border-slate-100">
                      {log.punch_in_selfie_url && (
                        <button
                          type="button"
                          onClick={() =>
                            setPreviewSelfie({
                              url: log.punch_in_selfie_url!,
                              label: `Punch-In Selfie · ${formatReadableDate(log.date)}`,
                            })
                          }
                          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#F4F7FA] hover:bg-[#EBF4FC] text-xs font-medium text-slate-700 hover:text-[#1577C7] transition-colors"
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
                          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#F4F7FA] hover:bg-[#EBF4FC] text-xs font-medium text-slate-700 hover:text-[#1577C7] transition-colors"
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
                          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#F4F7FA] hover:bg-[#EBF4FC] text-xs font-medium text-slate-700 hover:text-[#1577C7] transition-colors ml-auto"
                        >
                          <MapPin className="w-3.5 h-3.5" />
                          <span>GPS Map</span>
                          <ExternalLink className="w-3 h-3" />
                        </a>
                      )}
                    </div>
                  )}
                </article>
              );
            })
          )}
        </section>
      )}

      {/* Pending Regularization Section */}
      <section className="space-y-3 pt-1">
        <div className="flex items-center justify-between px-1">
          <h3 className="text-base font-bold text-slate-900">Pending Regularization</h3>
          {pendingRegularizations.length > 0 && (
            <span className="text-xs font-semibold tabular-nums text-[#1577C7]">
              {pendingRegularizations.length} pending
            </span>
          )}
        </div>

        {pendingRegularizations.length === 0 ? (
          <div className="bg-white rounded-2xl p-6 shadow-[0_2px_10px_rgba(15,23,42,0.04)] border border-slate-200/70 text-center space-y-2.5">
            <EmptyRegularizationIllustration />
            <p className="text-sm font-semibold text-slate-800">
              No pending regularizations
            </p>
            <p className="text-xs text-slate-500">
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
                  className="bg-white rounded-2xl p-4 shadow-[0_2px_10px_rgba(15,23,42,0.04)] border border-slate-200/70 flex items-center justify-between gap-3"
                >
                  <div className="flex items-start gap-3 min-w-0">
                    <div
                      className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                        isInvalid
                          ? 'bg-amber-100 text-amber-700'
                          : 'bg-[#EBF4FC] text-[#1577C7]'
                      }`}
                    >
                      {isInvalid ? (
                        <AlertTriangle className="w-4 h-4" />
                      ) : (
                        <Clock className="w-4 h-4" />
                      )}
                    </div>
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-slate-900">
                        {formatReadableDate(log.date)}
                      </p>
                      <p className="text-[11px] text-slate-500 mt-0.5 truncate">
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
                      isInvalid ? 'text-rose-600' : 'text-amber-700'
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

      {/* Selfie Preview Lightbox */}
      {previewSelfie && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/80 backdrop-blur-sm p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-white rounded-2xl overflow-hidden max-w-sm w-full shadow-2xl">
            <div className="px-4 py-3 border-b border-slate-100 flex items-center justify-between">
              <p className="text-xs font-semibold text-slate-900 truncate">
                {previewSelfie.label}
              </p>
              <button
                type="button"
                onClick={() => setPreviewSelfie(null)}
                aria-label="Close selfie preview"
                className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="bg-slate-950 aspect-[4/3] relative flex items-center justify-center">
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
