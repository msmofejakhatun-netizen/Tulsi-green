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
import {
  addDaysToDateString,
  formatShortDate,
  formatTime12h,
  parseLocalDate,
  toLocalDateString,
} from '@/lib/staff-helpers';
import {
  DEFAULT_ATTENDANCE_RULES,
  calculateSpannedBreakMinutes,
  evaluateAttendanceLog,
  evaluateDailyAttendanceLogs,
  formatHoursCompact,
  formatMinutesAsDuration,
  getLogShiftSlot,
  isAutoApprovedAttendanceLog,
  isShiftOpen,
  matchLogToShift,
  sortAttendanceLogsBySlot,
  sortStaffShiftsOrdered,
  type AttendanceRules,
} from '@/lib/attendance-rules';
import type {
  Announcement,
  AttendanceLog,
  StaffShift,
  UserProfile,
} from '@/types/database';

export type StaffNavTab = 'calendar' | 'leaves' | 'home' | 'announcements' | 'more';

export interface StaffPunchActionOptions {
  shiftSlot?: number;
  shift?: StaffShift | null;
  targetLogId?: string | null;
}

interface StaffHomeTabProps {
  profile: UserProfile;
  now: Date;
  selectedDate: string;
  onSelectDate: (dateStr: string) => void;
  allLogs: AttendanceLog[];
  activeOpenLog?: AttendanceLog | null;
  shifts: StaffShift[];
  announcements: Announcement[];
  rules?: AttendanceRules;
  loading: boolean;
  busyAction: boolean;
  onPunchAction: (action: 'Punch In' | 'Punch Out', options?: StaffPunchActionOptions) => void;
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
      <circle cx="56" cy="48" r="38" fill="#0D261B" />
      <rect
        x="32"
        y="16"
        width="48"
        height="64"
        rx="10"
        fill="#171717"
        stroke="#2E3B33"
        strokeWidth="2"
      />
      <rect x="44" y="11" width="24" height="10" rx="5" fill="#4D7C3E" />
      <circle cx="43" cy="36" r="3.5" fill="#0D261B" stroke="#86EFAC" strokeWidth="1.5" />
      <rect x="51" y="34" width="20" height="4" rx="2" fill="#2E3B33" />
      <circle cx="43" cy="50" r="3.5" fill="#0D261B" stroke="#86EFAC" strokeWidth="1.5" />
      <rect x="51" y="48" width="16" height="4" rx="2" fill="#2E3B33" />
      <circle cx="43" cy="64" r="3.5" fill="#0D261B" stroke="#86EFAC" strokeWidth="1.5" />
      <rect x="51" y="62" width="18" height="4" rx="2" fill="#26312A" />
      <circle cx="78" cy="66" r="11" fill="#A31C1B" />
      <path
        d="M73.5 66L76.5 69L82.5 63"
        stroke="#F5F5F0"
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

interface ShiftSlotView {
  slotNumber: number;
  shift: StaffShift;
  log: AttendanceLog | null;
  status: 'completed' | 'active' | 'upcoming';
  workedMinutes: number;
}

export default function StaffHomeTab({
  profile,
  now,
  selectedDate,
  onSelectDate,
  allLogs,
  activeOpenLog = null,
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

  const todayStr = toLocalDateString(now);
  const isSelectedToday = selectedDate === todayStr;

  const isOvernightOpenSession = Boolean(activeOpenLog && activeOpenLog.date < todayStr);

  const selectedDateLogsRaw = useMemo(
    () => sortAttendanceLogsBySlot(allLogs.filter((l) => l.date === selectedDate)),
    [allLogs, selectedDate]
  );

  // If viewing Today after midnight while an unclosed shift from yesterday is still open,
  // keep yesterday's shift session bound to the Home screen until Punch Out completes.
  const isShowingOvernightOnToday = Boolean(
    isSelectedToday && isOvernightOpenSession && selectedDateLogsRaw.length === 0 && activeOpenLog
  );

  const effectiveShiftDate = isShowingOvernightOnToday
    ? activeOpenLog!.date
    : selectedDate;

  const displayedLogs = useMemo(() => {
    if (isShowingOvernightOnToday && activeOpenLog) {
      return sortAttendanceLogsBySlot(allLogs.filter((l) => l.date === activeOpenLog.date));
    }
    return selectedDateLogsRaw;
  }, [isShowingOvernightOnToday, activeOpenLog, allLogs, selectedDateLogsRaw]);

  const selectedDayShifts = useMemo(
    () => sortStaffShiftsOrdered(shifts.filter((s) => s.shift_date === effectiveShiftDate)),
    [shifts, effectiveShiftDate]
  );

  const evaluatedDay = useMemo(() => {
    if (displayedLogs.length === 0) return null;
    return evaluateDailyAttendanceLogs(displayedLogs, shifts, rules, todayStr, now);
  }, [displayedLogs, shifts, rules, todayStr, now]);

  const dailyApprovalBadge = useMemo<
    'auto_approved' | 'approved' | 'pending' | 'rejected' | null
  >(() => {
    if (!evaluatedDay || displayedLogs.length === 0 || evaluatedDay.isActiveShift) {
      return null;
    }
    const nonEmpty = displayedLogs.filter((l) => Boolean(l.punch_in_time) || l.approval_status === 'rejected');
    if (nonEmpty.length === 0) return null;
    if (nonEmpty.some((l) => l.approval_status === 'rejected')) return 'rejected';
    if (nonEmpty.some((l) => l.approval_status === 'pending')) return 'pending';
    const allApproved = nonEmpty.every((l) => l.approval_status === 'approved');
    if (!allApproved) return null;
    const autoApproved = nonEmpty.some((l) =>
      isAutoApprovedAttendanceLog(l, evaluatedDay.workedMinutes, rules)
    );
    return autoApproved ? 'auto_approved' : 'approved';
  }, [evaluatedDay, displayedLogs, rules]);

  const isMultiShiftDay = selectedDayShifts.length >= 2 || displayedLogs.length >= 2;
  const activeOpenInDisplayed = useMemo(() => {
    if (!activeOpenLog) return null;
    return displayedLogs.find((l) => l.id === activeOpenLog.id) || null;
  }, [activeOpenLog, displayedLogs]);

  // Pair each assigned shift with its corresponding attendance log (by shift_id or slot)
  const shiftSlotViews = useMemo<ShiftSlotView[]>(() => {
    const usedLogIds = new Set<string>();
    return selectedDayShifts.map((shift, idx) => {
      const slotNumber = shift.shift_order && shift.shift_order >= 1 ? shift.shift_order : idx + 1;

      let matchedLog =
        displayedLogs.find((l) => l.shift_id && l.shift_id === shift.id && !usedLogIds.has(l.id)) ||
        null;
      if (!matchedLog) {
        matchedLog =
          displayedLogs.find((l) => getLogShiftSlot(l) === slotNumber && !usedLogIds.has(l.id)) ||
          null;
      }
      if (!matchedLog && selectedDayShifts.length === 1 && displayedLogs.length === 1) {
        matchedLog = displayedLogs[0];
      }

      if (matchedLog) {
        usedLogIds.add(matchedLog.id);
      }

      let status: 'completed' | 'active' | 'upcoming' = 'upcoming';
      let workedMinutes = 0;

      if (matchedLog?.punch_in_time && matchedLog?.punch_out_time) {
        status = 'completed';
        const inMs = new Date(matchedLog.punch_in_time).getTime();
        const outMs = new Date(matchedLog.punch_out_time).getTime();
        const gross = Number.isFinite(inMs) && Number.isFinite(outMs) && outMs > inMs
          ? Math.round((outMs - inMs) / 60000)
          : 0;
        workedMinutes =
          matchedLog.worked_minutes != null && Number(matchedLog.worked_minutes) > 0
            ? Number(matchedLog.worked_minutes)
            : Math.max(0, gross - Number(matchedLog.break_minutes || 0));
      } else if (matchedLog?.punch_in_time && !matchedLog?.punch_out_time) {
        status = 'active';
        const inMs = new Date(matchedLog.punch_in_time).getTime();
        if (Number.isFinite(inMs)) {
          workedMinutes = Math.max(0, Math.round((now.getTime() - inMs) / 60000));
        }
      }

      return {
        slotNumber,
        shift,
        log: matchedLog,
        status,
        workedMinutes,
      };
    });
  }, [selectedDayShifts, displayedLogs, now]);

  const hasAnyPunchIn = displayedLogs.some((l) => Boolean(l.punch_in_time));
  const isLiveSession = Boolean(
    activeOpenInDisplayed && (isSelectedToday || isShowingOvernightOnToday)
  );
  const overnightDateLabel = activeOpenLog ? formatShortDate(activeOpenLog.date) : '';

  // Next upcoming shift slot for sequential Punch-In on Today
  const nextUpcomingSlot = useMemo<ShiftSlotView | null>(() => {
    if (!isSelectedToday || isOvernightOpenSession) return null;
    return shiftSlotViews.find((sv) => sv.status === 'upcoming') || null;
  }, [isSelectedToday, isOvernightOpenSession, shiftSlotViews]);

  const activeSlotView = useMemo<ShiftSlotView | null>(() => {
    if (!activeOpenInDisplayed) return null;
    return shiftSlotViews.find((sv) => sv.log?.id === activeOpenInDisplayed.id) || null;
  }, [activeOpenInDisplayed, shiftSlotViews]);

  const allAssignedShiftsCompleted = useMemo(() => {
    if (selectedDayShifts.length >= 2) {
      return shiftSlotViews.length > 0 && shiftSlotViews.every((sv) => sv.status === 'completed');
    }
    if (displayedLogs.length > 0) {
      return (
        !activeOpenInDisplayed &&
        displayedLogs.every((l) => Boolean(l.punch_in_time) && Boolean(l.punch_out_time))
      );
    }
    return false;
  }, [selectedDayShifts.length, shiftSlotViews, displayedLogs, activeOpenInDisplayed]);

  // Compute total break time across displayed logs
  const breakMinutes = useMemo(() => {
    if (displayedLogs.length === 0) return 0;
    // Separate split-shift logs already exclude inter-shift gaps outside punch windows
    if (displayedLogs.length >= 2) {
      return displayedLogs.reduce((sum, l) => sum + Math.max(0, Number(l.break_minutes || 0)), 0);
    }
    const singleLog = displayedLogs[0];
    if (singleLog.punch_out_time && evaluatedDay) {
      return evaluatedDay.breakMinutes;
    }
    const fixedShifts = selectedDayShifts.filter((s) => !isShiftOpen(s));
    if (
      singleLog.punch_in_time &&
      !singleLog.shift_id &&
      isLiveSession &&
      fixedShifts.length >= 2
    ) {
      return calculateSpannedBreakMinutes(
        new Date(singleLog.punch_in_time).getTime(),
        now.getTime(),
        fixedShifts
      );
    }
    return Math.max(0, Number(singleLog.break_minutes || 0));
  }, [displayedLogs, evaluatedDay, selectedDayShifts, isLiveSession, now]);

  // Compute combined total worked seconds across ALL shift logs for the displayed date
  const workedSeconds = useMemo(() => {
    if (displayedLogs.length === 0) return 0;
    let totalSec = 0;

    for (const log of displayedLogs) {
      if (!log.punch_in_time || log.approval_status === 'rejected') continue;
      const startMs = new Date(log.punch_in_time).getTime();
      if (!Number.isFinite(startMs)) continue;

      if (log.punch_out_time) {
        const endMs = new Date(log.punch_out_time).getTime();
        if (Number.isFinite(endMs) && endMs > startMs) {
          const logBreakSec = Math.max(0, Number(log.break_minutes || 0)) * 60;
          totalSec += Math.max(0, (endMs - startMs) / 1000 - logBreakSec);
        }
      } else if (activeOpenLog && log.id === activeOpenLog.id) {
        const liveBreakSec = displayedLogs.length === 1 ? breakMinutes * 60 : 0;
        totalSec += Math.max(0, (now.getTime() - startMs) / 1000 - liveBreakSec);
      }
    }

    return Math.max(0, totalSec);
  }, [displayedLogs, activeOpenLog, now, breakMinutes]);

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

  // Resolve sequential primary Punch button configuration
  const primaryPunchConfig = useMemo(() => {
    if (loading) return null;

    if (isOvernightOpenSession && activeOpenLog && (isSelectedToday || activeOpenInDisplayed)) {
      const slot = getLogShiftSlot(activeOpenLog);
      const overnightShifts = sortStaffShiftsOrdered(
        shifts.filter((s) => s.shift_date === activeOpenLog.date)
      );
      const matched = matchLogToShift(activeOpenLog, overnightShifts);
      const isOvernightSplit = overnightShifts.length >= 2 || slot > 1;
      return {
        type: 'punch_out' as const,
        label: isOvernightSplit ? `Punch Out — Shift ${slot}` : 'Punch Out',
        title: isOvernightSplit
          ? `Overnight Shift ${slot} Active`
          : 'Overnight Shift Active',
        options: {
          shiftSlot: slot,
          shift: matched,
          targetLogId: activeOpenLog.id,
        },
      };
    }

    if (!isSelectedToday) {
      return {
        type: 'go_today' as const,
        label: 'Go to Today',
        title: 'Daily Attendance',
      };
    }

    // Active open shift today -> Punch Out
    if (activeOpenInDisplayed) {
      const slot = getLogShiftSlot(activeOpenInDisplayed);
      const matched =
        activeSlotView?.shift || matchLogToShift(activeOpenInDisplayed, selectedDayShifts);
      return {
        type: 'punch_out' as const,
        label: isMultiShiftDay ? `Punch Out — Shift ${slot}` : 'Punch Out',
        title: isMultiShiftDay
          ? `Shift ${slot} Active${matched ? ` · ${matched.shift_name}` : ''}`
          : 'Currently Clocked In',
        options: {
          shiftSlot: slot,
          shift: matched,
          targetLogId: activeOpenInDisplayed.id,
        },
      };
    }

    // Multi-shift day with an upcoming shift (Shift 1 or Shift 2 unlocked after Shift 1 completes)
    if (selectedDayShifts.length >= 2 && nextUpcomingSlot) {
      return {
        type: 'punch_in' as const,
        label: `Punch In — Shift ${nextUpcomingSlot.slotNumber} (${nextUpcomingSlot.shift.shift_name})`,
        title:
          nextUpcomingSlot.slotNumber > 1
            ? `Shift ${nextUpcomingSlot.slotNumber} Ready to Start`
            : `Ready for Shift 1`,
        options: {
          shiftSlot: nextUpcomingSlot.slotNumber,
          shift: nextUpcomingSlot.shift,
        },
      };
    }

    // Single shift / open shift not yet punched in today
    if (!hasAnyPunchIn) {
      const singleShift = selectedDayShifts[0] || null;
      return {
        type: 'punch_in' as const,
        label: 'Punch In',
        title: 'Ready to Start Shift',
        options: {
          shiftSlot: 1,
          shift: singleShift,
        },
      };
    }

    // All assigned shifts completed today
    return {
      type: 'completed' as const,
      label: selectedDayShifts.length >= 2 ? 'All Shifts Completed Today' : 'Shift Completed',
      title: selectedDayShifts.length >= 2 ? 'All Shifts Completed Today' : 'Shift Completed',
    };
  }, [
    loading,
    isOvernightOpenSession,
    activeOpenLog,
    isSelectedToday,
    activeOpenInDisplayed,
    shifts,
    activeSlotView,
    selectedDayShifts,
    isMultiShiftDay,
    nextUpcomingSlot,
    hasAnyPunchIn,
  ]);

  const latestNotice = announcements[0] || null;
  const formattedPill = formatPillDate(selectedDate);

  return (
    <div className="space-y-4 pb-6">
      {/* Deep Forest Top Header Strip */}
      <header className="bg-gradient-to-b from-[#0D261B] to-[#06110C] border-b border-white/[0.06] px-5 pt-4 pb-8 rounded-b-3xl space-y-3">
        <div className="flex items-center justify-between gap-3">
          <div className="inline-flex items-center justify-center rounded-xl bg-[#F5F5F0] px-2.5 py-1 shadow-sm ring-1 ring-white/15">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/assets/aistudio/1000392896-removebg-preview_e41dcb37.png"
              alt="Tulsi Greens"
              className="h-6 w-auto object-contain"
            />
          </div>

          <button
            type="button"
            onClick={() => onNavigateTab('announcements')}
            aria-label="Open notifications and announcements"
            className="relative w-11 h-11 rounded-full bg-[#171717] border border-white/[0.1] text-[#F5F5F0] hover:bg-white/[0.08] active:scale-95 flex items-center justify-center shrink-0 transition-all shadow-md"
          >
            <Bell className="w-5 h-5 text-[#F5F5F0]" />
            {announcements.length > 0 && (
              <span className="absolute -top-0.5 -right-0.5 min-w-[18px] h-[18px] px-1 rounded-full bg-[#A31C1B] text-[#F5F5F0] text-[10px] font-bold flex items-center justify-center tabular-nums shadow-sm">
                {announcements.length > 9 ? '9+' : announcements.length}
              </span>
            )}
          </button>
        </div>

        <div className="min-w-0">
          <p className="text-xs font-medium text-[#9CA3AF]">Welcome back</p>
          <h1 className="font-serif text-xl font-semibold text-[#F5F5F0] tracking-tight truncate mt-0.5">
            {profile.full_name}
          </h1>
        </div>
      </header>

      <div className="px-4 md:px-6 space-y-4 -mt-6">
        {/* Centered Date Selector Pill */}
        <div className="relative flex flex-col items-center">
          <button
            type="button"
            onClick={() => setDateMenuOpen((prev) => !prev)}
            aria-expanded={dateMenuOpen}
            aria-label="Select attendance date"
            className="bg-[#171717] rounded-full shadow-[0_8px_24px_rgba(0,0,0,0.45)] border border-[#F5F5F0]/14 px-4 py-2.5 min-h-[44px] inline-flex items-center gap-2.5 text-[#F5F5F0] hover:border-[#4D7C3E]/60 transition-colors"
          >
            <CalendarDays className="w-4 h-4 text-[#86EFAC] shrink-0" />
            <span className="text-xs font-semibold tabular-nums whitespace-nowrap">
              {formattedPill}
            </span>
            <ChevronDown
              className={`w-4 h-4 text-[#9CA3AF] transition-transform ${
                dateMenuOpen ? 'rotate-180' : ''
              }`}
            />
          </button>

          {dateMenuOpen && (
            <div className="mt-2 w-full max-w-xs bg-[#171717] rounded-2xl border border-white/[0.1] shadow-[0_16px_40px_rgba(0,0,0,0.65)] p-3.5 space-y-3 z-30">
              <div className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => onSelectDate(addDaysToDateString(selectedDate, -1))}
                  aria-label="Previous day"
                  className="w-9 h-9 rounded-full bg-[#0D261B] border border-[#4D7C3E]/35 text-[#86EFAC] hover:bg-[#143728] flex items-center justify-center transition-colors"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <span className="text-xs font-semibold text-[#F5F5F0]">Jump to Date</span>
                <button
                  type="button"
                  onClick={() => onSelectDate(addDaysToDateString(selectedDate, 1))}
                  aria-label="Next day"
                  className="w-9 h-9 rounded-full bg-[#0D261B] border border-[#4D7C3E]/35 text-[#86EFAC] hover:bg-[#143728] flex items-center justify-center transition-colors"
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
                className="w-full min-h-[42px] px-3 py-2 text-xs font-mono tabular-nums border border-[#F5F5F0]/14 rounded-xl bg-[#0D1410] text-[#F5F5F0] focus:outline-none focus:ring-2 focus:ring-[#4D7C3E]/35 focus:border-[#4D7C3E]"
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
                      ? 'bg-[#A31C1B] text-[#F5F5F0]'
                      : 'bg-white/[0.06] text-[#D1D5DB] hover:bg-white/[0.1]'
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
                      ? 'bg-[#A31C1B] text-[#F5F5F0]'
                      : 'bg-white/[0.06] text-[#D1D5DB] hover:bg-white/[0.1]'
                  }`}
                >
                  Yesterday
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Responsive 2-Column Grid on Tablet Landscape */}
        <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-start">
          <div className="md:col-span-6 lg:col-span-5 space-y-4">
            {/* Hero Working Hours Card — Deep Forest to Charcoal Gradient with Botanical & Crimson Glows */}
            <section className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-[#0D261B] via-[#06110C] to-[#171717] border border-[#4D7C3E]/30 p-5 text-[#F5F5F0] shadow-[0_16px_40px_rgba(0,0,0,0.55)] space-y-5">
              {/* Concentric Circle Overlay (Top-Right) & Subtle Ambient Glows */}
              <div
                aria-hidden="true"
                className="pointer-events-none absolute -top-12 -right-12 w-44 h-44 rounded-full border-[18px] border-[#4D7C3E]/12"
              />
              <div
                aria-hidden="true"
                className="pointer-events-none absolute -top-4 -right-4 w-24 h-24 rounded-full border-[10px] border-[#A31C1B]/18"
              />
              <div
                aria-hidden="true"
                className="pointer-events-none absolute -bottom-16 -left-16 w-44 h-44 rounded-full bg-[#4D7C3E]/12 blur-2xl"
              />

              {/* Top Label */}
              <div className="relative flex items-center justify-between gap-2">
                <div className="inline-flex items-center gap-1.5 text-[11px] font-semibold tracking-wider uppercase text-[#86EFAC]">
                  <Timer className="w-3.5 h-3.5" />
                  <span>WORKING HOURS</span>
                </div>
                {isLiveSession && (
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-[#A31C1B]/25 border border-[#A31C1B]/50 text-[11px] font-semibold text-[#FCA5A5] tabular-nums">
                    <span className="w-1.5 h-1.5 rounded-full bg-[#FCA5A5]" />
                    {isMultiShiftDay && activeOpenInDisplayed
                      ? `Shift ${getLogShiftSlot(activeOpenInDisplayed)} Active`
                      : 'Active Shift'}
                  </span>
                )}
              </div>

              {/* Large Live/Daily Combined Timer Row */}
              <div className="relative flex items-end justify-between gap-3">
                <div className="flex items-baseline">
                  <span className="font-mono text-[40px] leading-none font-bold tabular-nums tracking-tight text-[#F5F5F0]">
                    {loading ? '--:--' : workedDuration.hm}
                  </span>
                  <span className="font-mono text-lg font-semibold tabular-nums text-[#9CA3AF] ml-0.5">
                    {loading ? ':--' : workedDuration.sec}
                  </span>
                </div>

                <div className="flex items-center gap-1.5 pb-1 text-right">
                  <TrendingUp className="w-4 h-4 text-[#86EFAC] shrink-0" />
                  <span className="text-xs font-medium text-[#9CA3AF] leading-tight">
                    {isOvernightOpenSession && activeOpenInDisplayed
                      ? `Active since ${overnightDateLabel}`
                      : isMultiShiftDay
                        ? 'Combined today'
                        : isSelectedToday
                          ? 'Hours worked today'
                          : 'Hours worked'}
                  </span>
                </div>
              </div>

              {/* Configured Duty Hours Progress Bar */}
              <div className="relative space-y-1.5">
                <div className="flex items-center justify-between text-[11px] text-[#9CA3AF]">
                  <span className="font-medium tabular-nums">
                    Target: {formatHoursCompact(rules.half_day_hours)} Half ·{' '}
                    {formatHoursCompact(rules.full_day_hours)} Full
                  </span>
                  <span className="font-semibold text-[#F5F5F0] tabular-nums">
                    {hasAnyPunchIn
                      ? workedMinutesFloat >= fullDayMinutesTarget
                        ? 'Full Day Met'
                        : workedMinutesFloat >= halfDayMinutesTarget
                          ? 'Half Day Met'
                          : `${targetProgressPercent}%`
                      : '0%'}
                  </span>
                </div>
                <div className="relative h-2 rounded-full bg-white/[0.1] overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all duration-500 ${
                      workedMinutesFloat >= fullDayMinutesTarget
                        ? 'bg-[#4D7C3E]'
                        : workedMinutesFloat >= halfDayMinutesTarget
                          ? 'bg-amber-400'
                          : 'bg-[#A31C1B]'
                    }`}
                    style={{ width: `${hasAnyPunchIn ? targetProgressPercent : 0}%` }}
                  />
                  <span
                    aria-hidden="true"
                    title={`Half Day (${formatHoursCompact(rules.half_day_hours)})`}
                    className="absolute top-0 bottom-0 w-0.5 bg-[#F5F5F0]/70"
                    style={{ left: `${halfDayMarkerPercent}%` }}
                  />
                </div>
              </div>

              {/* Frosted Metric Rows */}
              <div className="relative space-y-2.5 pt-3 border-t border-[#F5F5F0]/14">
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="w-9 h-9 rounded-lg bg-white/[0.06] border border-white/[0.08] flex items-center justify-center shrink-0">
                      <Coffee className="w-4 h-4 text-[#86EFAC]" />
                    </div>
                    <span className="text-xs font-medium text-[#9CA3AF] truncate">
                      Total Break Time
                    </span>
                  </div>
                  <span className="text-xs font-bold font-mono tabular-nums text-[#F5F5F0] shrink-0">
                    {formatBreakMinutes(breakMinutes)}
                  </span>
                </div>

                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="w-9 h-9 rounded-lg bg-white/[0.06] border border-white/[0.08] flex items-center justify-center shrink-0">
                      <Clock className="w-4 h-4 text-[#86EFAC]" />
                    </div>
                    <span className="text-xs font-medium text-[#9CA3AF] truncate">Shift Timing</span>
                  </div>
                  <span className="text-xs font-bold text-[#F5F5F0] text-right truncate max-w-[55%]">
                    {shiftTimingLabel}
                  </span>
                </div>
              </div>
            </section>

            {/* Today's Assigned Shifts Section (Directly Above Punch Button) */}
            {shiftSlotViews.length > 0 && (
              <section className="bg-[#171717] rounded-2xl border border-white/[0.08] shadow-[0_10px_28px_rgba(0,0,0,0.4)] p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="font-serif text-sm font-semibold text-[#F5F5F0]">
                    {isShowingOvernightOnToday
                      ? `Assigned Shifts (${overnightDateLabel})`
                      : isSelectedToday
                        ? "Today's Assigned Shifts"
                        : 'Assigned Shifts'}
                  </h2>
                  <span className="text-[11px] font-semibold text-[#86EFAC] tabular-nums">
                    {shiftSlotViews.filter((sv) => sv.status === 'completed').length}/
                    {shiftSlotViews.length} Done
                  </span>
                </div>

                <div className="space-y-2.5">
                  {shiftSlotViews.map((sv) => {
                    const isOpen = isShiftOpen(sv.shift);
                    const timeWindow = isOpen
                      ? 'Flexible Timing'
                      : `${formatTime12h(sv.shift.start_time)} – ${formatTime12h(sv.shift.end_time)}`;

                    return (
                      <div
                        key={sv.shift.id}
                        className={`rounded-xl border p-3 space-y-2 transition-colors ${
                          sv.status === 'active'
                            ? 'bg-[#A31C1B]/12 border-[#A31C1B]/45'
                            : sv.status === 'completed'
                              ? 'bg-[#0D261B]/60 border-[#4D7C3E]/35'
                              : 'bg-[#0D1410] border-white/[0.07]'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <p className="text-xs font-bold text-[#F5F5F0] leading-snug">
                              Shift {sv.slotNumber}: {sv.shift.shift_name}
                            </p>
                            <p className="text-[11px] text-[#9CA3AF] font-mono tabular-nums mt-0.5">
                              {timeWindow}
                            </p>
                          </div>

                          {sv.status === 'completed' ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#0F3322] border border-[#4D7C3E]/45 text-[#86EFAC] text-[10px] font-bold shrink-0">
                              <CheckCircle2 className="w-3 h-3" />
                              Completed
                            </span>
                          ) : sv.status === 'active' ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#A31C1B]/25 border border-[#A31C1B]/55 text-[#FCA5A5] text-[10px] font-bold shrink-0">
                              <span className="w-1.5 h-1.5 rounded-full bg-[#FCA5A5]" />
                              Active — Punched In
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-white/[0.06] border border-white/[0.1] text-[#D1D5DB] text-[10px] font-semibold shrink-0">
                              Upcoming
                            </span>
                          )}
                        </div>

                        {sv.status === 'completed' && sv.log?.punch_in_time && sv.log?.punch_out_time && (
                          <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-white/[0.06] text-[11px] text-[#D1D5DB] font-mono tabular-nums">
                            <span>
                              In {formatClockTime(sv.log.punch_in_time)} · Out{' '}
                              {formatClockTime(sv.log.punch_out_time)}
                              {toLocalDateString(new Date(sv.log.punch_out_time)) > sv.log.date
                                ? ' (+1d)'
                                : ''}
                            </span>
                            <span className="font-bold text-[#86EFAC] shrink-0">
                              {formatMinutesAsDuration(sv.workedMinutes)}
                            </span>
                          </div>
                        )}

                        {sv.status === 'active' && sv.log?.punch_in_time && (
                          <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-white/[0.06] text-[11px] text-[#FCA5A5] font-mono tabular-nums">
                            <span>Punched In at {formatClockTime(sv.log.punch_in_time)}</span>
                            <span className="font-bold shrink-0">
                              {formatMinutesAsDuration(sv.workedMinutes)} elapsed
                            </span>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </section>
            )}

            {/* Quick Punch Action Card */}
            <section className="bg-[#171717] rounded-2xl border border-white/[0.08] shadow-[0_10px_28px_rgba(0,0,0,0.4)] p-4 space-y-3">
              {isOvernightOpenSession && (
                <div className="flex items-center gap-2 px-3 py-2 rounded-xl bg-amber-950/70 border border-amber-500/40 text-amber-200 text-xs font-semibold">
                  <Clock className="w-3.5 h-3.5 text-amber-300 shrink-0" />
                  <span>
                    Active shift from {overnightDateLabel} — Punch Out pending
                  </span>
                </div>
              )}

              <div className="space-y-3">
                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-sm font-bold text-[#F5F5F0]">
                      {primaryPunchConfig?.title || 'Daily Attendance'}
                    </p>
                    <p className="text-xs text-[#9CA3AF] flex items-center gap-1 mt-0.5 truncate">
                      <MapPin className="w-3.5 h-3.5 text-[#86EFAC] shrink-0" />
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

                  {primaryPunchConfig?.type === 'go_today' && (
                    <button
                      type="button"
                      onClick={() => onSelectDate(todayStr)}
                      className="min-h-[44px] px-4 py-2 rounded-xl bg-[#0D261B] hover:bg-[#143728] border border-[#4D7C3E]/40 text-[#86EFAC] text-xs font-bold transition-colors whitespace-nowrap shrink-0"
                    >
                      Go to Today
                    </button>
                  )}

                  {primaryPunchConfig?.type === 'completed' && !isMultiShiftDay && (
                    <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#86EFAC] shrink-0">
                      <CheckCircle2 className="w-4 h-4" />
                      <span>Done</span>
                    </span>
                  )}
                </div>

                {primaryPunchConfig?.type === 'punch_in' && (
                  <button
                    type="button"
                    disabled={busyAction}
                    onClick={() => onPunchAction('Punch In', primaryPunchConfig.options)}
                    className="w-full min-h-[46px] px-4 py-2.5 rounded-xl bg-[#1F5E3B] hover:bg-[#277349] border border-[#4D7C3E]/50 active:scale-[0.98] disabled:bg-white/15 text-[#F5F5F0] text-xs font-bold inline-flex items-center justify-center gap-2 shadow-md shadow-black/30 transition-all"
                  >
                    {busyAction ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        <span>Checking...</span>
                      </>
                    ) : (
                      <>
                        <LogIn className="w-4 h-4 shrink-0" />
                        <span className="truncate">{primaryPunchConfig.label}</span>
                      </>
                    )}
                  </button>
                )}

                {primaryPunchConfig?.type === 'punch_out' && (
                  <button
                    type="button"
                    disabled={busyAction}
                    onClick={() => onPunchAction('Punch Out', primaryPunchConfig.options)}
                    className="w-full min-h-[46px] px-4 py-2.5 rounded-xl bg-[#A31C1B] hover:bg-[#B92423] active:scale-[0.98] disabled:bg-white/15 text-[#F5F5F0] text-xs font-bold inline-flex items-center justify-center gap-2 shadow-md shadow-[#A31C1B]/30 transition-all"
                  >
                    {busyAction ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        <span>Checking...</span>
                      </>
                    ) : (
                      <>
                        <LogOutIcon className="w-4 h-4 shrink-0" />
                        <span className="truncate">{primaryPunchConfig.label}</span>
                      </>
                    )}
                  </button>
                )}

                {primaryPunchConfig?.type === 'completed' && allAssignedShiftsCompleted && isMultiShiftDay && (
                  <div className="flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl bg-[#0D261B] border border-[#4D7C3E]/40 text-xs text-[#86EFAC] font-semibold">
                    <span className="inline-flex items-center gap-1.5">
                      <CheckCircle2 className="w-4 h-4 shrink-0" />
                      <span>All Shifts Completed Today</span>
                    </span>
                    <span className="font-mono tabular-nums text-[#F5F5F0]">
                      {formatMinutesAsDuration(Math.round(workedSeconds / 60))}
                    </span>
                  </div>
                )}
              </div>
            </section>
          </div>

          <div className="md:col-span-6 lg:col-span-7 space-y-4">
            {/* Activity / Punch Timeline Section */}
            <section className="bg-[#171717] rounded-2xl border border-white/[0.08] shadow-[0_10px_28px_rgba(0,0,0,0.4)] p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="font-serif text-base font-semibold text-[#F5F5F0]">
                  {isShowingOvernightOnToday
                    ? `Active Shift (${overnightDateLabel})`
                    : isSelectedToday
                      ? "Today's Activity"
                      : 'Daily Activity'}
                </h2>
                <button
                  type="button"
                  onClick={() => onNavigateTab('calendar')}
                  className="text-xs font-semibold text-[#86EFAC] hover:underline whitespace-nowrap"
                >
                  View Calendar
                </button>
              </div>

              {displayedLogs.some((l) => Boolean(l.punch_in_time)) ? (
                <div className="space-y-4">
                  {/* Daily Combined Evaluated Status & Late/Early Marker Badges */}
                  {evaluatedDay && (
                    <div className="space-y-2">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span
                          className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-bold border ${
                            evaluatedDay.isInvalid || evaluatedDay.attendanceStatus === 'absent'
                              ? 'bg-[#A31C1B]/25 text-[#FCA5A5] border-[#A31C1B]/45'
                              : evaluatedDay.attendanceStatus === 'half_day'
                                ? 'bg-amber-950/75 text-amber-300 border-amber-500/35'
                                : evaluatedDay.isActiveShift
                                  ? 'bg-sky-950/70 text-sky-300 border-sky-500/30'
                                  : 'bg-[#0F3322] text-[#6EE7B7] border-[#4D7C3E]/40'
                          }`}
                        >
                          {evaluatedDay.displayLabel}
                        </span>

                        {dailyApprovalBadge === 'auto_approved' && (
                          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[#0F3322] border border-[#4D7C3E]/50 text-[#86EFAC] text-[11px] font-bold">
                            <CheckCircle2 className="w-3 h-3" />
                            <span>Auto-Approved</span>
                          </span>
                        )}

                        {dailyApprovalBadge === 'approved' && (
                          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[#0F3322] border border-[#4D7C3E]/40 text-[#86EFAC] text-[11px] font-semibold">
                            <CheckCircle2 className="w-3 h-3" />
                            <span>Approved</span>
                          </span>
                        )}

                        {dailyApprovalBadge === 'pending' && (
                          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-amber-950/80 border border-amber-500/40 text-amber-300 text-[11px] font-semibold">
                            <Clock className="w-3 h-3" />
                            <span>Pending Approval</span>
                          </span>
                        )}

                        {dailyApprovalBadge === 'rejected' && (
                          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[#A31C1B]/25 border border-[#A31C1B]/50 text-[#FCA5A5] text-[11px] font-semibold">
                            <AlertTriangle className="w-3 h-3" />
                            <span>Rejected</span>
                          </span>
                        )}

                        {displayedLogs.length >= 2 && evaluatedDay.workedMinutes > 0 && (
                          <span className="inline-flex items-center px-2.5 py-0.5 rounded-full bg-white/[0.06] border border-white/[0.1] text-[#D1D5DB] text-[11px] font-semibold font-mono tabular-nums">
                            Total {formatMinutesAsDuration(evaluatedDay.workedMinutes)}
                          </span>
                        )}

                        {evaluatedDay.isLate && (
                          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-orange-950/80 border border-orange-500/35 text-orange-300 text-[11px] font-semibold">
                            <Clock className="w-3 h-3" />
                            <span>
                              Late
                              {evaluatedDay.lateMinutes > 0
                                ? ` by ${evaluatedDay.lateMinutes}m`
                                : ''}
                            </span>
                          </span>
                        )}

                        {evaluatedDay.isEarly && (
                          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-amber-950/80 border border-amber-500/35 text-amber-300 text-[11px] font-semibold">
                            <Clock className="w-3 h-3" />
                            <span>
                              Early
                              {evaluatedDay.earlyMinutes > 0
                                ? ` by ${evaluatedDay.earlyMinutes}m`
                                : ''}
                            </span>
                          </span>
                        )}
                      </div>

                      {evaluatedDay.statusReason && (
                        <div className="flex items-center gap-2 px-3 py-2 rounded-xl bg-[#A31C1B]/15 border border-[#A31C1B]/45 text-[11px] font-medium text-[#FCA5A5]">
                          <AlertTriangle className="w-3.5 h-3.5 shrink-0 text-[#FCA5A5]" />
                          <span>{evaluatedDay.statusReason}</span>
                        </div>
                      )}
                    </div>
                  )}

                  {/* Per-Shift Punch Logs List */}
                  <div className="space-y-3">
                    {displayedLogs.map((logItem) => {
                      if (!logItem.punch_in_time) return null;
                      const slotNum = getLogShiftSlot(logItem);
                      const matchedShift = matchLogToShift(logItem, selectedDayShifts);
                      const singleEval = evaluateAttendanceLog(logItem, shifts, rules, todayStr, now);
                      const showShiftHeader = isMultiShiftDay || Boolean(matchedShift);

                      return (
                        <div
                          key={logItem.id}
                          className={
                            isMultiShiftDay
                              ? 'rounded-xl bg-[#0D1410] border border-white/[0.07] p-3 space-y-2.5'
                              : 'space-y-3'
                          }
                        >
                          {showShiftHeader && isMultiShiftDay && (
                            <div className="flex items-center justify-between gap-2 pb-2 border-b border-white/[0.07]">
                              <span className="text-xs font-bold text-[#86EFAC]">
                                Shift {slotNum}
                                {matchedShift ? ` · ${matchedShift.shift_name}` : ''}
                              </span>
                              <span className="text-[11px] font-mono tabular-nums text-[#9CA3AF]">
                                {logItem.punch_out_time
                                  ? formatMinutesAsDuration(singleEval.workedMinutes)
                                  : 'In Progress'}
                              </span>
                            </div>
                          )}

                          {/* Punch Timeline */}
                          <div className="divide-y divide-white/[0.08]">
                            <div className="py-2 first:pt-0 flex items-center justify-between gap-3">
                              <div className="flex items-center gap-3 min-w-0">
                                <div className="w-9 h-9 rounded-xl bg-[#0F3322] border border-[#4D7C3E]/35 text-[#6EE7B7] flex items-center justify-center shrink-0">
                                  <LogIn className="w-4 h-4" />
                                </div>
                                <div className="min-w-0">
                                  <p className="text-xs font-bold text-[#F5F5F0]">Punch In</p>
                                  <p className="text-[11px] text-[#9CA3AF] truncate">
                                    {logItem.branches?.name ||
                                      profile.branches?.name ||
                                      'Assigned Branch'}
                                    {' · '}
                                    {singleEval.isLate
                                      ? `Late${
                                          singleEval.lateMinutes > 0
                                            ? ` (${singleEval.lateMinutes}m)`
                                            : ''
                                        }`
                                      : 'On Time'}
                                  </p>
                                </div>
                              </div>
                              <span className="text-xs font-bold font-mono tabular-nums text-[#F5F5F0] shrink-0">
                                {formatClockTime(logItem.punch_in_time)}
                              </span>
                            </div>

                            {logItem.punch_out_time && (
                              <div className="py-2 last:pb-0 flex items-center justify-between gap-3">
                                <div className="flex items-center gap-3 min-w-0">
                                  <div className="w-9 h-9 rounded-xl bg-[#A31C1B]/25 border border-[#A31C1B]/45 text-[#FCA5A5] flex items-center justify-center shrink-0">
                                    <LogOutIcon className="w-4 h-4" />
                                  </div>
                                  <div className="min-w-0">
                                    <p className="text-xs font-bold text-[#F5F5F0]">Punch Out</p>
                                    <p className="text-[11px] text-[#9CA3AF]">
                                      {singleEval.workedMinutes > 0
                                        ? `Worked ${formatMinutesAsDuration(singleEval.workedMinutes)} · `
                                        : ''}
                                      {isAutoApprovedAttendanceLog(
                                        logItem,
                                        evaluatedDay?.workedMinutes ?? singleEval.workedMinutes,
                                        rules
                                      )
                                        ? 'Auto-Approved'
                                        : logItem.approval_status === 'approved'
                                          ? 'Admin Approved'
                                          : logItem.approval_status === 'rejected'
                                            ? 'Rejected'
                                            : 'Pending Admin Approval'}
                                    </p>
                                  </div>
                                </div>
                                <span className="text-xs font-bold font-mono tabular-nums text-[#F5F5F0] shrink-0">
                                  {formatClockTime(logItem.punch_out_time)}
                                  {toLocalDateString(new Date(logItem.punch_out_time)) >
                                    logItem.date && (
                                    <span className="ml-1 text-[10px] font-semibold text-[#86EFAC]">
                                      (+1d)
                                    </span>
                                  )}
                                </span>
                              </div>
                            )}
                          </div>

                          {/* Verification Proof Buttons */}
                          {(logItem.punch_in_selfie_url ||
                            logItem.punch_out_selfie_url ||
                            (logItem.punch_in_lat !== null && logItem.punch_in_lng !== null) ||
                            (typeof logItem.punch_out_lat === 'number' &&
                              typeof logItem.punch_out_lng === 'number')) && (
                            <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-white/[0.08]">
                              {logItem.punch_in_selfie_url && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setPreviewSelfie({
                                      url: logItem.punch_in_selfie_url!,
                                      label: `${
                                        isMultiShiftDay ? `Shift ${slotNum} ` : ''
                                      }Punch-In Selfie · ${formattedPill}`,
                                    })
                                  }
                                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#171717] border border-white/[0.08] hover:border-[#4D7C3E]/50 text-xs font-semibold text-[#D1D5DB] hover:text-[#86EFAC] transition-colors"
                                >
                                  <Camera className="w-3.5 h-3.5" />
                                  <span>In Selfie</span>
                                </button>
                              )}
                              {logItem.punch_out_selfie_url && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setPreviewSelfie({
                                      url: logItem.punch_out_selfie_url!,
                                      label: `${
                                        isMultiShiftDay ? `Shift ${slotNum} ` : ''
                                      }Punch-Out Selfie · ${formattedPill}`,
                                    })
                                  }
                                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#171717] border border-white/[0.08] hover:border-[#4D7C3E]/50 text-xs font-semibold text-[#D1D5DB] hover:text-[#86EFAC] transition-colors"
                                >
                                  <Camera className="w-3.5 h-3.5" />
                                  <span>Out Selfie</span>
                                </button>
                              )}
                              {logItem.punch_in_lat !== null && logItem.punch_in_lng !== null && (
                                <a
                                  href={getGoogleMapsUrl(
                                    logItem.punch_in_lat,
                                    logItem.punch_in_lng
                                  )}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#171717] border border-white/[0.08] hover:border-[#4D7C3E]/50 text-xs font-semibold text-[#D1D5DB] hover:text-[#86EFAC] transition-colors"
                                >
                                  <MapPin className="w-3.5 h-3.5" />
                                  <span>
                                    {typeof logItem.punch_out_lat === 'number' &&
                                    typeof logItem.punch_out_lng === 'number'
                                      ? 'In GPS'
                                      : 'GPS Location'}
                                  </span>
                                  <ExternalLink className="w-3 h-3" />
                                </a>
                              )}
                              {typeof logItem.punch_out_lat === 'number' &&
                                typeof logItem.punch_out_lng === 'number' && (
                                  <a
                                    href={getGoogleMapsUrl(
                                      logItem.punch_out_lat,
                                      logItem.punch_out_lng
                                    )}
                                    target="_blank"
                                    rel="noreferrer"
                                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#171717] border border-white/[0.08] hover:border-[#4D7C3E]/50 text-xs font-semibold text-[#D1D5DB] hover:text-[#86EFAC] transition-colors"
                                  >
                                    <MapPin className="w-3.5 h-3.5" />
                                    <span>Out GPS</span>
                                    <ExternalLink className="w-3 h-3" />
                                  </a>
                                )}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              ) : (
                <div className="py-5 text-center space-y-3">
                  <EmptyActivityIllustration />
                  <div className="space-y-1">
                    <p className="text-sm font-semibold text-[#F5F5F0]">
                      No activity in this range — try another day.
                    </p>
                    <p className="text-xs text-[#9CA3AF]">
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
                className="w-full text-left bg-[#171717] rounded-2xl border border-white/[0.08] shadow-[0_10px_28px_rgba(0,0,0,0.4)] p-4 flex items-center gap-3 hover:border-[#A31C1B]/50 transition-colors"
              >
                <div className="w-10 h-10 rounded-xl bg-[#A31C1B]/20 border border-[#A31C1B]/35 text-[#FCA5A5] flex items-center justify-center shrink-0">
                  <Megaphone className="w-5 h-5" />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-[11px] font-semibold text-[#86EFAC]">
                    Tulsi Greens {latestNotice.category === 'holiday' ? 'Holiday' : 'Update'}
                  </p>
                  <p className="text-xs font-bold text-[#F5F5F0] truncate mt-0.5">
                    {latestNotice.title}
                  </p>
                  {latestNotice.message && (
                    <p className="text-[11px] text-[#9CA3AF] truncate mt-0.5">
                      {latestNotice.message}
                    </p>
                  )}
                </div>
                <ChevronRight className="w-4 h-4 text-[#9CA3AF] shrink-0" />
              </button>
            )}
          </div>
        </div>
      </div>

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
