'use client';

import React, { useEffect, useState, useCallback, useMemo } from 'react';
import {
  Search,
  MapPin,
  Check,
  X,
  Camera,
  Calendar,
  AlertCircle,
  CheckCircle2,
  Plus,
  Loader2,
  Clock,
  AlertTriangle,
  ShieldAlert,
  ExternalLink,
  CalendarDays,
} from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { getGoogleMapsUrl } from '@/lib/geo';
import { getTodayLocalDate, getCurrentMonthYear } from '@/lib/payroll';
import AdminStaffCalendarModal, {
  type AdminCalendarStaffTarget,
} from '@/components/AdminStaffCalendarModal';
import {
  DEFAULT_ATTENDANCE_RULES,
  evaluateAttendanceLog,
  formatHoursCompact,
  formatMinutesAsDuration,
  normalizeAttendanceRules,
  type AttendanceRules,
} from '@/lib/attendance-rules';
import type {
  ApprovalStatus,
  AttendanceLog,
  AttendanceStatus,
  Branch,
  StaffShift,
  UserProfile,
} from '@/types/database';

interface AttendancePanelProps {
  canApprove: boolean;
  canEditCalendar?: boolean;
}

export default function AttendancePanel({
  canApprove,
  canEditCalendar,
}: AttendancePanelProps) {
  const allowCalendarEdit = canEditCalendar ?? canApprove;
  const [logs, setLogs] = useState<AttendanceLog[]>([]);
  const [shifts, setShifts] = useState<StaffShift[]>([]);
  const [rules, setRules] = useState<AttendanceRules>(DEFAULT_ATTENDANCE_RULES);
  const [branches, setBranches] = useState<Branch[]>([]);
  const [users, setUsers] = useState<UserProfile[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const [filterMode, setFilterMode] = useState<'date' | 'month'>('month');
  const [selectedDate, setSelectedDate] = useState(getTodayLocalDate());
  const [selectedMonth, setSelectedMonth] = useState(getCurrentMonthYear());
  const [branchFilter, setBranchFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState<'all' | AttendanceStatus>('all');
  const [approvalFilter, setApprovalFilter] = useState<'all' | ApprovalStatus | 'flagged'>('all');
  const [search, setSearch] = useState('');

  const [selfieModalLog, setSelfieModalLog] = useState<AttendanceLog | null>(null);
  const [manualModalOpen, setManualModalOpen] = useState(false);
  const [manualUserId, setManualUserId] = useState('');
  const [manualDate, setManualDate] = useState(getTodayLocalDate());
  const [manualStatus, setManualStatus] = useState<AttendanceStatus>('absent');
  const [savingManual, setSavingManual] = useState(false);
  const [calendarStaff, setCalendarStaff] = useState<{
    staff: AdminCalendarStaffTarget;
    month: string;
  } | null>(null);

  const todayStr = getTodayLocalDate();

  const loadAttendance = useCallback(async () => {
    await Promise.resolve();
    setLoading(true);
    setError(null);
    try {
      let query = supabase
        .from('attendance_logs')
        .select('*, users(id, full_name, emp_code, email, phone, role, branch_id), branches(id, name)')
        .order('date', { ascending: false })
        .order('punch_in_time', { ascending: false });

      let rangeStart = selectedDate;
      let rangeEnd = selectedDate;

      if (filterMode === 'date' && selectedDate) {
        query = query.eq('date', selectedDate);
        rangeStart = selectedDate;
        rangeEnd = selectedDate;
      } else if (filterMode === 'month' && selectedMonth) {
        const [y, m] = selectedMonth.split('-').map(Number);
        const lastDay = new Date(y, m, 0).getDate();
        rangeStart = `${selectedMonth}-01`;
        rangeEnd = `${selectedMonth}-${String(lastDay).padStart(2, '0')}`;
        query = query.gte('date', rangeStart).lte('date', rangeEnd);
      }

      const [logsRes, branchesRes, usersRes, settingsRes, shiftsRes] = await Promise.all([
        query,
        supabase.from('branches').select('*').order('name'),
        supabase.from('users').select('*').eq('is_active', true).order('full_name'),
        supabase.from('app_settings').select('*').eq('id', 1).maybeSingle(),
        supabase
          .from('staff_shifts')
          .select('*')
          .gte('shift_date', rangeStart)
          .lte('shift_date', rangeEnd),
      ]);

      if (logsRes.error) throw logsRes.error;
      if (branchesRes.error) throw branchesRes.error;
      if (usersRes.error) throw usersRes.error;

      setLogs((logsRes.data as AttendanceLog[]) ?? []);
      setBranches((branchesRes.data as Branch[]) ?? []);
      if (!settingsRes.error && settingsRes.data) {
        setRules(normalizeAttendanceRules(settingsRes.data));
      }
      if (!shiftsRes.error) {
        setShifts((shiftsRes.data as StaffShift[]) ?? []);
      }

      const fetchedUsers = (usersRes.data as UserProfile[]) ?? [];
      setUsers(fetchedUsers);
      if (fetchedUsers.length > 0 && !manualUserId) {
        setManualUserId(fetchedUsers[0].id);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load attendance logs.');
    } finally {
      setLoading(false);
    }
  }, [filterMode, selectedDate, selectedMonth, manualUserId]);

  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => {
      if (active) return loadAttendance();
    });
    return () => {
      active = false;
    };
  }, [loadAttendance]);

  const handleApprovalUpdate = async (logId: string, approvalStatus: ApprovalStatus) => {
    if (!canApprove) return;
    setError(null);
    setFeedback(null);
    try {
      const { error: updateErr } = await supabase
        .from('attendance_logs')
        .update({ approval_status: approvalStatus })
        .eq('id', logId);

      if (updateErr) throw updateErr;
      setLogs((prev) =>
        prev.map((l) => (l.id === logId ? { ...l, approval_status: approvalStatus } : l))
      );
      setFeedback(`Attendance log marked as ${approvalStatus}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update approval status.');
    }
  };

  const handleStatusUpdate = async (logId: string, nextStatus: AttendanceStatus) => {
    if (!canApprove) return;
    setError(null);
    const canonical =
      nextStatus === 'invalid' || nextStatus === 'punch_error'
        ? 'invalid'
        : nextStatus === 'half_day'
          ? 'half_day'
          : nextStatus === 'absent'
            ? 'absent'
            : 'present';

    try {
      const { error: updateErr } = await supabase
        .from('attendance_logs')
        .update({
          status: nextStatus,
          attendance_status: canonical,
          status_reason: 'Updated by Admin',
        })
        .eq('id', logId);

      if (updateErr) {
        const msg = updateErr.message.toLowerCase();
        if (
          msg.includes('column') ||
          msg.includes('schema cache') ||
          msg.includes('attendance_logs_status_check')
        ) {
          const fallbackStatus: AttendanceStatus =
            nextStatus === 'invalid' || nextStatus === 'punch_error' ? 'absent' : nextStatus;
          const { error: fallbackErr } = await supabase
            .from('attendance_logs')
            .update({ status: fallbackStatus })
            .eq('id', logId);
          if (fallbackErr) throw fallbackErr;
          setLogs((prev) =>
            prev.map((l) => (l.id === logId ? { ...l, status: fallbackStatus } : l))
          );
          return;
        }
        throw updateErr;
      }

      setLogs((prev) =>
        prev.map((l) =>
          l.id === logId
            ? {
                ...l,
                status: nextStatus,
                attendance_status: canonical,
                status_reason: 'Updated by Admin',
              }
            : l
        )
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update attendance status.');
    }
  };

  const handleCreateManualLog = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canApprove || !manualUserId || !manualDate) return;
    setSavingManual(true);
    setError(null);
    setFeedback(null);

    try {
      const targetUser = users.find((u) => u.id === manualUserId);
      const nowIso = new Date(`${manualDate}T09:00:00`).toISOString();
      const outIso =
        manualStatus === 'present' || manualStatus === 'late'
          ? new Date(
              new Date(`${manualDate}T09:00:00`).getTime() + rules.full_day_hours * 3600000
            ).toISOString()
          : manualStatus === 'half_day'
            ? new Date(
                new Date(`${manualDate}T09:00:00`).getTime() + rules.half_day_hours * 3600000
              ).toISOString()
            : null;

      const canonical =
        manualStatus === 'invalid' || manualStatus === 'punch_error'
          ? 'invalid'
          : manualStatus === 'half_day'
            ? 'half_day'
            : manualStatus === 'absent'
              ? 'absent'
              : 'present';

      const workedMins =
        manualStatus === 'present' || manualStatus === 'late'
          ? Math.round(rules.full_day_hours * 60)
          : manualStatus === 'half_day'
            ? Math.round(rules.half_day_hours * 60)
            : 0;

      const { error: upsertErr } = await supabase.from('attendance_logs').upsert(
        {
          user_id: manualUserId,
          branch_id: targetUser?.branch_id || null,
          date: manualDate,
          punch_in_time: manualStatus === 'absent' || manualStatus === 'invalid' ? null : nowIso,
          punch_out_time: outIso,
          status: manualStatus,
          attendance_status: canonical,
          is_late: manualStatus === 'late',
          worked_minutes: workedMins,
          break_minutes: 0,
          status_reason: 'Updated by Admin',
          approval_status: manualStatus === 'invalid' ? 'rejected' : 'approved',
        },
        { onConflict: 'user_id,date' }
      );

      if (upsertErr) {
        const msg = upsertErr.message.toLowerCase();
        if (
          msg.includes('column') ||
          msg.includes('schema cache') ||
          msg.includes('attendance_logs_status_check')
        ) {
          const fallbackStatus: AttendanceStatus =
            manualStatus === 'invalid' || manualStatus === 'punch_error' ? 'absent' : manualStatus;
          const { error: fallbackErr } = await supabase.from('attendance_logs').upsert(
            {
              user_id: manualUserId,
              branch_id: targetUser?.branch_id || null,
              date: manualDate,
              punch_in_time:
                manualStatus === 'absent' || manualStatus === 'invalid' ? null : nowIso,
              punch_out_time: outIso,
              status: fallbackStatus,
              approval_status: manualStatus === 'invalid' ? 'rejected' : 'approved',
            },
            { onConflict: 'user_id,date' }
          );
          if (fallbackErr) throw fallbackErr;
        } else {
          throw upsertErr;
        }
      }

      setManualModalOpen(false);
      setFeedback(
        `Recorded ${manualStatus.replace('_', ' ')} log for ${targetUser?.full_name || 'employee'}.`
      );
      await loadAttendance();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save manual attendance log.');
    } finally {
      setSavingManual(false);
    }
  };

  const evaluatedLogs = useMemo(
    () =>
      logs.map((log) => ({
        log,
        evaluated: evaluateAttendanceLog(log, shifts, rules, todayStr),
      })),
    [logs, shifts, rules, todayStr]
  );

  const flaggedCount = useMemo(
    () => evaluatedLogs.filter(({ log }) => Boolean(log.is_location_suspicious)).length,
    [evaluatedLogs]
  );

  const filteredLogs = useMemo(
    () =>
      evaluatedLogs.filter(({ log, evaluated }) => {
        const matchesBranch = branchFilter === 'all' || log.branch_id === branchFilter;
        const matchesStatus =
          statusFilter === 'all'
            ? true
            : statusFilter === 'late'
              ? evaluated.isLate
              : statusFilter === 'invalid' || statusFilter === 'punch_error'
                ? evaluated.isInvalid
                : evaluated.attendanceStatus === statusFilter;
        const matchesApproval =
          approvalFilter === 'all'
            ? true
            : approvalFilter === 'flagged'
              ? Boolean(log.is_location_suspicious)
              : log.approval_status === approvalFilter;
        const q = search.trim().toLowerCase();
        const matchesSearch =
          !q ||
          (log.users?.full_name || '').toLowerCase().includes(q) ||
          (log.users?.email || '').toLowerCase().includes(q);
        return matchesBranch && matchesStatus && matchesApproval && matchesSearch;
      }),
    [evaluatedLogs, branchFilter, statusFilter, approvalFilter, search]
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="font-serif text-xl font-bold text-[#F5F5F0]">Attendance Verification Logs</h2>
          <p className="text-sm text-[#9CA3AF] mt-0.5">
            Inspect live GPS punch coordinates, WebRTC selfies, and approve daily shifts
          </p>
          <p className="text-xs text-[#9CA3AF] mt-1 font-mono tabular-nums inline-flex items-center gap-1.5">
            <Clock className="w-3.5 h-3.5 text-[#86EFAC]" />
            <span>
              Active Rules: Full ≥ {formatHoursCompact(rules.full_day_hours)} · Half ≥{' '}
              {formatHoursCompact(rules.half_day_hours)} · Grace {rules.grace_minutes}m
            </span>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto">
          {flaggedCount > 0 && (
            <button
              type="button"
              onClick={() =>
                setApprovalFilter((prev) => (prev === 'flagged' ? 'all' : 'flagged'))
              }
              className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border text-xs font-bold transition-colors whitespace-nowrap ${
                approvalFilter === 'flagged'
                  ? 'bg-[#A31C1B] border-[#A31C1B] text-[#F5F5F0]'
                  : 'bg-[#A31C1B]/20 border-[#A31C1B]/45 text-[#FCA5A5] hover:bg-[#A31C1B]/30'
              }`}
            >
              <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
              <span>
                {flaggedCount} Location Flagged
              </span>
            </button>
          )}

          {canApprove && (
            <button
              type="button"
              onClick={() => setManualModalOpen(true)}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-[#A31C1B] hover:bg-[#B92423] text-[#F5F5F0] text-xs font-semibold transition-colors whitespace-nowrap shrink-0"
            >
              <Plus className="w-4 h-4" />
              <span>Mark Manual / Absent</span>
            </button>
          )}
        </div>
      </div>

      {feedback && (
        <div className="flex items-center gap-2.5 p-3.5 rounded-xl bg-[#0F3322] border border-[#4D7C3E]/40 text-sm text-[#86EFAC]">
          <CheckCircle2 className="w-4 h-4 shrink-0 text-[#6EE7B7]" />
          <span>{feedback}</span>
        </div>
      )}

      {error && (
        <div className="flex items-center gap-2.5 p-3.5 rounded-xl bg-[#A31C1B]/20 border border-[#A31C1B]/45 text-sm text-[#FCA5A5]">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Filter Bar */}
      <div className="bg-[#171717] border border-white/[0.08] shadow-[0_10px_28px_rgba(0,0,0,0.4)] rounded-xl p-4 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-5 gap-3">
        <div className="relative">
          <Search className="w-4 h-4 text-[#9CA3AF] absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search employee..."
            className="w-full pl-9 pr-3 py-2 text-xs bg-[#0D1410] border border-[#F5F5F0]/14 text-[#F5F5F0] placeholder:text-[#6B7280] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#4D7C3E]/30 focus:border-[#4D7C3E]"
          />
        </div>

        <div className="flex items-center gap-1.5">
          <select
            value={filterMode}
            onChange={(e) => setFilterMode(e.target.value as 'date' | 'month')}
            className="px-2.5 py-2 text-xs bg-[#0D1410] border border-[#F5F5F0]/14 text-[#F5F5F0] rounded-lg focus:outline-none focus:border-[#4D7C3E]"
          >
            <option value="month" className="bg-[#171717] text-[#F5F5F0]">Month</option>
            <option value="date" className="bg-[#171717] text-[#F5F5F0]">Day</option>
          </select>
          {filterMode === 'month' ? (
            <input
              type="month"
              value={selectedMonth}
              onChange={(e) => setSelectedMonth(e.target.value)}
              className="flex-1 px-2.5 py-2 text-xs font-mono bg-[#0D1410] border border-[#F5F5F0]/14 text-[#F5F5F0] rounded-lg focus:outline-none focus:border-[#4D7C3E]"
            />
          ) : (
            <input
              type="date"
              value={selectedDate}
              onChange={(e) => setSelectedDate(e.target.value)}
              className="flex-1 px-2.5 py-2 text-xs font-mono bg-[#0D1410] border border-[#F5F5F0]/14 text-[#F5F5F0] rounded-lg focus:outline-none focus:border-[#4D7C3E]"
            />
          )}
        </div>

        <select
          value={branchFilter}
          onChange={(e) => setBranchFilter(e.target.value)}
          className="px-3 py-2 text-xs bg-[#0D1410] border border-[#F5F5F0]/14 text-[#F5F5F0] rounded-lg focus:outline-none focus:border-[#4D7C3E]"
        >
          <option value="all" className="bg-[#171717] text-[#F5F5F0]">All Branches</option>
          {branches.map((b) => (
            <option key={b.id} value={b.id} className="bg-[#171717] text-[#F5F5F0]">
              {b.name}
            </option>
          ))}
        </select>

        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value as 'all' | AttendanceStatus)}
          className="px-3 py-2 text-xs bg-[#0D1410] border border-[#F5F5F0]/14 text-[#F5F5F0] rounded-lg focus:outline-none focus:border-[#4D7C3E]"
        >
          <option value="all" className="bg-[#171717] text-[#F5F5F0]">All Statuses</option>
          <option value="present" className="bg-[#171717] text-[#F5F5F0]">Full Day (Present)</option>
          <option value="half_day" className="bg-[#171717] text-[#F5F5F0]">Half-Day</option>
          <option value="late" className="bg-[#171717] text-[#F5F5F0]">Late Marker</option>
          <option value="invalid" className="bg-[#171717] text-[#F5F5F0]">Invalid / Incomplete</option>
          <option value="absent" className="bg-[#171717] text-[#F5F5F0]">Absent</option>
        </select>

        <select
          value={approvalFilter}
          onChange={(e) =>
            setApprovalFilter(e.target.value as 'all' | ApprovalStatus | 'flagged')
          }
          className="px-3 py-2 text-xs bg-[#0D1410] border border-[#F5F5F0]/14 text-[#F5F5F0] rounded-lg focus:outline-none focus:border-[#4D7C3E]"
        >
          <option value="all" className="bg-[#171717] text-[#F5F5F0]">All Approvals</option>
          <option value="pending" className="bg-[#171717] text-[#F5F5F0]">Pending Review</option>
          <option value="approved" className="bg-[#171717] text-[#F5F5F0]">Approved</option>
          <option value="rejected" className="bg-[#171717] text-[#F5F5F0]">Rejected</option>
          <option value="flagged" className="bg-[#171717] text-[#F5F5F0]">Location Flagged</option>
        </select>
      </div>

      {/* Logs Table */}
      <div className="bg-[#171717] border border-white/[0.08] shadow-[0_10px_28px_rgba(0,0,0,0.4)] rounded-xl overflow-hidden">
        {loading ? (
          <div className="p-6 space-y-3">
            {[1, 2, 3, 4].map((r) => (
              <div key={r} className="h-12 bg-white/[0.05] rounded-lg animate-pulse" />
            ))}
          </div>
        ) : filteredLogs.length === 0 ? (
          <div className="p-12 text-center">
            <Calendar className="w-8 h-8 text-[#6B7280] mx-auto mb-2.5" />
            <p className="text-sm font-medium text-[#D1D5DB]">No attendance logs found</p>
            <p className="text-xs text-[#9CA3AF] mt-1">
              Try selecting another month, day, or branch filter.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-[#0D1410] border-b border-white/[0.08] text-xs text-[#9CA3AF]">
                <tr>
                  <th className="text-left font-semibold px-4 py-3">Employee</th>
                  <th className="text-left font-semibold px-4 py-3">Date</th>
                  <th className="text-left font-semibold px-4 py-3">In / Out</th>
                  <th className="text-left font-semibold px-4 py-3">Selfie &amp; Map</th>
                  <th className="text-left font-semibold px-4 py-3">Status</th>
                  <th className="text-left font-semibold px-4 py-3">Approval</th>
                  {canApprove && (
                    <th className="text-right font-semibold px-4 py-3">Review Actions</th>
                  )}
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.06]">
                {filteredLogs.map(({ log, evaluated }) => {
                  const hasSelfie = Boolean(log.punch_in_selfie_url || log.punch_out_selfie_url);
                  const hasCoords =
                    log.punch_in_lat !== null && log.punch_in_lng !== null;
                  const selectValue: AttendanceStatus = evaluated.isInvalid
                    ? 'invalid'
                    : log.status === 'late' && evaluated.attendanceStatus === 'present'
                      ? 'late'
                      : evaluated.attendanceStatus;

                  const isLocationFlagged = Boolean(log.is_location_suspicious);

                  return (
                    <tr
                      key={log.id}
                      className={`transition-colors ${
                        isLocationFlagged
                          ? 'bg-[#A31C1B]/12 hover:bg-[#A31C1B]/20'
                          : 'hover:bg-white/[0.03]'
                      }`}
                    >
                      <td className="px-4 py-3">
                        <button
                          type="button"
                          onClick={() =>
                            setCalendarStaff({
                              staff: {
                                id: log.user_id,
                                full_name: log.users?.full_name || 'Employee',
                                emp_code: log.users?.emp_code ?? null,
                                branch_id: log.users?.branch_id ?? log.branch_id ?? null,
                                branch_name: log.branches?.name ?? null,
                                role: log.users?.role,
                                email: log.users?.email,
                                branches: log.branches ?? null,
                              },
                              month: filterMode === 'month' ? selectedMonth : log.date.slice(0, 7),
                            })
                          }
                          title="Open monthly attendance calendar"
                          className="group text-left"
                        >
                          <p className="font-semibold text-[#F5F5F0] group-hover:text-[#86EFAC] inline-flex items-center gap-1.5 transition-colors">
                            <span>{log.users?.full_name || 'Employee'}</span>
                            <CalendarDays className="w-3.5 h-3.5 text-[#9CA3AF] group-hover:text-[#86EFAC] shrink-0" />
                          </p>
                          <p className="text-xs text-[#9CA3AF]">
                            {log.branches?.name || 'No branch'}
                          </p>
                        </button>
                      </td>
                      <td className="px-4 py-3 font-mono tabular-nums text-xs text-[#D1D5DB] whitespace-nowrap">
                        {log.date}
                      </td>
                      <td className="px-4 py-3 font-mono tabular-nums text-xs text-[#D1D5DB] whitespace-nowrap">
                        <div>
                          {log.punch_in_time
                            ? new Date(log.punch_in_time).toLocaleTimeString('en-IN', {
                                hour: '2-digit',
                                minute: '2-digit',
                              })
                            : '—'}{' '}
                          →{' '}
                          {log.punch_out_time
                            ? new Date(log.punch_out_time).toLocaleTimeString('en-IN', {
                                hour: '2-digit',
                                minute: '2-digit',
                              })
                            : evaluated.isMissingPunchOut
                              ? 'Missing'
                              : 'Active'}
                        </div>
                        {evaluated.workedMinutes > 0 && (
                          <div className="text-[11px] text-[#9CA3AF] mt-0.5">
                            {formatMinutesAsDuration(evaluated.workedMinutes)}
                            {evaluated.breakMinutes > 0
                              ? ` (−${evaluated.breakMinutes}m break)`
                              : ''}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        <div className="space-y-1.5">
                          <div className="flex flex-wrap items-center gap-2">
                            {hasSelfie ? (
                              <button
                                type="button"
                                onClick={() => setSelfieModalLog(log)}
                                className="inline-flex items-center gap-1.5 text-xs font-medium text-[#D1D5DB] hover:text-[#86EFAC] transition-colors whitespace-nowrap"
                              >
                                {log.punch_in_selfie_url ? (
                                  // eslint-disable-next-line @next/next/no-img-element
                                  <img
                                    src={log.punch_in_selfie_url}
                                    alt="Selfie thumbnail"
                                    className="w-7 h-7 rounded-md object-cover border border-white/[0.12]"
                                    referrerPolicy="no-referrer"
                                  />
                                ) : (
                                  <Camera className="w-4 h-4" />
                                )}
                                <span>View Selfie</span>
                              </button>
                            ) : (
                              <span className="text-xs text-[#6B7280]">No selfie</span>
                            )}

                            {hasCoords && (
                              <>
                                <span className="text-white/25">·</span>
                                <a
                                  href={getGoogleMapsUrl(log.punch_in_lat!, log.punch_in_lng!)}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex items-center gap-1 text-xs font-medium text-[#86EFAC] hover:underline whitespace-nowrap"
                                >
                                  <MapPin className="w-3.5 h-3.5" />
                                  <span>
                                    View on Map
                                    {typeof log.punch_in_accuracy === 'number' &&
                                    Number.isFinite(log.punch_in_accuracy)
                                      ? ` (±${Math.round(log.punch_in_accuracy)}m)`
                                      : ''}
                                  </span>
                                </a>
                              </>
                            )}
                          </div>

                          {isLocationFlagged && (
                            <div className="space-y-0.5">
                              <button
                                type="button"
                                onClick={() => setSelfieModalLog(log)}
                                title={
                                  log.suspicious_reason ||
                                  'Suspicious GPS / travel anomaly detected'
                                }
                                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#A31C1B]/25 border border-[#A31C1B]/45 text-[11px] font-bold text-[#FCA5A5] hover:bg-[#A31C1B]/35 transition-colors whitespace-nowrap"
                              >
                                <ShieldAlert className="w-3 h-3 shrink-0" />
                                <span>Location Flagged</span>
                              </button>
                              {log.suspicious_reason && (
                                <p className="text-[11px] text-[#FCA5A5] leading-snug max-w-[260px]">
                                  {log.suspicious_reason}
                                </p>
                              )}
                            </div>
                          )}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-xs">
                        <div className="space-y-1">
                          {canApprove ? (
                            <select
                              value={selectValue}
                              onChange={(e) =>
                                handleStatusUpdate(log.id, e.target.value as AttendanceStatus)
                              }
                              className={`px-2 py-1 text-xs font-medium border rounded-md bg-[#0D1410] ${
                                evaluated.isInvalid
                                  ? 'border-[#A31C1B]/55 text-[#FCA5A5]'
                                  : evaluated.attendanceStatus === 'half_day'
                                    ? 'border-amber-500/45 text-amber-300'
                                    : evaluated.attendanceStatus === 'absent'
                                      ? 'border-[#A31C1B]/45 text-[#FCA5A5]'
                                      : 'border-[#F5F5F0]/14 text-[#F5F5F0]'
                              }`}
                            >
                              <option value="present" className="bg-[#171717] text-[#F5F5F0]">Full Day (Present)</option>
                              <option value="half_day" className="bg-[#171717] text-[#F5F5F0]">Half-Day</option>
                              <option value="invalid" className="bg-[#171717] text-[#F5F5F0]">Invalid / Incomplete</option>
                              <option value="absent" className="bg-[#171717] text-[#F5F5F0]">Absent</option>
                              {selectValue === 'late' && <option value="late" className="bg-[#171717] text-[#F5F5F0]">Full Day (Late)</option>}
                            </select>
                          ) : (
                            <span
                              className={`font-semibold ${
                                evaluated.isInvalid
                                  ? 'text-[#FCA5A5]'
                                  : evaluated.attendanceStatus === 'half_day'
                                    ? 'text-amber-300'
                                    : evaluated.attendanceStatus === 'absent'
                                      ? 'text-[#FCA5A5]'
                                      : 'text-[#6EE7B7]'
                              }`}
                            >
                              {evaluated.displayLabel}
                            </span>
                          )}

                          {(evaluated.isLate || evaluated.isEarly) && (
                            <div className="flex flex-wrap items-center gap-1">
                              {evaluated.isLate && (
                                <span className="inline-flex items-center px-1.5 py-0.5 rounded bg-orange-950/75 border border-orange-500/35 text-[10px] font-semibold text-orange-300">
                                  Late{evaluated.lateMinutes > 0 ? ` (${evaluated.lateMinutes}m)` : ''}
                                </span>
                              )}
                              {evaluated.isEarly && (
                                <span className="inline-flex items-center px-1.5 py-0.5 rounded bg-amber-950/75 border border-amber-500/35 text-[10px] font-semibold text-amber-300">
                                  Early{evaluated.earlyMinutes > 0 ? ` (${evaluated.earlyMinutes}m)` : ''}
                                </span>
                              )}
                            </div>
                          )}

                          {evaluated.statusReason && (
                            <p className="inline-flex items-center gap-1 text-[11px] text-[#FCA5A5]">
                              <AlertTriangle className="w-3 h-3 shrink-0" />
                              <span>{evaluated.statusReason}</span>
                            </p>
                          )}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-xs font-medium capitalize">
                        <span
                          className={
                            log.approval_status === 'approved'
                              ? 'text-[#6EE7B7]'
                              : log.approval_status === 'rejected'
                                ? 'text-[#FCA5A5]'
                                : 'text-amber-300'
                          }
                        >
                          {log.approval_status}
                        </span>
                      </td>
                      {canApprove && (
                        <td className="px-4 py-3 text-right">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => handleApprovalUpdate(log.id, 'approved')}
                              disabled={log.approval_status === 'approved'}
                              title="Approve"
                              className="p-1.5 rounded-lg border border-white/[0.08] text-[#6EE7B7] hover:bg-[#0F3322] disabled:opacity-40 transition-colors"
                            >
                              <Check className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleApprovalUpdate(log.id, 'rejected')}
                              disabled={log.approval_status === 'rejected'}
                              title="Reject"
                              className="p-1.5 rounded-lg border border-white/[0.08] text-[#FCA5A5] hover:bg-[#A31C1B]/25 disabled:opacity-40 transition-colors"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Selfie & GPS Inspection Modal */}
      {selfieModalLog && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4 overflow-y-auto"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-[#171717] border border-white/[0.08] rounded-xl w-full max-w-2xl shadow-[0_12px_36px_rgba(0,0,0,0.6)] overflow-hidden">
            <div className="flex items-start justify-between gap-4 px-6 py-4 border-b border-white/[0.08]">
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="font-serif text-base font-semibold text-[#F5F5F0]">
                    Selfie &amp; Location Inspection — {selfieModalLog.users?.full_name}
                  </h3>
                  {selfieModalLog.is_location_suspicious && (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#A31C1B]/25 border border-[#A31C1B]/45 text-[11px] font-bold text-[#FCA5A5]">
                      <ShieldAlert className="w-3 h-3 shrink-0" />
                      <span>Location Flagged</span>
                    </span>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[#9CA3AF] font-mono tabular-nums">
                  <span>Date: {selfieModalLog.date}</span>
                  {selfieModalLog.punch_in_lat !== null && selfieModalLog.punch_in_lng !== null && (
                    <>
                      <span>·</span>
                      <span>
                        GPS: {selfieModalLog.punch_in_lat.toFixed(6)},{' '}
                        {selfieModalLog.punch_in_lng.toFixed(6)}
                        {typeof selfieModalLog.punch_in_accuracy === 'number' &&
                        Number.isFinite(selfieModalLog.punch_in_accuracy)
                          ? ` (±${Math.round(selfieModalLog.punch_in_accuracy)}m)`
                          : ''}
                      </span>
                      <a
                        href={getGoogleMapsUrl(
                          selfieModalLog.punch_in_lat,
                          selfieModalLog.punch_in_lng
                        )}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 font-sans font-semibold text-[#86EFAC] hover:underline"
                      >
                        <span>Open Map</span>
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    </>
                  )}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSelfieModalLog(null)}
                className="p-2 rounded-lg text-[#9CA3AF] hover:bg-white/[0.08] hover:text-[#F5F5F0] shrink-0"
                aria-label="Close selfie preview"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {selfieModalLog.is_location_suspicious && (
              <div className="mx-6 mt-5 flex items-start gap-2.5 p-3.5 rounded-xl bg-[#A31C1B]/20 border border-[#A31C1B]/45 text-xs text-[#FCA5A5]">
                <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5 text-[#FCA5A5]" />
                <div>
                  <p className="font-bold text-[#F5F5F0]">Location Flagged for Review</p>
                  <p className="mt-0.5 leading-relaxed">
                    {selfieModalLog.suspicious_reason ||
                      'GPS accuracy or travel speed anomaly detected during punch verification.'}
                  </p>
                </div>
              </div>
            )}

            <div className="p-6 grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-2">
                <p className="text-xs font-semibold text-[#D1D5DB]">Punch-In Selfie</p>
                {selfieModalLog.punch_in_selfie_url ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={selfieModalLog.punch_in_selfie_url}
                    alt="Punch in selfie"
                    className="w-full aspect-square object-cover rounded-xl border border-white/[0.08] bg-[#0D1410]"
                    referrerPolicy="no-referrer"
                  />
                ) : (
                  <div className="w-full aspect-square rounded-xl border border-white/[0.08] bg-[#0D1410] flex items-center justify-center text-xs text-[#6B7280]">
                    No punch-in selfie
                  </div>
                )}
              </div>

              <div className="space-y-2">
                <p className="text-xs font-semibold text-[#D1D5DB]">Punch-Out Selfie</p>
                {selfieModalLog.punch_out_selfie_url ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={selfieModalLog.punch_out_selfie_url}
                    alt="Punch out selfie"
                    className="w-full aspect-square object-cover rounded-xl border border-white/[0.08] bg-[#0D1410]"
                    referrerPolicy="no-referrer"
                  />
                ) : (
                  <div className="w-full aspect-square rounded-xl border border-white/[0.08] bg-[#0D1410] flex items-center justify-center text-xs text-[#6B7280]">
                    No punch-out selfie recorded
                  </div>
                )}
              </div>
            </div>

            {canApprove && (
              <div className="px-6 py-3.5 border-t border-white/[0.08] bg-[#0D1410] flex items-center justify-between gap-3">
                <span className="text-xs text-[#9CA3AF] capitalize">
                  Approval Status:{' '}
                  <strong className="text-[#F5F5F0]">{selfieModalLog.approval_status}</strong>
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={selfieModalLog.approval_status === 'rejected'}
                    onClick={async () => {
                      await handleApprovalUpdate(selfieModalLog.id, 'rejected');
                      setSelfieModalLog((prev) =>
                        prev ? { ...prev, approval_status: 'rejected' } : null
                      );
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#A31C1B]/45 bg-[#A31C1B]/20 hover:bg-[#A31C1B]/35 disabled:opacity-40 text-[#FCA5A5] text-xs font-semibold transition-colors"
                  >
                    <X className="w-3.5 h-3.5" />
                    <span>Reject</span>
                  </button>
                  <button
                    type="button"
                    disabled={selfieModalLog.approval_status === 'approved'}
                    onClick={async () => {
                      await handleApprovalUpdate(selfieModalLog.id, 'approved');
                      setSelfieModalLog((prev) =>
                        prev ? { ...prev, approval_status: 'approved' } : null
                      );
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#1F5E3B] hover:bg-[#277349] disabled:opacity-40 text-[#F5F5F0] text-xs font-semibold transition-colors"
                  >
                    <Check className="w-3.5 h-3.5" />
                    <span>Approve</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Manual / Absent Modal */}
      {manualModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-[#171717] border border-white/[0.08] rounded-xl w-full max-w-md shadow-[0_12px_36px_rgba(0,0,0,0.6)]">
            <div className="flex items-center justify-between px-6 py-4 border-b border-white/[0.08]">
              <h3 className="font-serif text-base font-semibold text-[#F5F5F0]">Record Manual Attendance</h3>
              <button
                type="button"
                onClick={() => setManualModalOpen(false)}
                className="p-2 rounded-lg text-[#9CA3AF] hover:bg-white/[0.08] hover:text-[#F5F5F0]"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleCreateManualLog} className="p-6 space-y-4">
              <div>
                <label className="block text-xs font-semibold text-[#D1D5DB] mb-1">
                  Employee
                </label>
                <select
                  required
                  value={manualUserId}
                  onChange={(e) => setManualUserId(e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-[#0D1410] border border-[#F5F5F0]/14 text-[#F5F5F0] rounded-lg focus:outline-none focus:border-[#4D7C3E]"
                >
                  {users.map((u) => (
                    <option key={u.id} value={u.id} className="bg-[#171717] text-[#F5F5F0]">
                      {u.full_name} ({u.role})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#D1D5DB] mb-1">Date</label>
                <input
                  type="date"
                  required
                  value={manualDate}
                  onChange={(e) => setManualDate(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono bg-[#0D1410] border border-[#F5F5F0]/14 text-[#F5F5F0] rounded-lg focus:outline-none focus:border-[#4D7C3E]"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#D1D5DB] mb-1">
                  Attendance Status
                </label>
                <select
                  value={manualStatus}
                  onChange={(e) => setManualStatus(e.target.value as AttendanceStatus)}
                  className="w-full px-3 py-2 text-sm bg-[#0D1410] border border-[#F5F5F0]/14 text-[#F5F5F0] rounded-lg focus:outline-none focus:border-[#4D7C3E]"
                >
                  <option value="absent" className="bg-[#171717] text-[#F5F5F0]">Absent</option>
                  <option value="present" className="bg-[#171717] text-[#F5F5F0]">Present (Full Day)</option>
                  <option value="half_day" className="bg-[#171717] text-[#F5F5F0]">Half-Day</option>
                  <option value="late" className="bg-[#171717] text-[#F5F5F0]">Late</option>
                  <option value="invalid" className="bg-[#171717] text-[#F5F5F0]">Invalid / Incomplete</option>
                </select>
              </div>
              <div className="pt-3 border-t border-white/[0.08] flex justify-end gap-3">
                <button
                  type="button"
                  onClick={() => setManualModalOpen(false)}
                  className="px-4 py-2 text-xs font-medium rounded-lg border border-white/[0.08] bg-white/[0.05] text-[#D1D5DB] hover:bg-white/[0.1]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingManual}
                  className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-lg bg-[#A31C1B] hover:bg-[#B92423] text-[#F5F5F0]"
                >
                  {savingManual && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>Save Entry</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
      <AdminStaffCalendarModal
        open={Boolean(calendarStaff)}
        staff={calendarStaff?.staff ?? null}
        initialMonth={calendarStaff?.month}
        canEdit={allowCalendarEdit}
        onClose={() => setCalendarStaff(null)}
        onAttendanceSaved={() => void loadAttendance()}
      />
    </div>
  );
}
