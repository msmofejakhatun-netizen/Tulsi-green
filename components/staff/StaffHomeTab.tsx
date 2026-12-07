'use client';

import React, { useMemo, useState } from 'react';
import {
  Bell,
  CalendarDays,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clock,
  Coffee,
  Timer,
  TrendingUp,
  LogIn,
  LogOut as LogOutIcon,
  Loader2,
  MapPin,
  Camera,
  ExternalLink,
  CheckCircle2,
  Megaphone,
  AlertTriangle,
  X,
} from 'lucide-react';
import { getGoogleMapsUrl } from '@/lib/geo';
import { getTodayLocalDate } from '@/lib/payroll';
import {
  addDaysToDateString,
  formatTime12h,
  parseLocalDate,
  sortShiftsChronologically,
} from '@/lib/staff-helpers';
import {
  DEFAULT_ATTENDANCE_RULES,
  calculateSpannedBreakMinutes,
  evaluateAttendanceLog,
  formatHoursCompact,
  formatMinutesAsDuration,
  isShiftOpen,
  type AttendanceRules,
} from '@/lib/attendance-rules';
import type {
  Announcement,
  AttendanceLog,
  StaffShift,
  UserProfile,
} from '@/types/database';

export type StaffNavTab = 'calendar' | 'leaves' | 'home' | 'announcements' | 'more';

interface StaffHomeTabProps {
  profile: UserProfile;
  now: Date;
  selectedDate: string;
  onSelectDate: (dateStr: string) => void;
  allLogs: AttendanceLog[];
  shifts: StaffShift[];
  announcements: Announcement[];
  rules?: AttendanceRules;
  loading: boolean;
  busyAction: boolean;
  onPunchAction: (action: 'Punch In' | 'Punch Out') => void;
  onNavigateTab: (tab: StaffNavTab) => void;
}

function formatPillDate(dateStr: string): string {
  const dt = parseLocalDate(dateStr);
  const weekday = dt.toLocaleDateString('en-US', { weekday: 'short' });
  const day = String(dt.getDate()).padStart(2, '0');
  const month = dt.toLocaleDateString('en-US', { month: 'long' });
  const year = dt.getFullYear();
  return `${weekday}, ${day} ${month} ${year}`;
}

function splitDurationSeconds(totalSeconds: number): { hm: string; sec: string } {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  return {
    hm: `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}`,
    sec: `:${String(secs).padStart(2, '0')}`,
  };
}

function formatBreakMinutes(minutes: number): string {
  const safe = Math.max(0, Math.round(minutes));
  const hrs = Math.floor(safe / 60);
  const mins = safe % 60;
  return `${String(hrs).padStart(2, '0')}h ${String(mins).padStart(2, '0')}m`;
}

function formatClockTime(iso: string): string {
  return new Date(iso).toLocaleTimeString('en-IN', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  });
}

function EmptyActivityIllustration() {
  return (
    <svg
      width="112"
      height="96"
      viewBox="0 0 112 96"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      className="mx-auto"
    >
      <circle cx="56" cy="48" r="38" fill="#EBF4FC" />
      <rect
        x="32"
        y="16"
        width="48"
        height="64"
        rx="10"
        fill="#FFFFFF"
        stroke="#CBD5E1"
        strokeWidth="2"
      />
      <rect x="44" y="11" width="24" height="10" rx="5" fill="#1577C7" />
      <circle cx="43" cy="36" r="3.5" fill="#DBEAFE" stroke="#1577C7" strokeWidth="1.5" />
      <rect x="51" y="34" width="20" height="4" rx="2" fill="#CBD5E1" />
      <circle cx="43" cy="50" r="3.5" fill="#DBEAFE" stroke="#1577C7" strokeWidth="1.5" />
      <rect x="51" y="48" width="16" height="4" rx="2" fill="#CBD5E1" />
      <circle cx="43" cy="64" r="3.5" fill="#DBEAFE" stroke="#1577C7" strokeWidth="1.5" />
      <rect x="51" y="62" width="18" height="4" rx="2" fill="#E2E8F0" />
      <circle cx="78" cy="66" r="11" fill="#1577C7" />
      <path
        d="M73.5 66L76.5 69L82.5 63"
        stroke="#FFFFFF"
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export default function StaffHomeTab({
  profile,
  now,
  selectedDate,
  onSelectDate,
  allLogs,
  shifts,
  announcements,
  rules = DEFAULT_ATTENDANCE_RULES,
  loading,
  busyAction,
  onPunchAction,
  onNavigateTab,
}: StaffHomeTabProps) {
  const [dateMenuOpen, setDateMenuOpen] = useState(false);
  const [previewSelfie, setPreviewSelfie] = useState<{ url: string; label: string } | null>(null);

  const todayStr = getTodayLocalDate();
  const isSelectedToday = selectedDate === todayStr;

  const selectedLog = useMemo(
    () => allLogs.find((l) => l.date === selectedDate) || null,
    [allLogs, selectedDate]
  );

  const selectedDayShifts = useMemo(
    () => sortShiftsChronologically(shifts.filter((s) => s.shift_date === selectedDate)),
    [shifts, selectedDate]
  );

  const evaluatedLog = useMemo(() => {
    if (!selectedLog) return null;
    return evaluateAttendanceLog(selectedLog, shifts, rules, todayStr);
  }, [selectedLog, shifts, rules, todayStr]);

  const hasPunchedIn = Boolean(selectedLog?.punch_in_time);
  const hasPunchedOut = Boolean(selectedLog?.punch_out_time);
  const isSplitShift = selectedDayShifts.length > 1;
  const isLiveSession = isSelectedToday && hasPunchedIn && !hasPunchedOut;

  // Compute break time deducted during punch span (or from evaluated log when punched out)
  const breakMinutes = useMemo(() => {
    if (evaluatedLog && selectedLog?.punch_out_time) {
      return evaluatedLog.breakMinutes;
    }
    const fixedShifts = selectedDayShifts.filter((s) => !isShiftOpen(s));
    if (selectedLog?.punch_in_time && isSelectedToday && fixedShifts.length >= 2) {
      return calculateSpannedBreakMinutes(
        new Date(selectedLog.punch_in_time).getTime(),
        now.getTime(),
        fixedShifts
      );
    }
    return 0;
  }, [evaluatedLog, selectedLog, selectedDayShifts, isSelectedToday, now]);

  // Compute live or historical net working duration in seconds (gross minus break)
  const workedSeconds = useMemo(() => {
    if (!selectedLog?.punch_in_time) return 0;
    const startMs = new Date(selectedLog.punch_in_time).getTime();
    if (selectedLog.punch_out_time) {
      const endMs = new Date(selectedLog.punch_out_time).getTime();
      return Math.max(0, (endMs - startMs) / 1000 - breakMinutes * 60);
    }
    if (isSelectedToday) {
      return Math.max(0, (now.getTime() - startMs) / 1000 - breakMinutes * 60);
    }
    return 0;
  }, [selectedLog, isSelectedToday, now, breakMinutes]);

  const workedDuration = useMemo(() => splitDurationSeconds(workedSeconds), [workedSeconds]);

  const workedMinutesFloat = workedSeconds / 60;
  const fullDayMinutesTarget = Math.max(1, Math.round(rules.full_day_hours * 60));
  const halfDayMinutesTarget = Math.max(1, Math.round(rules.half_day_hours * 60));
  const targetProgressPercent = Math.min(
    100,
    Math.round((workedMinutesFloat / fullDayMinutesTarget) * 100)
  );
  const halfDayMarkerPercent = Math.min(
    96,
    Math.max(4, Math.round((halfDayMinutesTarget / fullDayMinutesTarget) * 100))
  );

  const shiftTimingLabel = useMemo(() => {
    if (selectedDayShifts.length === 0) return 'Open Shift';
    if (selectedDayShifts.every((s) => isShiftOpen(s))) return 'Open Shift (Flexible)';
    const fixed = selectedDayShifts.filter((s) => !isShiftOpen(s));
    if (fixed.length === 1) {
      const s = fixed[0];
      return `${formatTime12h(s.start_time)} – ${formatTime12h(s.end_time)}`;
    }
    const first = fixed[0];
    const last = fixed[fixed.length - 1];
    return `${formatTime12h(first.start_time)} – ${formatTime12h(last.end_time)} (${fixed.length} Shifts)`;
  }, [selectedDayShifts]);

  const latestNotice = announcements[0] || null;
  const formattedPill = formatPillDate(selectedDate);

  return (
    <div className="space-y-4 pb-6">
      {/* Light Ice-Blue Top Header Strip */}
      <header className="bg-[#EBF4FC] px-5 pt-4 pb-7 rounded-b-3xl space-y-2.5">
        <div className="flex items-center justify-between gap-3">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src="/assets/aistudio/1000392896-removebg-preview_e41dcb37.png"
            alt="Tulsi Greens"
            className="h-7 w-auto object-contain"
          />

          <button
            type="button"
            onClick={() => onNavigateTab('announcements')}
            aria-label="Open notifications and announcements"
            className="relative w-11 h-11 rounded-full bg-white border border-[#1577C7]/25 text-slate-700 hover:bg-[#1577C7]/5 active:scale-95 flex items-center justify-center shrink-0 transition-all shadow-2xs"
          >
            <Bell className="w-5 h-5 text-[#1577C7]" />
            {announcements.length > 0 && (
              <span className="absolute -top-0.5 -right-0.5 min-w-[18px] h-[18px] px-1 rounded-full bg-[#1577C7] text-white text-[10px] font-bold flex items-center justify-center tabular-nums">
                {announcements.length > 9 ? '9+' : announcements.length}
              </span>
            )}
          </button>
        </div>

        <div className="min-w-0">
          <p className="text-xs font-medium text-slate-500">Welcome back</p>
          <h1 className="text-lg font-bold text-slate-900 uppercase tracking-wide truncate mt-0.5">
            {profile.full_name}
          </h1>
        </div>
      </header>

      <div className="px-4 space-y-4 -mt-6">
        {/* Centered Date Selector Pill */}
        <div className="relative flex flex-col items-center">
          <button
            type="button"
            onClick={() => setDateMenuOpen((prev) => !prev)}
            aria-expanded={dateMenuOpen}
            aria-label="Select attendance date"
            className="bg-white rounded-full shadow-sm border border-slate-200/80 px-4 py-2.5 min-h-[44px] inline-flex items-center gap-2.5 text-slate-800 hover:border-[#1577C7]/40 transition-colors"
          >
            <CalendarDays className="w-4 h-4 text-[#1577C7] shrink-0" />
            <span className="text-xs font-semibold tabular-nums whitespace-nowrap">
              {formattedPill}
            </span>
            <ChevronDown
              className={`w-4 h-4 text-slate-400 transition-transform ${
                dateMenuOpen ? 'rotate-180' : ''
              }`}
            />
          </button>

          {dateMenuOpen && (
            <div className="mt-2 w-full max-w-xs bg-white rounded-2xl border border-slate-200 shadow-lg p-3.5 space-y-3 z-30">
              <div className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => onSelectDate(addDaysToDateString(selectedDate, -1))}
                  aria-label="Previous day"
                  className="w-9 h-9 rounded-full bg-[#EBF4FC] text-[#1577C7] hover:bg-[#dcebfa] flex items-center justify-center transition-colors"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <span className="text-xs font-semibold text-slate-700">Jump to Date</span>
                <button
                  type="button"
                  onClick={() => onSelectDate(addDaysToDateString(selectedDate, 1))}
                  aria-label="Next day"
                  className="w-9 h-9 rounded-full bg-[#EBF4FC] text-[#1577C7] hover:bg-[#dcebfa] flex items-center justify-center transition-colors"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>

              <input
                type="date"
                value={selectedDate}
                onChange={(e) => {
                  if (e.target.value) {
                    onSelectDate(e.target.value);
                    setDateMenuOpen(false);
                  }
                }}
                aria-label="Pick a specific date"
                className="w-full min-h-[42px] px-3 py-2 text-xs font-mono tabular-nums border border-slate-200 rounded-xl bg-slate-50 text-slate-800 focus:outline-none focus:ring-2 focus:ring-[#1577C7]/25 focus:border-[#1577C7]"
              />

              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    onSelectDate(todayStr);
                    setDateMenuOpen(false);
                  }}
                  className={`min-h-[38px] rounded-xl text-xs font-semibold transition-colors ${
                    isSelectedToday
                      ? 'bg-[#1577C7] text-white'
                      : 'bg-slate-100 text-slate-700 hover:bg-slate-200/70'
                  }`}
                >
                  Today
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onSelectDate(addDaysToDateString(todayStr, -1));
                    setDateMenuOpen(false);
                  }}
                  className={`min-h-[38px] rounded-xl text-xs font-semibold transition-colors ${
                    selectedDate === addDaysToDateString(todayStr, -1)
                      ? 'bg-[#1577C7] text-white'
                      : 'bg-slate-100 text-slate-700 hover:bg-slate-200/70'
                  }`}
                >
                  Yesterday
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Hero Working Hours Card */}
        <section className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-[#1989D8] to-[#0E68B3] p-5 text-white shadow-md shadow-[#0E68B3]/20 space-y-5">
          {/* Concentric Circle Overlay (Top-Right) */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -top-12 -right-12 w-44 h-44 rounded-full border-[18px] border-white/10"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -top-4 -right-4 w-24 h-24 rounded-full border-[10px] border-white/10"
          />

          {/* Top Label */}
          <div className="relative flex items-center justify-between gap-2">
            <div className="inline-flex items-center gap-1.5 text-[11px] font-semibold tracking-wider uppercase text-white/90">
              <Timer className="w-3.5 h-3.5" />
              <span>WORKING HOURS</span>
            </div>
            {isLiveSession && (
              <span className="text-[11px] font-semibold text-white/90 tabular-nums">
                Active Shift
              </span>
            )}
          </div>

          {/* Large Live/Daily Timer Row */}
          <div className="relative flex items-end justify-between gap-3">
            <div className="flex items-baseline">
              <span className="text-[40px] leading-none font-bold tabular-nums tracking-tight text-white">
                {loading ? '--:--' : workedDuration.hm}
              </span>
              <span className="text-lg font-semibold tabular-nums text-white/75 ml-0.5">
                {loading ? ':--' : workedDuration.sec}
              </span>
            </div>

            <div className="flex items-center gap-1.5 pb-1 text-right">
              <TrendingUp className="w-4 h-4 text-sky-200 shrink-0" />
              <span className="text-xs font-medium text-white/90 leading-tight">
                {isSelectedToday ? 'Hours worked today' : 'Hours worked'}
              </span>
            </div>
          </div>

          {/* Configured Duty Hours Progress Bar */}
          <div className="relative space-y-1.5">
            <div className="flex items-center justify-between text-[11px] text-white/90">
              <span className="font-medium tabular-nums">
                Target: {formatHoursCompact(rules.half_day_hours)} Half ·{' '}
                {formatHoursCompact(rules.full_day_hours)} Full
              </span>
              <span className="font-semibold text-white tabular-nums">
                {hasPunchedIn
                  ? workedMinutesFloat >= fullDayMinutesTarget
                    ? 'Full Day Met'
                    : workedMinutesFloat >= halfDayMinutesTarget
                      ? 'Half Day Met'
                      : `${targetProgressPercent}%`
                  : '0%'}
              </span>
            </div>
            <div className="relative h-2 rounded-full bg-white/20 overflow-hidden">
              <div
                className={`h-full rounded-full transition-all duration-500 ${
                  workedMinutesFloat >= fullDayMinutesTarget
                    ? 'bg-emerald-300'
                    : workedMinutesFloat >= halfDayMinutesTarget
                      ? 'bg-amber-300'
                      : 'bg-white'
                }`}
                style={{ width: `${hasPunchedIn ? targetProgressPercent : 0}%` }}
              />
              <span
                aria-hidden="true"
                title={`Half Day (${formatHoursCompact(rules.half_day_hours)})`}
                className="absolute top-0 bottom-0 w-0.5 bg-white/70"
                style={{ left: `${halfDayMarkerPercent}%` }}
              />
            </div>
          </div>

          {/* Frosted Metric Rows */}
          <div className="relative space-y-2.5 pt-3 border-t border-white/15">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-9 h-9 rounded-lg bg-white/15 flex items-center justify-center shrink-0">
                  <Coffee className="w-4 h-4 text-white" />
                </div>
                <span className="text-xs font-medium text-white/90 truncate">
                  Total Break Time
                </span>
              </div>
              <span className="text-xs font-bold tabular-nums text-white shrink-0">
                {formatBreakMinutes(breakMinutes)}
              </span>
            </div>

            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-9 h-9 rounded-lg bg-white/15 flex items-center justify-center shrink-0">
                  <Clock className="w-4 h-4 text-white" />
                </div>
                <span className="text-xs font-medium text-white/90 truncate">Shift Timing</span>
              </div>
              <span className="text-xs font-bold text-white text-right truncate max-w-[55%]">
                {shiftTimingLabel}
              </span>
            </div>
          </div>
        </section>

        {/* Quick Punch Action Card */}
        <section className="bg-white rounded-2xl border border-slate-200/70 shadow-[0_2px_10px_rgba(15,23,42,0.04)] p-4 space-y-3">
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="text-sm font-bold text-slate-900">
                {!isSelectedToday
                  ? 'Daily Attendance'
                  : !hasPunchedIn
                    ? 'Ready to Start Shift'
                    : !hasPunchedOut
                      ? 'Currently Clocked In'
                      : isSplitShift
                        ? 'Split Shift Logged'
                        : 'Shift Completed'}
              </p>
              <p className="text-xs text-slate-500 flex items-center gap-1 mt-0.5 truncate">
                <MapPin className="w-3.5 h-3.5 text-[#1577C7] shrink-0" />
                <span className="truncate">
                  {profile.branches
                    ? `${profile.branches.name} · ${
                        profile.attendance_mode === 'both'
                          ? 'Selfie & GPS'
                          : profile.attendance_mode.replace('_', ' ')
                      }`
                    : 'Branch not assigned'}
                </span>
              </p>
            </div>

            {!isSelectedToday ? (
              <button
                type="button"
                onClick={() => onSelectDate(todayStr)}
                className="min-h-[44px] px-4 py-2 rounded-xl bg-[#EBF4FC] hover:bg-[#dcebfa] text-[#1577C7] text-xs font-bold transition-colors whitespace-nowrap shrink-0"
              >
                Go to Today
              </button>
            ) : !loading && !hasPunchedIn ? (
              <button
                type="button"
                disabled={busyAction}
                onClick={() => onPunchAction('Punch In')}
                className="min-h-[44px] px-5 py-2.5 rounded-xl bg-[#1577C7] hover:bg-[#0E68B3] active:scale-[0.98] disabled:bg-slate-400 text-white text-xs font-bold inline-flex items-center gap-1.5 shadow-sm transition-all whitespace-nowrap shrink-0"
              >
                {busyAction ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Checking...</span>
                  </>
                ) : (
                  <>
                    <LogIn className="w-4 h-4" />
                    <span>Punch In</span>
                  </>
                )}
              </button>
            ) : !loading && hasPunchedIn && (!hasPunchedOut || isSplitShift) ? (
              <button
                type="button"
                disabled={busyAction}
                onClick={() => onPunchAction('Punch Out')}
                className="min-h-[44px] px-4 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-700 active:scale-[0.98] disabled:bg-slate-400 text-white text-xs font-bold inline-flex items-center gap-1.5 shadow-sm transition-all whitespace-nowrap shrink-0"
              >
                {busyAction ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Checking...</span>
                  </>
                ) : (
                  <>
                    <LogOutIcon className="w-4 h-4" />
                    <span>{hasPunchedOut ? 'Update Out' : 'Punch Out'}</span>
                  </>
                )}
              </button>
            ) : (
              <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 shrink-0">
                <CheckCircle2 className="w-4 h-4" />
                <span>Done</span>
              </span>
            )}
          </div>
        </section>

        {/* Activity / Punch Timeline Section */}
        <section className="bg-white rounded-2xl border border-slate-200/70 shadow-[0_2px_10px_rgba(15,23,42,0.04)] p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-bold text-slate-900">
              {isSelectedToday ? "Today's Activity" : 'Daily Activity'}
            </h2>
            <button
              type="button"
              onClick={() => onNavigateTab('calendar')}
              className="text-xs font-semibold text-[#1577C7] hover:underline whitespace-nowrap"
            >
              View Calendar
            </button>
          </div>

          {selectedLog && selectedLog.punch_in_time ? (
            <div className="space-y-3">
              {/* Evaluated Status & Late/Early Marker Badges */}
              {evaluatedLog && (
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span
                      className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-bold ${
                        evaluatedLog.isInvalid || evaluatedLog.attendanceStatus === 'absent'
                          ? 'bg-rose-100 text-rose-700'
                          : evaluatedLog.attendanceStatus === 'half_day'
                            ? 'bg-amber-100 text-amber-800'
                            : evaluatedLog.isActiveShift
                              ? 'bg-sky-100 text-[#0E68B3]'
                              : 'bg-emerald-100 text-emerald-800'
                      }`}
                    >
                      {evaluatedLog.displayLabel}
                    </span>

                    {evaluatedLog.isLate && (
                      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-orange-100 text-orange-800 text-[11px] font-semibold">
                        <Clock className="w-3 h-3" />
                        <span>
                          Late
                          {evaluatedLog.lateMinutes > 0
                            ? ` by ${evaluatedLog.lateMinutes}m`
                            : ''}
                        </span>
                      </span>
                    )}

                    {evaluatedLog.isEarly && (
                      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-amber-100 text-amber-800 text-[11px] font-semibold">
                        <Clock className="w-3 h-3" />
                        <span>
                          Early
                          {evaluatedLog.earlyMinutes > 0
                            ? ` by ${evaluatedLog.earlyMinutes}m`
                            : ''}
                        </span>
                      </span>
                    )}
                  </div>

                  {evaluatedLog.statusReason && (
                    <div className="flex items-center gap-2 px-3 py-2 rounded-xl bg-rose-50 border border-rose-200/80 text-[11px] font-medium text-rose-700">
                      <AlertTriangle className="w-3.5 h-3.5 shrink-0 text-rose-600" />
                      <span>{evaluatedLog.statusReason}</span>
                    </div>
                  )}
                </div>
              )}

              {/* Punch Timeline */}
              <div className="divide-y divide-slate-100">
                <div className="py-2.5 first:pt-0 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-9 h-9 rounded-xl bg-[#DCFCE7] text-[#15803D] flex items-center justify-center shrink-0">
                      <LogIn className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-slate-900">Punch In</p>
                      <p className="text-[11px] text-slate-500 truncate">
                        {selectedLog.branches?.name || profile.branches?.name || 'Assigned Branch'}
                        {' · '}
                        {evaluatedLog?.isLate
                          ? `Late${evaluatedLog.lateMinutes > 0 ? ` (${evaluatedLog.lateMinutes}m)` : ''}`
                          : 'On Time'}
                      </p>
                    </div>
                  </div>
                  <span className="text-xs font-bold font-mono tabular-nums text-slate-900 shrink-0">
                    {formatClockTime(selectedLog.punch_in_time)}
                  </span>
                </div>

                {selectedLog.punch_out_time && (
                  <div className="py-2.5 last:pb-0 flex items-center justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-9 h-9 rounded-xl bg-[#FEE2E2] text-[#DC2626] flex items-center justify-center shrink-0">
                        <LogOutIcon className="w-4 h-4" />
                      </div>
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-slate-900">Punch Out</p>
                        <p className="text-[11px] text-slate-500 capitalize">
                          {evaluatedLog && evaluatedLog.workedMinutes > 0
                            ? `Net ${formatMinutesAsDuration(evaluatedLog.workedMinutes)} · `
                            : ''}
                          Approval: {selectedLog.approval_status}
                        </p>
                      </div>
                    </div>
                    <span className="text-xs font-bold font-mono tabular-nums text-slate-900 shrink-0">
                      {formatClockTime(selectedLog.punch_out_time)}
                    </span>
                  </div>
                )}
              </div>

              {/* Verification Proof Buttons */}
              {(selectedLog.punch_in_selfie_url ||
                selectedLog.punch_out_selfie_url ||
                (selectedLog.punch_in_lat !== null && selectedLog.punch_in_lng !== null)) && (
                <div className="flex flex-wrap items-center gap-2 pt-2.5 border-t border-slate-100">
                  {selectedLog.punch_in_selfie_url && (
                    <button
                      type="button"
                      onClick={() =>
                        setPreviewSelfie({
                          url: selectedLog.punch_in_selfie_url!,
                          label: `Punch-In Selfie · ${formattedPill}`,
                        })
                      }
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#F4F7FA] hover:bg-[#EBF4FC] text-xs font-semibold text-slate-700 hover:text-[#1577C7] transition-colors"
                    >
                      <Camera className="w-3.5 h-3.5" />
                      <span>In Selfie</span>
                    </button>
                  )}
                  {selectedLog.punch_out_selfie_url && (
                    <button
                      type="button"
                      onClick={() =>
                        setPreviewSelfie({
                          url: selectedLog.punch_out_selfie_url!,
                          label: `Punch-Out Selfie · ${formattedPill}`,
                        })
                      }
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#F4F7FA] hover:bg-[#EBF4FC] text-xs font-semibold text-slate-700 hover:text-[#1577C7] transition-colors"
                    >
                      <Camera className="w-3.5 h-3.5" />
                      <span>Out Selfie</span>
                    </button>
                  )}
                  {selectedLog.punch_in_lat !== null && selectedLog.punch_in_lng !== null && (
                    <a
                      href={getGoogleMapsUrl(selectedLog.punch_in_lat, selectedLog.punch_in_lng)}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#F4F7FA] hover:bg-[#EBF4FC] text-xs font-semibold text-slate-700 hover:text-[#1577C7] transition-colors ml-auto"
                    >
                      <MapPin className="w-3.5 h-3.5" />
                      <span>GPS Location</span>
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  )}
                </div>
              )}
            </div>
          ) : (
            <div className="py-5 text-center space-y-3">
              <EmptyActivityIllustration />
              <div className="space-y-1">
                <p className="text-sm font-semibold text-slate-800">
                  No activity in this range — try another day.
                </p>
                <p className="text-xs text-slate-500">
                  {isSelectedToday
                    ? 'Tap Punch In above when you start your shift.'
                    : 'Use the date selector above or open Calendar to browse attendance logs.'}
                </p>
              </div>
            </div>
          )}
        </section>

        {/* Internal Tulsi Greens Notice Strip (only when real company announcements exist) */}
        {latestNotice && (
          <button
            type="button"
            onClick={() => onNavigateTab('announcements')}
            className="w-full text-left bg-white rounded-2xl border border-slate-200/70 shadow-[0_2px_10px_rgba(15,23,42,0.04)] p-4 flex items-center gap-3 hover:border-[#1577C7]/40 transition-colors"
          >
            <div className="w-10 h-10 rounded-xl bg-[#EBF4FC] text-[#1577C7] flex items-center justify-center shrink-0">
              <Megaphone className="w-5 h-5" />
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-[11px] font-semibold text-[#1577C7]">
                Tulsi Greens {latestNotice.category === 'holiday' ? 'Holiday' : 'Update'}
              </p>
              <p className="text-xs font-bold text-slate-900 truncate mt-0.5">
                {latestNotice.title}
              </p>
              {latestNotice.message && (
                <p className="text-[11px] text-slate-500 truncate mt-0.5">
                  {latestNotice.message}
                </p>
              )}
            </div>
            <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
          </button>
        )}
      </div>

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
