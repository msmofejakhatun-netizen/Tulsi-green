'use client';

import React from 'react';
import {
  CalendarDays,
  Clock,
  CalendarOff,
  FileText,
  IdCard,
  Megaphone,
  ChevronRight,
  RefreshCw,
  Settings,
  Loader2,
  MapPin,
  CheckCircle2,
  LogIn,
  LogOut as LogOutIcon,
  FileBadge,
  FolderOpen,
  Banknote,
} from 'lucide-react';
import {
  calculateWorkedHours,
  formatCurrency,
  getCurrentMonthYear,
} from '@/lib/payroll';
import { summarizeAdvances } from '@/lib/advances';
import EmployeeAvatar from '@/components/EmployeeAvatar';
import {
  computeLeaveSummary,
  formatDurationCompact,
  formatDurationMinutes,
  formatElapsedTimer,
  formatReadableDate,
  formatTime12h,
  getInitials,
  getTimeOfDayGreeting,
  getTotalShiftMinutes,
} from '@/lib/staff-helpers';
import type {
  AttendanceLog,
  LeaveBalance,
  LeaveRequest,
  StaffAdvance,
  StaffShift,
  UserProfile,
} from '@/types/database';

export type StaffNavTab = 'home' | 'attendance' | 'shifts' | 'leaves' | 'profile';

interface StaffHomeTabProps {
  profile: UserProfile;
  now: Date;
  todayLog: AttendanceLog | null;
  lastPreviousLog: AttendanceLog | null;
  todayShifts: StaffShift[];
  nextShiftGroup: { date: string; shifts: StaffShift[] } | null;
  leaveBalance: LeaveBalance | null;
  leaveRequests: LeaveRequest[];
  advances?: StaffAdvance[];
  leavesEnabled: boolean;
  loading: boolean;
  refreshing: boolean;
  busyAction: boolean;
  onRefresh: () => void;
  onPunchAction: (action: 'Punch In' | 'Punch Out') => void;
  onNavigateTab: (tab: StaffNavTab) => void;
  onOpenPayslips: () => void;
  onOpenAdvances: () => void;
  onOpenIdCard: () => void;
  onOpenAnnouncements: () => void;
  onOpenLetters: () => void;
  onOpenDocuments: () => void;
}

export default function StaffHomeTab({
  profile,
  now,
  todayLog,
  lastPreviousLog,
  todayShifts,
  nextShiftGroup,
  leaveBalance,
  leaveRequests,
  advances = [],
  leavesEnabled,
  loading,
  refreshing,
  busyAction,
  onRefresh,
  onPunchAction,
  onNavigateTab,
  onOpenPayslips,
  onOpenAdvances,
  onOpenIdCard,
  onOpenAnnouncements,
  onOpenLetters,
  onOpenDocuments,
}: StaffHomeTabProps) {
  const hasPunchedIn = Boolean(todayLog?.punch_in_time);
  const hasPunchedOut = Boolean(todayLog?.punch_out_time);
  const isSplitShiftToday = todayShifts.length > 1;
  const activeShiftGroup =
    todayShifts.length > 0
      ? { isToday: true, date: todayShifts[0].shift_date, shifts: todayShifts }
      : nextShiftGroup
        ? { isToday: false, date: nextShiftGroup.date, shifts: nextShiftGroup.shifts }
        : null;
  const activeShiftTotalMinutes = activeShiftGroup
    ? getTotalShiftMinutes(activeShiftGroup.shifts)
    : 0;

  const greeting = getTimeOfDayGreeting(now);
  const formattedToday = now.toLocaleDateString('en-US', {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    year: 'numeric',
  });

  const formatLastPunchLabel = (): string => {
    const sourceIso =
      lastPreviousLog?.punch_out_time || lastPreviousLog?.punch_in_time || null;
    if (!sourceIso) return 'No previous punch';
    const dt = new Date(sourceIso);
    const datePart = dt.toLocaleDateString('en-IN', { day: '2-digit', month: 'short' });
    const timePart = dt.toLocaleTimeString('en-IN', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    });
    return `Last: ${datePart}, ${timePart}`;
  };

  const leaveSummary = computeLeaveSummary(leaveBalance, leaveRequests).filter(
    (item) => item.type !== 'unpaid'
  );
  const currentMonth = getCurrentMonthYear();
  const advanceSummary = summarizeAdvances(advances, currentMonth);

  const allQuickActions = [
    {
      id: 'attendance',
      label: 'Attendance',
      icon: Clock,
      bg: 'bg-emerald-50 text-[#0F5132]',
      onClick: () => onNavigateTab('attendance'),
    },
    {
      id: 'shifts',
      label: 'Shifts',
      icon: CalendarDays,
      bg: 'bg-blue-50 text-blue-700',
      onClick: () => onNavigateTab('shifts'),
    },
    {
      id: 'leaves',
      label: 'Leaves',
      icon: CalendarOff,
      bg: 'bg-purple-50 text-purple-700',
      onClick: () => onNavigateTab('leaves'),
    },
    {
      id: 'payslips',
      label: 'Payslips',
      icon: FileText,
      bg: 'bg-amber-50 text-amber-700',
      onClick: onOpenPayslips,
    },
    {
      id: 'advances',
      label: 'Advances',
      icon: Banknote,
      bg: 'bg-emerald-50 text-[#0F5132]',
      onClick: onOpenAdvances,
    },
    {
      id: 'id-card',
      label: 'ID Card',
      icon: IdCard,
      bg: 'bg-teal-50 text-teal-700',
      onClick: onOpenIdCard,
    },
    {
      id: 'letters',
      label: 'HR Letters',
      icon: FileBadge,
      bg: 'bg-emerald-50 text-[#0F5132]',
      onClick: onOpenLetters,
    },
    {
      id: 'documents',
      label: 'My Docs',
      icon: FolderOpen,
      bg: 'bg-indigo-50 text-indigo-700',
      onClick: onOpenDocuments,
    },
    {
      id: 'holidays',
      label: 'Holidays',
      icon: Megaphone,
      bg: 'bg-rose-50 text-rose-700',
      onClick: onOpenAnnouncements,
    },
  ];

  const quickActions = leavesEnabled
    ? allQuickActions
    : allQuickActions.filter((item) => item.id !== 'leaves');

  return (
    <div className="space-y-5">
      {/* Top Header Banner (Deep Tulsi Green #0F5132) */}
      <header className="bg-[#0F5132] text-white px-5 pt-5 pb-6 rounded-b-3xl shadow-xs">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <EmployeeAvatar
              photoUrlOrPath={profile.profile_photo_url}
              fullName={profile.full_name}
              fallbackText={getInitials(profile.full_name)}
              className="w-11 h-11 rounded-full object-cover border border-white/30 shrink-0"
              fallbackClassName="w-11 h-11 rounded-full bg-white/15 border border-white/25 text-white flex items-center justify-center text-sm font-bold shrink-0"
            />
            <div className="min-w-0">
              <p className="text-xs text-emerald-100/90 leading-tight">{greeting},</p>
              <h1 className="text-base font-bold text-white truncate mt-0.5">
                {profile.full_name}
              </h1>
              <p className="text-[11px] text-emerald-200/85 truncate">
                Tulsi Green · {profile.branches?.name || 'No Branch Assigned'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={onRefresh}
              disabled={refreshing}
              aria-label="Refresh dashboard data"
              className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl text-emerald-100 hover:bg-white/10 active:bg-white/20 transition-colors"
            >
              <RefreshCw className={`w-4 h-4 ${refreshing ? 'animate-spin' : ''}`} />
            </button>
            <button
              type="button"
              onClick={() => onNavigateTab('profile')}
              aria-label="Profile and settings"
              className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl text-emerald-100 hover:bg-white/10 active:bg-white/20 transition-colors"
            >
              <Settings className="w-4 h-4" />
            </button>
          </div>
        </div>
      </header>

      <div className="px-4 space-y-5">
        {/* Current Date Row */}
        <div className="flex items-center justify-between gap-2 px-1">
          <div className="flex items-center gap-2 text-xs font-medium text-slate-600">
            <CalendarDays className="w-4 h-4 text-[#15803D] shrink-0" />
            <span>{formattedToday}</span>
          </div>
          <span className="text-xs font-mono tabular-nums font-semibold text-slate-500">
            {now.toLocaleTimeString('en-IN', {
              hour: '2-digit',
              minute: '2-digit',
              hour12: true,
            })}
          </span>
        </div>

        {/* Hero Clock-In / Clock-Out Card */}
        <section className="rounded-2xl bg-gradient-to-br from-[#0F5132] via-[#15803D] to-[#16A34A] text-white p-5 shadow-sm space-y-4">
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0 space-y-1">
              {loading ? (
                <>
                  <p className="text-base font-bold">Checking status...</p>
                  <p className="text-xs text-emerald-100/85">Syncing today&apos;s log</p>
                </>
              ) : !hasPunchedIn ? (
                <>
                  <p className="text-base font-bold tracking-tight">Not Clocked In</p>
                  <p className="text-xs text-emerald-100/90 font-mono tabular-nums">
                    {formatLastPunchLabel()}
                  </p>
                </>
              ) : !hasPunchedOut && todayLog?.punch_in_time ? (
                <>
                  <p className="text-xs font-medium text-emerald-100">Clocked In</p>
                  <p className="text-2xl font-bold font-mono tabular-nums tracking-tight">
                    {formatElapsedTimer(todayLog.punch_in_time, now)}
                  </p>
                  <p className="text-[11px] text-emerald-100/90 font-mono tabular-nums">
                    In at{' '}
                    {new Date(todayLog.punch_in_time).toLocaleTimeString('en-IN', {
                      hour: '2-digit',
                      minute: '2-digit',
                      hour12: true,
                    })}
                  </p>
                </>
              ) : (
                <>
                  <p className="text-base font-bold flex items-center gap-1.5">
                    <CheckCircle2 className="w-4 h-4 text-emerald-200" />
                    <span>{isSplitShiftToday ? 'Split Shift Logged' : 'Shift Completed'}</span>
                  </p>
                  <p className="text-xs text-emerald-100/90 font-mono tabular-nums">
                    Logged{' '}
                    {calculateWorkedHours(
                      todayLog?.punch_in_time ?? null,
                      todayLog?.punch_out_time ?? null
                    )}
                    h today
                  </p>
                </>
              )}
            </div>

            {!loading && !hasPunchedIn && (
              <button
                type="button"
                disabled={busyAction}
                onClick={() => onPunchAction('Punch In')}
                className="min-h-[44px] px-5 py-2.5 rounded-full bg-white text-[#0F5132] hover:bg-emerald-50 active:scale-[0.98] disabled:opacity-70 text-xs font-bold inline-flex items-center gap-1.5 shadow-xs transition-all whitespace-nowrap shrink-0"
              >
                {busyAction ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>Checking...</span>
                  </>
                ) : (
                  <>
                    <LogIn className="w-3.5 h-3.5" />
                    <span>Clock In</span>
                  </>
                )}
              </button>
            )}

            {!loading && hasPunchedIn && (!hasPunchedOut || isSplitShiftToday) && (
              <button
                type="button"
                disabled={busyAction}
                onClick={() => onPunchAction('Punch Out')}
                className="min-h-[44px] px-4 py-2.5 rounded-full bg-white text-[#0F5132] hover:bg-emerald-50 active:scale-[0.98] disabled:opacity-70 text-xs font-bold inline-flex items-center gap-1.5 shadow-xs transition-all whitespace-nowrap shrink-0"
              >
                {busyAction ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>Checking...</span>
                  </>
                ) : (
                  <>
                    <LogOutIcon className="w-3.5 h-3.5" />
                    <span>{hasPunchedOut ? 'Update Clock Out' : 'Clock Out'}</span>
                  </>
                )}
              </button>
            )}
          </div>

          <div className="pt-3 border-t border-white/15 flex items-center justify-between text-[11px] text-emerald-100/90">
            <span className="inline-flex items-center gap-1.5 truncate">
              <MapPin className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">
                {profile.branches
                  ? `${profile.branches.name} (${profile.branches.radius_meters}m zone)`
                  : 'Branch not assigned'}
              </span>
            </span>
            <span className="capitalize shrink-0 ml-2">
              {profile.attendance_mode === 'both'
                ? 'Selfie + GPS'
                : profile.attendance_mode.replace('_', ' ')}
            </span>
          </div>
        </section>

        {/* Quick Actions Grid (4-column icon tiles) */}
        <section className="space-y-3">
          <h2 className="text-sm font-bold text-slate-900 px-1">Quick Actions</h2>
          <div className="grid grid-cols-4 gap-3">
            {quickActions.map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={item.onClick}
                  className="bg-white border border-slate-200/80 rounded-2xl p-3 flex flex-col items-center justify-center gap-2 hover:border-emerald-300 active:scale-[0.97] transition-all min-h-[84px]"
                >
                  <div
                    className={`w-10 h-10 rounded-xl flex items-center justify-center ${item.bg}`}
                  >
                    <Icon className="w-5 h-5" />
                  </div>
                  <span className="text-[11px] font-semibold text-slate-700 leading-tight whitespace-nowrap">
                    {item.label}
                  </span>
                </button>
              );
            })}
          </div>
        </section>

        {/* Today's / Upcoming Shift Card (Supports Single & Split Shifts) */}
        <section className="space-y-2.5">
          <div className="flex items-center justify-between px-1">
            <h2 className="text-sm font-bold text-slate-900">
              {activeShiftGroup?.isToday
                ? activeShiftGroup.shifts.length > 1
                  ? "Today's Split Shifts"
                  : "Today's Shift"
                : 'Upcoming Shift'}
            </h2>
            <button
              type="button"
              onClick={() => onNavigateTab('shifts')}
              className="inline-flex items-center gap-0.5 text-xs font-semibold text-[#15803D] hover:text-[#0F5132] min-h-[36px] px-1"
            >
              <span>View Schedule</span>
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>

          {activeShiftGroup ? (
            <button
              type="button"
              onClick={() => onNavigateTab('shifts')}
              className="w-full text-left bg-white border border-slate-200/90 rounded-2xl p-4 space-y-3 hover:border-emerald-300 transition-colors"
            >
              <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-100">
                <div className="flex items-center gap-2 min-w-0">
                  <div className="w-8 h-8 rounded-xl bg-emerald-50 text-[#0F5132] flex items-center justify-center shrink-0">
                    <CalendarDays className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-slate-900 truncate">
                      {formatReadableDate(activeShiftGroup.date)}
                    </p>
                    <p className="text-[11px] text-slate-500 truncate">
                      {activeShiftGroup.shifts.length > 1
                        ? `${activeShiftGroup.shifts.length} shifts scheduled`
                        : activeShiftGroup.shifts[0].branches?.name ||
                          profile.branches?.name ||
                          'Scheduled shift'}
                    </p>
                  </div>
                </div>
                <span className="text-xs font-mono tabular-nums font-bold text-[#0F5132] shrink-0">
                  Total {formatDurationMinutes(activeShiftTotalMinutes)}
                </span>
              </div>

              <div className="divide-y divide-slate-100">
                {activeShiftGroup.shifts.map((shift, idx) => (
                  <div
                    key={shift.id}
                    className="py-2 first:pt-0 last:pb-0 flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-slate-900 truncate">
                        {activeShiftGroup.shifts.length > 1 ? `Shift ${idx + 1}: ` : ''}
                        {shift.shift_name}
                      </p>
                      <p className="text-xs font-mono tabular-nums text-slate-600 mt-0.5">
                        {formatTime12h(shift.start_time)} – {formatTime12h(shift.end_time)}
                        {activeShiftGroup.shifts.length > 1 && shift.branches?.name
                          ? ` · ${shift.branches.name}`
                          : ''}
                      </p>
                    </div>
                    <span className="text-xs font-mono tabular-nums font-semibold text-slate-700 shrink-0">
                      {formatDurationCompact(shift.duration_minutes)}
                    </span>
                  </div>
                ))}
              </div>
            </button>
          ) : (
            <div className="bg-white border border-slate-200/90 rounded-2xl p-4 flex items-center gap-3.5">
              <div className="w-10 h-10 rounded-xl bg-slate-100 text-slate-400 flex items-center justify-center shrink-0">
                <CalendarDays className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <p className="text-sm font-semibold text-slate-800">No upcoming shift scheduled</p>
                <p className="text-xs text-slate-500 mt-0.5">
                  Assigned shifts from your manager will appear here automatically.
                </p>
              </div>
            </div>
          )}
        </section>

        {/* Salary Advances Summary Card */}
        <section className="space-y-2.5">
          <div className="flex items-center justify-between px-1">
            <h2 className="text-sm font-bold text-slate-900">Salary Advances</h2>
            <button
              type="button"
              onClick={onOpenAdvances}
              className="inline-flex items-center gap-0.5 text-xs font-semibold text-[#15803D] hover:text-[#0F5132] min-h-[36px] px-1"
            >
              <span>View / Request</span>
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>

          <button
            type="button"
            onClick={onOpenAdvances}
            className="w-full text-left bg-white border border-slate-200/90 rounded-2xl p-4 flex items-center justify-between gap-3 hover:border-emerald-300 transition-colors"
          >
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-10 h-10 rounded-xl bg-emerald-50 text-[#0F5132] flex items-center justify-center shrink-0">
                <Banknote className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <p className="text-xs text-slate-500">Taken This Month</p>
                <p className="text-base font-bold font-mono tabular-nums text-slate-900">
                  {formatCurrency(advanceSummary.totalGivenThisMonth)}
                </p>
              </div>
            </div>
            <div className="text-right shrink-0">
              <p className="text-[11px] text-slate-500">Pending Deduction</p>
              <p className="text-xs font-bold font-mono tabular-nums text-[#0F5132] mt-0.5">
                {formatCurrency(advanceSummary.pendingDeduction)}
              </p>
              {advanceSummary.pendingRequestsCount > 0 && (
                <p className="text-[10px] font-semibold text-amber-700 mt-0.5">
                  {advanceSummary.pendingRequestsCount} pending approval
                </p>
              )}
            </div>
          </button>
        </section>

        {/* Leave Balance Preview (hidden when Admin disables Leaves module) */}
        {leavesEnabled && (
          <section className="space-y-2.5 pb-2">
            <div className="flex items-center justify-between px-1">
              <h2 className="text-sm font-bold text-slate-900">Leave Balance</h2>
              <button
                type="button"
                onClick={() => onNavigateTab('leaves')}
                className="inline-flex items-center gap-0.5 text-xs font-semibold text-[#15803D] hover:text-[#0F5132] min-h-[36px] px-1"
              >
                <span>View Leaves</span>
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="bg-white border border-slate-200/90 rounded-2xl p-4 grid grid-cols-3 divide-x divide-slate-100">
              {leaveSummary.map((item) => (
                <div key={item.type} className="px-2 first:pl-0 last:pr-0 text-center">
                  <p className="text-lg font-bold font-mono tabular-nums text-[#0F5132]">
                    {item.available ?? 0}
                  </p>
                  <p className="text-[11px] font-semibold text-slate-700 mt-0.5">
                    {item.label.replace(' Leave', '')}
                  </p>
                  <p className="text-[10px] text-slate-400 font-mono tabular-nums">
                    of {item.total ?? 0} left
                  </p>
                </div>
              ))}
            </div>
          </section>
        )}
      </div>
    </div>
  );
}
