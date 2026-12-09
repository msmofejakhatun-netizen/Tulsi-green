'use client';

import React, { useMemo, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  RefreshCw,
  CalendarDays,
  Clock,
  CalendarOff,
  MapPin,
} from 'lucide-react';
import { getTodayLocalDate } from '@/lib/payroll';
import {
  formatDurationCompact,
  formatDurationMinutes,
  formatReadableDate,
  formatTime12h,
  getTotalShiftMinutes,
  isDateWithinRange,
  sortShiftsChronologically,
  toLocalDateString,
} from '@/lib/staff-helpers';
import {
  DEFAULT_ATTENDANCE_RULES,
  evaluateAttendanceLog,
  formatMinutesAsDuration,
  isShiftOpen,
  type AttendanceRules,
} from '@/lib/attendance-rules';
import type { AttendanceLog, LeaveRequest, StaffShift } from '@/types/database';

interface StaffShiftsTabProps {
  shifts: StaffShift[];
  attendanceLogs: AttendanceLog[];
  leaveRequests: LeaveRequest[];
  rules?: AttendanceRules;
  refreshing: boolean;
  onRefresh: () => void;
}

const WEEKDAYS = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];

export default function StaffShiftsTab({
  shifts,
  attendanceLogs,
  leaveRequests,
  rules = DEFAULT_ATTENDANCE_RULES,
  refreshing,
  onRefresh,
}: StaffShiftsTabProps) {
  const todayStr = getTodayLocalDate();
  const [viewMonth, setViewMonth] = useState<Date>(() => {
    const d = new Date();
    return new Date(d.getFullYear(), d.getMonth(), 1);
  });
  const [selectedDate, setSelectedDate] = useState<string>(todayStr);

  // Group all shifts per date in chronological order (supports single & split shifts)
  const shiftsByDate = useMemo(() => {
    const map = new Map<string, StaffShift[]>();
    for (const s of shifts) {
      const list = map.get(s.shift_date) || [];
      list.push(s);
      map.set(s.shift_date, list);
    }
    for (const [dateKey, list] of map.entries()) {
      map.set(dateKey, sortShiftsChronologically(list));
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
      const ev = evaluateAttendanceLog(log, shifts, rules, todayStr);
      if (ev.attendanceStatus === 'absent' || ev.isInvalid) {
        return { color: 'bg-red-500', label: ev.displayLabel };
      }
      if (
        ev.attendanceStatus === 'half_day' ||
        ev.isLate ||
        ev.isEarly ||
        log.approval_status === 'pending'
      ) {
        return { color: 'bg-amber-500', label: 'Pending / Late / Half-Day' };
      }
      return { color: 'bg-emerald-500', label: 'Approved / Full Day' };
    }

    const dayShifts = shiftsByDate.get(dateStr);
    if (dayShifts && dayShifts.length > 0) {
      if (dateStr >= todayStr) {
        return {
          color: 'bg-blue-500',
          label: dayShifts.length > 1 ? `Split Shift (${dayShifts.length})` : 'Upcoming Shift',
        };
      }
      return { color: 'bg-red-500', label: 'Absent' };
    }

    return null;
  };

  const selectedShifts = useMemo(
    () => shiftsByDate.get(selectedDate) ?? [],
    [shiftsByDate, selectedDate]
  );
  const selectedTotalMinutes = useMemo(
    () => getTotalShiftMinutes(selectedShifts),
    [selectedShifts]
  );
  const selectedLog = logsByDate.get(selectedDate) ?? null;
  const selectedEvaluated = selectedLog
    ? evaluateAttendanceLog(selectedLog, shifts, rules, todayStr)
    : null;
  const selectedLeave = activeLeaveForDate(selectedDate) ?? null;

  // Group upcoming shifts by date in chronological order
  const upcomingShiftGroups = useMemo(() => {
    const groups: Array<{ date: string; shifts: StaffShift[]; totalMinutes: number }> = [];
    for (const [dateStr, dayShifts] of shiftsByDate.entries()) {
      if (dateStr >= todayStr) {
        groups.push({
          date: dateStr,
          shifts: dayShifts,
          totalMinutes: getTotalShiftMinutes(dayShifts),
        });
      }
    }
    return groups.sort((a, b) => a.date.localeCompare(b.date));
  }, [shiftsByDate, todayStr]);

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
      <header className="sticky top-0 z-20 bg-[#171717]/95 backdrop-blur-md border-b border-white/[0.08] px-4 h-14 flex items-center justify-between">
        <h1 className="font-serif text-lg font-bold text-[#F5F5F0]">My Shifts</h1>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={handleJumpToday}
            className="min-h-[36px] px-3 py-1.5 rounded-lg bg-[#0D261B] hover:bg-[#143728] border border-[#4D7C3E]/40 text-[#86EFAC] text-xs font-semibold transition-colors"
          >
            Today
          </button>
          <button
            type="button"
            onClick={onRefresh}
            disabled={refreshing}
            aria-label="Refresh shifts"
            className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl text-[#9CA3AF] hover:text-[#F5F5F0] hover:bg-white/[0.06] transition-colors"
          >
            <RefreshCw className={`w-4 h-4 ${refreshing ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </header>

      <div className="px-4 space-y-5">
        {/* Monthly Calendar Card */}
        <section className="bg-[#171717] border border-white/[0.08] shadow-[0_12px_32px_rgba(0,0,0,0.45)] rounded-2xl p-4 space-y-4">
          <div className="flex items-center justify-between">
            <button
              type="button"
              onClick={handlePrevMonth}
              aria-label="Previous month"
              className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl text-[#9CA3AF] hover:text-[#F5F5F0] hover:bg-white/[0.06] transition-colors"
            >
              <ChevronLeft className="w-5 h-5" />
            </button>
            <h2 className="font-serif text-sm font-bold text-[#F5F5F0]">{monthTitle}</h2>
            <button
              type="button"
              onClick={handleNextMonth}
              aria-label="Next month"
              className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl text-[#9CA3AF] hover:text-[#F5F5F0] hover:bg-white/[0.06] transition-colors"
            >
              <ChevronRight className="w-5 h-5" />
            </button>
          </div>

          {/* Weekday labels */}
          <div className="grid grid-cols-7 gap-1 text-center">
            {WEEKDAYS.map((day, idx) => (
              <span
                key={`${day}-${idx}`}
                className="text-[11px] font-semibold text-[#9CA3AF] py-1"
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
              const shiftCount = shiftsByDate.get(cell.dateStr)?.length ?? 0;

              return (
                <button
                  key={cell.dateStr}
                  type="button"
                  onClick={() => setSelectedDate(cell.dateStr!)}
                  aria-label={`${cell.dateStr}${dot ? ` - ${dot.label}` : ''}`}
                  className={`h-11 rounded-xl flex flex-col items-center justify-center gap-1 transition-colors relative ${
                    isSelected
                      ? 'bg-[#A31C1B] text-[#F5F5F0] font-bold shadow-sm'
                      : isToday
                        ? 'bg-[#0D261B] border border-[#4D7C3E]/50 text-[#86EFAC] font-bold'
                        : 'text-[#D1D5DB] hover:bg-white/[0.06] font-medium'
                  }`}
                >
                  <span className="text-xs font-mono tabular-nums leading-none">
                    {cell.dayNum}
                  </span>
                  <span className="inline-flex items-center gap-0.5 h-1.5">
                    <span
                      className={`w-1.5 h-1.5 rounded-full ${
                        dot ? (isSelected ? 'bg-[#F5F5F0]' : dot.color) : 'bg-transparent'
                      }`}
                    />
                    {shiftCount > 1 && (
                      <span
                        className={`w-1.5 h-1.5 rounded-full ${
                          isSelected ? 'bg-[#F5F5F0]' : dot?.color || 'bg-sky-400'
                        }`}
                      />
                    )}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Accessible Color Key */}
          <div className="pt-3 border-t border-white/[0.08] flex flex-wrap items-center justify-center gap-x-3.5 gap-y-1.5 text-[11px] text-[#9CA3AF]">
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
              Shift (•• Split)
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-purple-500" />
              Leave
            </span>
          </div>
        </section>

        {/* Selected Date Multi-Shift & Attendance Card */}
        <section className="space-y-2.5">
          <div className="flex items-center justify-between px-1">
            <h2 className="font-serif text-sm font-bold text-[#F5F5F0]">
              {formatReadableDate(selectedDate)}
            </h2>
            {selectedShifts.length > 0 && (
              <span className="text-xs font-mono tabular-nums font-bold text-[#86EFAC]">
                Total {formatDurationMinutes(selectedTotalMinutes)}
              </span>
            )}
          </div>

          <div className="bg-[#171717] border border-white/[0.08] shadow-[0_10px_28px_rgba(0,0,0,0.4)] rounded-2xl p-4 space-y-3.5">
            {selectedShifts.length > 0 ? (
              <div className="divide-y divide-white/[0.08]">
                {selectedShifts.map((shift, idx) => (
                  <div
                    key={shift.id}
                    className="py-2.5 first:pt-0 last:pb-0 flex items-start justify-between gap-3"
                  >
                    <div className="flex items-start gap-3 min-w-0">
                      <div className="w-9 h-9 rounded-xl bg-[#0D261B] border border-[#4D7C3E]/35 text-[#86EFAC] flex items-center justify-center shrink-0">
                        <Clock className="w-4 h-4" />
                      </div>
                      <div className="min-w-0">
                        <p className="text-sm font-bold text-[#F5F5F0] truncate">
                          {selectedShifts.length > 1 ? `Shift ${idx + 1} · ` : ''}
                          {shift.shift_name}
                        </p>
                        <p className="text-xs font-mono tabular-nums text-[#D1D5DB] mt-0.5">
                          {isShiftOpen(shift)
                            ? 'Open Shift (Flexible Timing)'
                            : `${formatTime12h(shift.start_time)} – ${formatTime12h(shift.end_time)}`}
                        </p>
                        {shift.branches?.name && (
                          <p className="text-[11px] text-[#9CA3AF] mt-0.5 inline-flex items-center gap-1">
                            <MapPin className="w-3 h-3 shrink-0" />
                            <span className="truncate">{shift.branches.name}</span>
                          </p>
                        )}
                      </div>
                    </div>
                    <span className="text-xs font-mono tabular-nums font-bold text-[#86EFAC] shrink-0">
                      {isShiftOpen(shift)
                        ? 'Flexible'
                        : formatDurationCompact(shift.duration_minutes)}
                    </span>
                  </div>
                ))}
              </div>
            ) : (
              <div className="flex items-center gap-3 text-xs text-[#9CA3AF]">
                <CalendarDays className="w-4 h-4 text-[#6B7280] shrink-0" />
                <span>No shift scheduled in Supabase for this date.</span>
              </div>
            )}

            {selectedLeave && (
              <div className="pt-3 border-t border-white/[0.08] flex items-center justify-between gap-2 text-xs">
                <span className="inline-flex items-center gap-1.5 font-semibold text-purple-300 capitalize">
                  <CalendarOff className="w-3.5 h-3.5" />
                  {selectedLeave.leave_type} Leave
                </span>
                <span className="capitalize font-medium text-[#9CA3AF]">
                  {selectedLeave.status}
                </span>
              </div>
            )}

            {selectedLog && selectedEvaluated && (
              <div className="pt-3 border-t border-white/[0.08] flex items-center justify-between gap-2 text-xs">
                <div>
                  <p className="text-[11px] text-[#9CA3AF]">Attendance Punch</p>
                  <p className="font-mono tabular-nums font-semibold text-[#F5F5F0] mt-0.5">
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
                      : selectedEvaluated.isMissingPunchOut
                        ? 'Missing'
                        : 'In Shift'}
                    {selectedEvaluated.workedMinutes > 0
                      ? ` · ${formatMinutesAsDuration(selectedEvaluated.workedMinutes)}`
                      : ''}
                  </p>
                </div>
                <div className="text-right">
                  <p
                    className={`font-semibold ${
                      selectedEvaluated.attendanceStatus === 'present'
                        ? 'text-[#86EFAC]'
                        : selectedEvaluated.attendanceStatus === 'absent' ||
                            selectedEvaluated.isInvalid
                          ? 'text-[#FCA5A5]'
                          : 'text-amber-300'
                    }`}
                  >
                    {selectedEvaluated.displayLabel}
                  </p>
                  <p className="text-[11px] text-[#9CA3AF] capitalize">
                    {selectedLog.approval_status}
                  </p>
                </div>
              </div>
            )}
          </div>
        </section>

        {/* Upcoming Shifts Grouped by Date */}
        <section className="space-y-2.5 pb-2">
          <div className="flex items-center justify-between px-1">
            <h2 className="font-serif text-sm font-bold text-[#F5F5F0]">Upcoming Shifts</h2>
            <span className="text-xs font-mono tabular-nums text-[#9CA3AF]">
              {upcomingShiftGroups.length}{' '}
              {upcomingShiftGroups.length === 1 ? 'day' : 'days'}
            </span>
          </div>

          {upcomingShiftGroups.length === 0 ? (
            <div className="bg-[#171717] border border-white/[0.08] rounded-2xl p-6 text-center text-xs text-[#9CA3AF]">
              No upcoming shifts assigned yet. Your manager can schedule shifts from the Admin or
              Manager dashboard.
            </div>
          ) : (
            <div className="space-y-2.5">
              {upcomingShiftGroups.slice(0, 10).map((group) => (
                <button
                  key={group.date}
                  type="button"
                  onClick={() => setSelectedDate(group.date)}
                  className="w-full text-left bg-[#171717] border border-white/[0.08] rounded-2xl p-4 space-y-2.5 hover:border-[#4D7C3E]/50 transition-colors"
                >
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs font-bold text-[#F5F5F0]">
                      {formatReadableDate(group.date)}
                      {group.shifts.length > 1 ? ` · Split Shift (${group.shifts.length})` : ''}
                    </p>
                    <span className="text-xs font-mono tabular-nums font-bold text-[#86EFAC] shrink-0">
                      Total {formatDurationMinutes(group.totalMinutes)}
                    </span>
                  </div>

                  <div className="space-y-1.5 pt-1 border-t border-white/[0.08]">
                    {group.shifts.map((shift, idx) => (
                      <div
                        key={shift.id}
                        className="flex items-center justify-between gap-2 text-xs"
                      >
                        <div className="min-w-0">
                          <p className="font-semibold text-[#F5F5F0] truncate">
                            {group.shifts.length > 1 ? `Shift ${idx + 1}: ` : ''}
                            {shift.shift_name}
                          </p>
                          <p className="font-mono tabular-nums text-[#9CA3AF] text-[11px]">
                            {isShiftOpen(shift)
                              ? 'Open Shift (Flexible)'
                              : `${formatTime12h(shift.start_time)} – ${formatTime12h(shift.end_time)}`}
                            {shift.branches?.name ? ` · ${shift.branches.name}` : ''}
                          </p>
                        </div>
                        <span className="text-[11px] font-mono tabular-nums font-semibold text-[#D1D5DB] shrink-0">
                          {isShiftOpen(shift)
                            ? 'Flexible'
                            : formatDurationCompact(shift.duration_minutes)}
                        </span>
                      </div>
                    ))}
                  </div>
                </button>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
