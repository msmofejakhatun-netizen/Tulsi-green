'use client';

import React, { useMemo, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  RefreshCw,
  CalendarDays,
  Clock,
  CalendarOff,
} from 'lucide-react';
import { calculateWorkedHours, getTodayLocalDate } from '@/lib/payroll';
import {
  formatDurationCompact,
  formatDurationMinutes,
  formatReadableDate,
  formatTime12h,
  isDateWithinRange,
  toLocalDateString,
} from '@/lib/staff-helpers';
import type { AttendanceLog, LeaveRequest, StaffShift } from '@/types/database';

interface StaffShiftsTabProps {
  shifts: StaffShift[];
  attendanceLogs: AttendanceLog[];
  leaveRequests: LeaveRequest[];
  refreshing: boolean;
  onRefresh: () => void;
}

const WEEKDAYS = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];

export default function StaffShiftsTab({
  shifts,
  attendanceLogs,
  leaveRequests,
  refreshing,
  onRefresh,
}: StaffShiftsTabProps) {
  const todayStr = getTodayLocalDate();
  const [viewMonth, setViewMonth] = useState<Date>(() => {
    const d = new Date();
    return new Date(d.getFullYear(), d.getMonth(), 1);
  });
  const [selectedDate, setSelectedDate] = useState<string>(todayStr);

  const shiftsByDate = useMemo(() => {
    const map = new Map<string, StaffShift>();
    for (const s of shifts) {
      map.set(s.shift_date, s);
    }
    return map;
  }, [shifts]);

  const logsByDate = useMemo(() => {
    const map = new Map<string, AttendanceLog>();
    for (const l of attendanceLogs) {
      map.set(l.date, l);
    }
    return map;
  }, [attendanceLogs]);

  const activeLeaveForDate = (dateStr: string): LeaveRequest | undefined =>
    leaveRequests.find(
      (r) =>
        (r.status === 'approved' || r.status === 'pending') &&
        isDateWithinRange(dateStr, r.start_date, r.end_date)
    );

  const calendarDays = useMemo(() => {
    const year = viewMonth.getFullYear();
    const month = viewMonth.getMonth();
    const firstWeekday = new Date(year, month, 1).getDay();
    const daysInMonth = new Date(year, month + 1, 0).getDate();

    const cells: Array<{ dateStr: string | null; dayNum: number | null }> = [];
    for (let i = 0; i < firstWeekday; i++) {
      cells.push({ dateStr: null, dayNum: null });
    }
    for (let d = 1; d <= daysInMonth; d++) {
      cells.push({
        dateStr: toLocalDateString(new Date(year, month, d)),
        dayNum: d,
      });
    }
    return cells;
  }, [viewMonth]);

  const getDotClassForDate = (dateStr: string): { color: string; label: string } | null => {
    const leave = activeLeaveForDate(dateStr);
    if (leave) {
      return { color: 'bg-purple-500', label: 'Leave' };
    }

    const log = logsByDate.get(dateStr);
    if (log) {
      if (log.status === 'absent' || log.approval_status === 'rejected') {
        return { color: 'bg-red-500', label: 'Absent' };
      }
      if (
        log.status === 'late' ||
        log.status === 'half_day' ||
        log.approval_status === 'pending'
      ) {
        return { color: 'bg-amber-500', label: 'Pending / Late' };
      }
      return { color: 'bg-emerald-500', label: 'Approved / Present' };
    }

    const shift = shiftsByDate.get(dateStr);
    if (shift) {
      if (dateStr >= todayStr) {
        return { color: 'bg-blue-500', label: 'Upcoming Shift' };
      }
      return { color: 'bg-red-500', label: 'Absent' };
    }

    return null;
  };

  const selectedShift = shiftsByDate.get(selectedDate) ?? null;
  const selectedLog = logsByDate.get(selectedDate) ?? null;
  const selectedLeave = activeLeaveForDate(selectedDate) ?? null;

  const upcomingShifts = useMemo(
    () =>
      shifts
        .filter((s) => s.shift_date >= todayStr)
        .sort((a, b) => a.shift_date.localeCompare(b.shift_date)),
    [shifts, todayStr]
  );

  const handleJumpToday = () => {
    const now = new Date();
    setViewMonth(new Date(now.getFullYear(), now.getMonth(), 1));
    setSelectedDate(todayStr);
  };

  const handlePrevMonth = () => {
    setViewMonth((prev) => new Date(prev.getFullYear(), prev.getMonth() - 1, 1));
  };

  const handleNextMonth = () => {
    setViewMonth((prev) => new Date(prev.getFullYear(), prev.getMonth() + 1, 1));
  };

  const monthTitle = viewMonth.toLocaleDateString('en-US', {
    month: 'long',
    year: 'numeric',
  });

  return (
    <div className="space-y-4">
      {/* Header */}
      <header className="sticky top-0 z-20 bg-white/95 backdrop-blur-md border-b border-slate-200 px-4 h-14 flex items-center justify-between">
        <h1 className="text-base font-bold text-slate-900">My Shifts</h1>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={handleJumpToday}
            className="min-h-[36px] px-3 py-1.5 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-[#0F5132] text-xs font-semibold transition-colors"
          >
            Today
          </button>
          <button
            type="button"
            onClick={onRefresh}
            disabled={refreshing}
            aria-label="Refresh shifts"
            className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl text-slate-600 hover:bg-slate-100 transition-colors"
          >
            <RefreshCw className={`w-4 h-4 ${refreshing ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </header>

      <div className="px-4 space-y-5">
        {/* Monthly Calendar Card */}
        <section className="bg-white border border-slate-200/90 rounded-2xl p-4 space-y-4">
          <div className="flex items-center justify-between">
            <button
              type="button"
              onClick={handlePrevMonth}
              aria-label="Previous month"
              className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl text-slate-600 hover:bg-slate-100 transition-colors"
            >
              <ChevronLeft className="w-5 h-5" />
            </button>
            <h2 className="text-sm font-bold text-slate-900">{monthTitle}</h2>
            <button
              type="button"
              onClick={handleNextMonth}
              aria-label="Next month"
              className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl text-slate-600 hover:bg-slate-100 transition-colors"
            >
              <ChevronRight className="w-5 h-5" />
            </button>
          </div>

          {/* Weekday labels */}
          <div className="grid grid-cols-7 gap-1 text-center">
            {WEEKDAYS.map((day, idx) => (
              <span
                key={`${day}-${idx}`}
                className="text-[11px] font-semibold text-slate-400 py-1"
              >
                {day}
              </span>
            ))}
          </div>

          {/* Date cells */}
          <div className="grid grid-cols-7 gap-1">
            {calendarDays.map((cell, idx) => {
              if (!cell.dateStr || !cell.dayNum) {
                return <div key={`empty-${idx}`} className="h-11" />;
              }

              const isSelected = cell.dateStr === selectedDate;
              const isToday = cell.dateStr === todayStr;
              const dot = getDotClassForDate(cell.dateStr);

              return (
                <button
                  key={cell.dateStr}
                  type="button"
                  onClick={() => setSelectedDate(cell.dateStr!)}
                  aria-label={`${cell.dateStr}${dot ? ` - ${dot.label}` : ''}`}
                  className={`h-11 rounded-xl flex flex-col items-center justify-center gap-1 transition-colors relative ${
                    isSelected
                      ? 'bg-[#0F5132] text-white font-bold shadow-xs'
                      : isToday
                        ? 'bg-emerald-50 text-[#0F5132] font-bold'
                        : 'text-slate-700 hover:bg-slate-100 font-medium'
                  }`}
                >
                  <span className="text-xs font-mono tabular-nums leading-none">
                    {cell.dayNum}
                  </span>
                  <span
                    className={`w-1.5 h-1.5 rounded-full ${
                      dot ? (isSelected ? 'bg-emerald-200' : dot.color) : 'bg-transparent'
                    }`}
                  />
                </button>
              );
            })}
          </div>

          {/* Accessible Color Key */}
          <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center justify-center gap-x-3.5 gap-y-1.5 text-[11px] text-slate-500">
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-emerald-500" />
              Present
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-amber-500" />
              Pending/Late
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-red-500" />
              Absent
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-blue-500" />
              Shift
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-purple-500" />
              Leave
            </span>
          </div>
        </section>

        {/* Selected Date Shift & Attendance Card */}
        <section className="space-y-2.5">
          <h2 className="text-sm font-bold text-slate-900 px-1">
            {formatReadableDate(selectedDate)}
          </h2>

          <div className="bg-white border border-slate-200/90 rounded-2xl p-4 space-y-3.5">
            {selectedShift ? (
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-start gap-3 min-w-0">
                  <div className="w-10 h-10 rounded-xl bg-emerald-50 text-[#0F5132] flex items-center justify-center shrink-0">
                    <Clock className="w-5 h-5" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm font-bold text-slate-900 truncate">
                      {selectedShift.shift_name}
                    </p>
                    <p className="text-xs font-mono tabular-nums text-slate-600 mt-0.5">
                      {formatTime12h(selectedShift.start_time)} –{' '}
                      {formatTime12h(selectedShift.end_time)}
                    </p>
                    {selectedShift.branches?.name && (
                      <p className="text-[11px] text-slate-400 mt-0.5">
                        {selectedShift.branches.name}
                      </p>
                    )}
                  </div>
                </div>
                <span className="text-xs font-mono tabular-nums font-bold text-[#0F5132] shrink-0">
                  {formatDurationCompact(selectedShift.duration_minutes)}
                </span>
              </div>
            ) : (
              <div className="flex items-center gap-3 text-xs text-slate-500">
                <CalendarDays className="w-4 h-4 text-slate-400 shrink-0" />
                <span>No shift scheduled in Supabase for this date.</span>
              </div>
            )}

            {selectedLeave && (
              <div className="pt-3 border-t border-slate-100 flex items-center justify-between gap-2 text-xs">
                <span className="inline-flex items-center gap-1.5 font-semibold text-purple-700 capitalize">
                  <CalendarOff className="w-3.5 h-3.5" />
                  {selectedLeave.leave_type} Leave
                </span>
                <span className="capitalize font-medium text-slate-600">
                  {selectedLeave.status}
                </span>
              </div>
            )}

            {selectedLog && (
              <div className="pt-3 border-t border-slate-100 flex items-center justify-between gap-2 text-xs">
                <div>
                  <p className="text-[11px] text-slate-400">Attendance Punch</p>
                  <p className="font-mono tabular-nums font-semibold text-slate-900 mt-0.5">
                    {selectedLog.punch_in_time
                      ? new Date(selectedLog.punch_in_time).toLocaleTimeString('en-IN', {
                          hour: '2-digit',
                          minute: '2-digit',
                          hour12: true,
                        })
                      : '—'}{' '}
                    →{' '}
                    {selectedLog.punch_out_time
                      ? new Date(selectedLog.punch_out_time).toLocaleTimeString('en-IN', {
                          hour: '2-digit',
                          minute: '2-digit',
                          hour12: true,
                        })
                      : 'In Shift'}
                    {calculateWorkedHours(selectedLog.punch_in_time, selectedLog.punch_out_time) > 0
                      ? ` · ${calculateWorkedHours(selectedLog.punch_in_time, selectedLog.punch_out_time)}h`
                      : ''}
                  </p>
                </div>
                <div className="text-right">
                  <p
                    className={`font-semibold capitalize ${
                      selectedLog.status === 'present'
                        ? 'text-emerald-700'
                        : selectedLog.status === 'absent'
                          ? 'text-red-600'
                          : 'text-amber-700'
                    }`}
                  >
                    {selectedLog.status.replace('_', ' ')}
                  </p>
                  <p className="text-[11px] text-slate-400 capitalize">
                    {selectedLog.approval_status}
                  </p>
                </div>
              </div>
            )}
          </div>
        </section>

        {/* Upcoming Shifts List */}
        <section className="space-y-2.5 pb-2">
          <div className="flex items-center justify-between px-1">
            <h2 className="text-sm font-bold text-slate-900">Upcoming Shifts</h2>
            <span className="text-xs font-mono tabular-nums text-slate-500">
              {upcomingShifts.length} scheduled
            </span>
          </div>

          {upcomingShifts.length === 0 ? (
            <div className="bg-white border border-slate-200/90 rounded-2xl p-6 text-center text-xs text-slate-500">
              No upcoming shifts assigned yet. Your manager can schedule shifts from the Admin or
              Manager dashboard.
            </div>
          ) : (
            <div className="space-y-2.5">
              {upcomingShifts.slice(0, 10).map((shift) => (
                <button
                  key={shift.id}
                  type="button"
                  onClick={() => setSelectedDate(shift.shift_date)}
                  className="w-full text-left bg-white border border-slate-200/90 rounded-2xl p-4 flex items-center justify-between gap-3 hover:border-emerald-300 transition-colors"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-1 self-stretch rounded-full bg-[#15803D] shrink-0" />
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-slate-900 truncate">
                        {shift.shift_name}
                      </p>
                      <p className="text-xs text-slate-500 mt-0.5">
                        {formatReadableDate(shift.shift_date)}
                      </p>
                      <p className="text-xs font-mono tabular-nums text-slate-700 mt-0.5">
                        {formatTime12h(shift.start_time)} – {formatTime12h(shift.end_time)}
                      </p>
                    </div>
                  </div>
                  <span className="text-xs font-mono tabular-nums font-bold text-[#0F5132] shrink-0">
                    {formatDurationMinutes(shift.duration_minutes)}
                  </span>
                </button>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
