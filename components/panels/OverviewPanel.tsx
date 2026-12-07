'use client';

import React, { useEffect, useState, useCallback, useMemo } from 'react';
import {
  Users,
  CheckCircle2,
  Clock,
  MapPin,
  RefreshCw,
  ArrowRight,
  AlertCircle,
  Smartphone,
} from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { getTodayLocalDate } from '@/lib/payroll';
import {
  DEFAULT_ATTENDANCE_RULES,
  evaluateAttendanceLog,
  formatMinutesAsDuration,
  normalizeAttendanceRules,
  type AttendanceRules,
} from '@/lib/attendance-rules';
import type { AttendanceLog, Branch, StaffShift, UserProfile } from '@/types/database';

interface OverviewPanelProps {
  profile: UserProfile;
  onNavigate: (tab: string) => void;
  canAccessUsers: boolean;
  canAccessAttendance: boolean;
  canAccessBranches: boolean;
  canAccessDeviceRequests?: boolean;
  pendingDeviceRequests?: number;
}

export default function OverviewPanel({
  profile,
  onNavigate,
  canAccessUsers,
  canAccessAttendance,
  canAccessBranches,
  canAccessDeviceRequests = false,
  pendingDeviceRequests = 0,
}: OverviewPanelProps) {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [staffCount, setStaffCount] = useState(0);
  const [branchCount, setBranchCount] = useState(0);
  const [todayLogs, setTodayLogs] = useState<AttendanceLog[]>([]);
  const [todayShifts, setTodayShifts] = useState<StaffShift[]>([]);
  const [rules, setRules] = useState<AttendanceRules>(DEFAULT_ATTENDANCE_RULES);
  const [pendingApprovals, setPendingApprovals] = useState(0);

  const todayStr = getTodayLocalDate();

  const fetchOverview = useCallback(async () => {
    await Promise.resolve();
    setLoading(true);
    setError(null);
    const today = getTodayLocalDate();

    try {
      const [usersRes, branchesRes, logsRes, pendingRes, settingsRes, shiftsRes] = await Promise.all([
        supabase.from('users').select('id', { count: 'exact', head: true }).eq('is_active', true),
        supabase.from('branches').select('id', { count: 'exact', head: true }),
        supabase
          .from('attendance_logs')
          .select('*, users(id, full_name, email, role), branches(id, name)')
          .eq('date', today)
          .order('punch_in_time', { ascending: false }),
        supabase
          .from('attendance_logs')
          .select('id', { count: 'exact', head: true })
          .eq('approval_status', 'pending'),
        supabase.from('app_settings').select('*').eq('id', 1).maybeSingle(),
        supabase.from('staff_shifts').select('*').eq('shift_date', today),
      ]);

      if (usersRes.error) throw usersRes.error;
      if (branchesRes.error) throw branchesRes.error;
      if (logsRes.error) throw logsRes.error;
      if (pendingRes.error) throw pendingRes.error;

      setStaffCount(usersRes.count ?? 0);
      setBranchCount(branchesRes.count ?? 0);
      setTodayLogs((logsRes.data as AttendanceLog[]) ?? []);
      setPendingApprovals(pendingRes.count ?? 0);
      if (!settingsRes.error && settingsRes.data) {
        setRules(normalizeAttendanceRules(settingsRes.data));
      }
      if (!shiftsRes.error) {
        setTodayShifts((shiftsRes.data as StaffShift[]) ?? []);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load workspace overview.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => {
      if (active) return fetchOverview();
    });
    return () => {
      active = false;
    };
  }, [fetchOverview]);

  const evaluatedTodayLogs = useMemo(
    () =>
      todayLogs.map((log) => ({
        log,
        evaluated: evaluateAttendanceLog(log, todayShifts, rules, todayStr),
      })),
    [todayLogs, todayShifts, rules, todayStr]
  );

  const presentToday = evaluatedTodayLogs.filter(
    ({ evaluated }) =>
      evaluated.attendanceStatus === 'present' || evaluated.attendanceStatus === 'half_day'
  ).length;

  return (
    <div className="space-y-6">
      {/* Header Row */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-slate-900">
            Welcome back, {profile.full_name}
          </h2>
          <p className="text-sm text-slate-500 mt-0.5">
            Live workforce attendance snapshot for {new Date().toLocaleDateString('en-IN', { dateStyle: 'full' })}
          </p>
        </div>
        <button
          type="button"
          onClick={fetchOverview}
          disabled={loading}
          className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-medium transition-colors self-start sm:self-auto whitespace-nowrap"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>Refresh Data</span>
        </button>
      </div>

      {error && (
        <div className="flex items-center gap-2.5 p-4 rounded-xl bg-red-50 border border-red-200 text-sm text-red-700">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* KPI Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col justify-between">
          <div className="flex items-center justify-between text-slate-500">
            <span className="text-xs font-medium">Active Team Members</span>
            <Users className="w-4 h-4 text-slate-400" />
          </div>
          <div className="mt-3 flex items-baseline justify-between">
            <span className="text-2xl font-bold font-mono tabular-nums text-slate-900">
              {loading ? '—' : staffCount}
            </span>
            {canAccessUsers && (
              <button
                type="button"
                onClick={() => onNavigate('users')}
                className="text-xs font-medium text-[#0F5132] hover:underline inline-flex items-center gap-1"
              >
                <span>Manage</span>
                <ArrowRight className="w-3 h-3" />
              </button>
            )}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col justify-between">
          <div className="flex items-center justify-between text-slate-500">
            <span className="text-xs font-medium">Checked In Today</span>
            <CheckCircle2 className="w-4 h-4 text-emerald-600" />
          </div>
          <div className="mt-3 flex items-baseline justify-between">
            <span className="text-2xl font-bold font-mono tabular-nums text-slate-900">
              {loading ? '—' : presentToday}
            </span>
            <span className="text-xs text-slate-500 font-mono tabular-nums">
              of {staffCount} active
            </span>
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col justify-between">
          <div className="flex items-center justify-between text-slate-500">
            <span className="text-xs font-medium">Pending Approvals</span>
            <Clock className="w-4 h-4 text-amber-600" />
          </div>
          <div className="mt-3 flex items-baseline justify-between">
            <span className="text-2xl font-bold font-mono tabular-nums text-slate-900">
              {loading ? '—' : pendingApprovals}
            </span>
            {canAccessAttendance && (
              <button
                type="button"
                onClick={() => onNavigate('attendance')}
                className="text-xs font-medium text-[#0F5132] hover:underline inline-flex items-center gap-1"
              >
                <span>Review</span>
                <ArrowRight className="w-3 h-3" />
              </button>
            )}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col justify-between">
          <div className="flex items-center justify-between text-slate-500">
            <span className="text-xs font-medium">Configured Branches</span>
            <MapPin className="w-4 h-4 text-slate-400" />
          </div>
          <div className="mt-3 flex items-baseline justify-between">
            <span className="text-2xl font-bold font-mono tabular-nums text-slate-900">
              {loading ? '—' : branchCount}
            </span>
            {canAccessBranches && (
              <button
                type="button"
                onClick={() => onNavigate('branches')}
                className="text-xs font-medium text-[#0F5132] hover:underline inline-flex items-center gap-1"
              >
                <span>Outlets</span>
                <ArrowRight className="w-3 h-3" />
              </button>
            )}
          </div>
        </div>
      </div>

      {canAccessDeviceRequests && pendingDeviceRequests > 0 && (
        <div className="bg-amber-50 border border-amber-200 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start sm:items-center gap-3">
            <div className="w-9 h-9 rounded-lg bg-amber-100 text-amber-800 flex items-center justify-center shrink-0">
              <Smartphone className="w-4 h-4" />
            </div>
            <div>
              <p className="text-sm font-bold text-amber-950">
                {pendingDeviceRequests} Pending Device Change{' '}
                {pendingDeviceRequests === 1 ? 'Request' : 'Requests'}
              </p>
              <p className="text-xs text-amber-900">
                Employees waiting for device switch approval before signing in on their new
                phone or browser.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('device_requests')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#0F5132] hover:bg-[#15803D] text-white text-xs font-semibold transition-colors whitespace-nowrap self-start sm:self-auto"
          >
            <span>Review Requests</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Today's Activity Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">Today&apos;s Check-In Activity</h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Real-time punch-in and punch-out records across all outlets
            </p>
          </div>
          {canAccessAttendance && (
            <button
              type="button"
              onClick={() => onNavigate('attendance')}
              className="text-xs font-medium text-[#0F5132] hover:underline whitespace-nowrap"
            >
              View All Logs
            </button>
          )}
        </div>

        {loading ? (
          <div className="p-6 space-y-3">
            {[1, 2, 3].map((row) => (
              <div key={row} className="h-10 bg-slate-100 rounded-lg animate-pulse" />
            ))}
          </div>
        ) : todayLogs.length === 0 ? (
          <div className="p-10 text-center">
            <p className="text-sm font-medium text-slate-700">No attendance punches recorded yet today</p>
            <p className="text-xs text-slate-500 mt-1">
              Staff punch-ins from mobile or desktop will appear here automatically.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-500">
                <tr>
                  <th className="text-left font-semibold px-5 py-3">Employee</th>
                  <th className="text-left font-semibold px-5 py-3">Branch</th>
                  <th className="text-left font-semibold px-5 py-3">Punch In</th>
                  <th className="text-left font-semibold px-5 py-3">Punch Out</th>
                  <th className="text-right font-semibold px-5 py-3">Hours</th>
                  <th className="text-left font-semibold px-5 py-3">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {evaluatedTodayLogs.slice(0, 10).map(({ log, evaluated }) => {
                  const statusTone = evaluated.isInvalid
                    ? 'text-red-700'
                    : evaluated.attendanceStatus === 'absent'
                      ? 'text-red-700'
                      : evaluated.attendanceStatus === 'half_day'
                        ? 'text-amber-700'
                        : 'text-emerald-700';

                  return (
                    <tr key={log.id} className="hover:bg-slate-50/80 transition-colors">
                      <td className="px-5 py-3">
                        <p className="font-medium text-slate-900">
                          {log.users?.full_name || 'Employee'}
                        </p>
                        <p className="text-xs text-slate-500 capitalize">
                          {log.users?.role || 'staff'}
                        </p>
                      </td>
                      <td className="px-5 py-3 text-slate-600 text-xs">
                        {(log.branches as Pick<Branch, 'name'> | null)?.name || '—'}
                      </td>
                      <td className="px-5 py-3 font-mono tabular-nums text-xs text-slate-700">
                        {log.punch_in_time
                          ? new Date(log.punch_in_time).toLocaleTimeString('en-IN', {
                              hour: '2-digit',
                              minute: '2-digit',
                            })
                          : '—'}
                      </td>
                      <td className="px-5 py-3 font-mono tabular-nums text-xs text-slate-700">
                        {log.punch_out_time
                          ? new Date(log.punch_out_time).toLocaleTimeString('en-IN', {
                              hour: '2-digit',
                              minute: '2-digit',
                            })
                          : 'Active Shift'}
                      </td>
                      <td className="px-5 py-3 text-right font-mono tabular-nums text-xs text-slate-700">
                        {evaluated.workedMinutes > 0
                          ? formatMinutesAsDuration(evaluated.workedMinutes)
                          : '—'}
                      </td>
                      <td className="px-5 py-3 text-xs font-medium">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className={statusTone}>{evaluated.displayLabel}</span>
                          {evaluated.isLate && (
                            <span className="px-1.5 py-0.5 rounded bg-orange-50 text-orange-700 border border-orange-200 text-[10px] font-semibold">
                              Late{evaluated.lateMinutes > 0 ? ` ${evaluated.lateMinutes}m` : ''}
                            </span>
                          )}
                          {evaluated.isEarly && (
                            <span className="px-1.5 py-0.5 rounded bg-amber-50 text-amber-700 border border-amber-200 text-[10px] font-semibold">
                              Early{evaluated.earlyMinutes > 0 ? ` ${evaluated.earlyMinutes}m` : ''}
                            </span>
                          )}
                          <span className="text-slate-300">·</span>
                          <span className="text-slate-500 capitalize">{log.approval_status}</span>
                        </div>
                        {evaluated.statusReason && (
                          <p className="text-[11px] text-rose-600 font-normal mt-0.5">
                            {evaluated.statusReason}
                          </p>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
