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
  evaluateDailyAttendanceLogs,
  formatHoursCompact,
  formatMinutesAsDuration,
  getLogShiftSlot,
  getPendingReviewReason,
  isAutoApprovedAttendanceLog,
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
  const [approvalFilter, setApprovalFilter] = useState<
    'all' | ApprovalStatus | 'auto_approved' | 'flagged'
  >('all');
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

      const { data: existingSlotRows } = await supabase
        .from('attendance_logs')
        .select('id, shift_slot')
        .eq('user_id', manualUserId)
        .eq('date', manualDate)
        .order('shift_slot', { ascending: true })
        .limit(1);

      const existingRowId =
        existingSlotRows && existingSlotRows.length > 0 ? existingSlotRows[0].id : null;

      const manualPayload = {
        user_id: manualUserId,
        branch_id: targetUser?.branch_id || null,
        date: manualDate,
        shift_slot: 1,
        punch_in_time: manualStatus === 'absent' || manualStatus === 'invalid' ? null : nowIso,
        punch_out_time: outIso,
        status: manualStatus,
        attendance_status: canonical,
        is_late: manualStatus === 'late',
        worked_minutes: workedMins,
        break_minutes: 0,
        status_reason: 'Updated by Admin',
        approval_status: manualStatus === 'invalid' ? 'rejected' : 'approved',
      };

      const { error: upsertErr } = existingRowId
        ? await supabase.from('attendance_logs').update(manualPayload).eq('id', existingRowId)
        : await supabase.from('attendance_logs').insert(manualPayload);

      if (upsertErr) {
        const msg = upsertErr.message.toLowerCase();
        if (
          msg.includes('column') ||
          msg.includes('schema cache') ||
          msg.includes('attendance_logs_status_check')
        ) {
          const fallbackStatus: AttendanceStatus =
            manualStatus === 'invalid' || manualStatus === 'punch_error' ? 'absent' : manualStatus;
          const fallbackPayload = {
            user_id: manualUserId,
            branch_id: targetUser?.branch_id || null,
            date: manualDate,
            punch_in_time:
              manualStatus === 'absent' || manualStatus === 'invalid' ? null : nowIso,
            punch_out_time: outIso,
            status: fallbackStatus,
            approval_status: manualStatus === 'invalid' ? 'rejected' : 'approved',
          };
          const { error: fallbackErr } = existingRowId
            ? await supabase
                .from('attendance_logs')
                .update(fallbackPayload)
                .eq('id', existingRowId)
            : await supabase.from('attendance_logs').insert(fallbackPayload);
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

  const evaluatedLogs = useMemo(() => {
    const groupedByUserDate = new Map<string, AttendanceLog[]>();
    for (const log of logs) {
      const key = `${log.user_id}__${log.date}`;
      const existing = groupedByUserDate.get(key);
      if (existing) {
        existing.push(log);
      } else {
        groupedByUserDate.set(key, [log]);
      }
    }

    const dailyMap = new Map<
      string,
      { dayEvaluated: ReturnType<typeof evaluateDailyAttendanceLogs>; count: number }
    >();
    groupedByUserDate.forEach((group, key) => {
      dailyMap.set(key, {
        dayEvaluated: evaluateDailyAttendanceLogs(group, shifts, rules, todayStr),
        count: group.length,
      });
    });

    return logs.map((log) => {
      const evaluated = evaluateAttendanceLog(log, shifts, rules, todayStr);
      const dayEntry = dailyMap.get(`${log.user_id}__${log.date}`);
      const dayEvaluated = dayEntry?.dayEvaluated ?? evaluated;
      const dayLogCount = dayEntry?.count ?? 1;
      const isAutoApproved = isAutoApprovedAttendanceLog(
        log,
        dayEvaluated.workedMinutes,
        rules
      );
      const pendingReason =
        log.approval_status === 'pending'
          ? getPendingReviewReason(log, dayEvaluated, rules)
          : null;

      return {
        log,
        evaluated,
        dayEvaluated,
        dayLogCount,
        isAutoApproved,
        pendingReason,
      };
    });
  }, [logs, shifts, rules, todayStr]);

  const pendingCount = useMemo(
    () => evaluatedLogs.filter(({ log }) => log.approval_status === 'pending').length,
    [evaluatedLogs]
  );

  const autoApprovedCount = useMemo(
    () => evaluatedLogs.filter(({ isAutoApproved }) => isAutoApproved).length,
    [evaluatedLogs]
  );

  const flaggedCount = useMemo(
    () => evaluatedLogs.filter(({ log }) => Boolean(log.is_location_suspicious)).length,
    [evaluatedLogs]
  );

  const filteredLogs = useMemo(() => {
    const matched = evaluatedLogs.filter(({ log, evaluated, dayEvaluated, isAutoApproved }) => {
      const matchesBranch = branchFilter === 'all' || log.branch_id === branchFilter;
      const matchesStatus =
        statusFilter === 'all'
          ? true
          : statusFilter === 'late'
            ? evaluated.isLate || dayEvaluated.isLate
            : statusFilter === 'invalid' || statusFilter === 'punch_error'
              ? dayEvaluated.isInvalid
              : dayEvaluated.attendanceStatus === statusFilter;
      const matchesApproval =
        approvalFilter === 'all'
          ? true
          : approvalFilter === 'flagged'
            ? Boolean(log.is_location_suspicious)
            : approvalFilter === 'auto_approved'
              ? isAutoApproved
              : log.approval_status === approvalFilter;
      const q = search.trim().toLowerCase();
      const matchesSearch =
        !q ||
        (log.users?.full_name || '').toLowerCase().includes(q) ||
        (log.users?.email || '').toLowerCase().includes(q);
      return matchesBranch && matchesStatus && matchesApproval && matchesSearch;
    });

    // Always float Pending exceptions (location-flagged, short hours, incomplete punches) to the top
    const getPriority = (item: (typeof matched)[number]): number => {
      if (item.log.approval_status === 'pending') {
        if (item.log.is_location_suspicious) return 0;
        if (!item.dayEvaluated.isActiveShift) return 1;
        return 2;
      }
      return 3;
    };

    return [...matched].sort((a, b) => {
      const pDiff = getPriority(a) - getPriority(b);
      if (pDiff !== 0) return pDiff;
      if (a.log.date !== b.log.date) return b.log.date.localeCompare(a.log.date);
      const slotDiff = getLogShiftSlot(a.log) - getLogShiftSlot(b.log);
      if (slotDiff !== 0) return slotDiff;
      const aTime = a.log.punch_in_time ? new Date(a.log.punch_in_time).getTime() : 0;
      const bTime = b.log.punch_in_time ? new Date(b.log.punch_in_time).getTime() : 0;
      return bTime - aTime;
    });
  }, [evaluatedLogs, branchFilter, statusFilter, approvalFilter, search]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="font-serif text-xl font-bold text-slate-900">Attendance Verification Logs</h2>
          <p className="text-sm text-slate-600 mt-0.5">
            Inspect live GPS punch coordinates, WebRTC selfies, and approve daily shifts
          </p>
          <p className="text-xs text-slate-600 mt-1 font-mono tabular-nums inline-flex items-center gap-1.5">
            <Clock className="w-3.5 h-3.5 text-[#15803D]" />
            <span>
              Active Rules: Full ≥ {formatHoursCompact(rules.full_day_hours)} · Half ≥{' '}
              {formatHoursCompact(rules.half_day_hours)} · Grace {rules.grace_minutes}m
            </span>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto">
          <button
            type="button"
            onClick={() =>
              setApprovalFilter((prev) => (prev === 'pending' ? 'all' : 'pending'))
            }
            className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border text-xs font-bold transition-colors whitespace-nowrap ${
              approvalFilter === 'pending'
                ? 'bg-amber-600 border-amber-600 text-white'
                : pendingCount > 0
                  ? 'bg-amber-50 border-amber-300 text-amber-900 hover:bg-amber-100'
                  : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
            }`}
          >
            <Clock className="w-3.5 h-3.5 shrink-0" />
            <span>{pendingCount} Pending Review</span>
          </button>

          {autoApprovedCount > 0 && (
            <button
              type="button"
              onClick={() =>
                setApprovalFilter((prev) => (prev === 'auto_approved' ? 'all' : 'auto_approved'))
              }
              className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border text-xs font-bold transition-colors whitespace-nowrap ${
                approvalFilter === 'auto_approved'
                  ? 'bg-[#15803D] border-[#15803D] text-white'
                  : 'bg-emerald-50 border-emerald-200 text-[#15803D] hover:bg-emerald-100'
              }`}
            >
              <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
              <span>{autoApprovedCount} Auto-Approved</span>
            </button>
          )}

          {flaggedCount > 0 && (
            <button
              type="button"
              onClick={() =>
                setApprovalFilter((prev) => (prev === 'flagged' ? 'all' : 'flagged'))
              }
              className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border text-xs font-bold transition-colors whitespace-nowrap ${
                approvalFilter === 'flagged'
                  ? 'bg-[#A31C1B] border-[#A31C1B] text-white'
                  : 'bg-red-50 border-red-200 text-[#A31C1B] hover:bg-red-100'
              }`}
            >
              <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
              <span>{flaggedCount} Location Flagged</span>
            </button>
          )}

          {canApprove && (
            <button
              type="button"
              onClick={() => setManualModalOpen(true)}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-[#A31C1B] hover:bg-[#B92423] text-white text-xs font-semibold transition-colors whitespace-nowrap shrink-0 shadow-xs"
            >
              <Plus className="w-4 h-4" />
              <span>Mark Manual / Absent</span>
            </button>
          )}
        </div>
      </div>

      {feedback && (
        <div className="flex items-center gap-2.5 p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-sm text-[#15803D]">
          <CheckCircle2 className="w-4 h-4 shrink-0 text-[#15803D]" />
          <span>{feedback}</span>
        </div>
      )}

      {error && (
        <div className="flex items-center gap-2.5 p-3.5 rounded-xl bg-red-50 border border-red-200 text-sm text-[#A31C1B]">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Filter Bar */}
      <div className="bg-white border border-slate-200 shadow-xs rounded-xl p-4 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-5 gap-3">
        <div className="relative">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search employee..."
            className="w-full pl-9 pr-3 py-2 text-xs bg-white border border-slate-300 text-slate-900 placeholder:text-slate-400 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0E68B3]/20 focus:border-[#0E68B3]"
          />
        </div>

        <div className="flex items-center gap-1.5">
          <select
            value={filterMode}
            onChange={(e) => setFilterMode(e.target.value as 'date' | 'month')}
            className="px-2.5 py-2 text-xs bg-white border border-slate-300 text-slate-900 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0E68B3]/20 focus:border-[#0E68B3]"
          >
            <option value="month">Month</option>
            <option value="date">Day</option>
          </select>
          {filterMode === 'month' ? (
            <input
              type="month"
              value={selectedMonth}
              onChange={(e) => setSelectedMonth(e.target.value)}
              className="flex-1 px-2.5 py-2 text-xs font-mono bg-white border border-slate-300 text-slate-900 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0E68B3]/20 focus:border-[#0E68B3]"
            />
          ) : (
            <input
              type="date"
              value={selectedDate}
              onChange={(e) => setSelectedDate(e.target.value)}
              className="flex-1 px-2.5 py-2 text-xs font-mono bg-white border border-slate-300 text-slate-900 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0E68B3]/20 focus:border-[#0E68B3]"
            />
          )}
        </div>

        <select
          value={branchFilter}
          onChange={(e) => setBranchFilter(e.target.value)}
          className="px-3 py-2 text-xs bg-white border border-slate-300 text-slate-900 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0E68B3]/20 focus:border-[#0E68B3]"
        >
          <option value="all">All Branches</option>
          {branches.map((b) => (
            <option key={b.id} value={b.id}>
              {b.name}
            </option>
          ))}
        </select>

        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value as 'all' | AttendanceStatus)}
          className="px-3 py-2 text-xs bg-white border border-slate-300 text-slate-900 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0E68B3]/20 focus:border-[#0E68B3]"
        >
          <option value="all">All Statuses</option>
          <option value="present">Full Day (Present)</option>
          <option value="half_day">Half-Day</option>
          <option value="late">Late Marker</option>
          <option value="invalid">Invalid / Incomplete</option>
          <option value="absent">Absent</option>
        </select>

        <select
          value={approvalFilter}
          onChange={(e) =>
            setApprovalFilter(
              e.target.value as 'all' | ApprovalStatus | 'auto_approved' | 'flagged'
            )
          }
          className="px-3 py-2 text-xs bg-white border border-slate-300 text-slate-900 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0E68B3]/20 focus:border-[#0E68B3]"
        >
          <option value="all">All Approvals (Pending First)</option>
          <option value="pending">Pending Review Only</option>
          <option value="auto_approved">Auto-Approved</option>
          <option value="approved">All Approved</option>
          <option value="rejected">Rejected</option>
          <option value="flagged">Location Flagged</option>
        </select>
      </div>

      {/* Logs Table */}
      <div className="bg-white border border-slate-200 shadow-xs rounded-xl overflow-hidden">
        {loading ? (
          <div className="p-6 space-y-3">
            {[1, 2, 3, 4].map((r) => (
              <div key={r} className="h-12 bg-slate-100 rounded-lg animate-pulse" />
            ))}
          </div>
        ) : filteredLogs.length === 0 ? (
          <div className="p-12 text-center">
            <Calendar className="w-8 h-8 text-slate-400 mx-auto mb-2.5" />
            <p className="text-sm font-medium text-slate-700">No attendance logs found</p>
            <p className="text-xs text-slate-500 mt-1">
              Try selecting another month, day, or branch filter.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-600">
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
              <tbody className="divide-y divide-slate-100">
                {filteredLogs.map(
                  ({ log, evaluated, dayEvaluated, dayLogCount, isAutoApproved, pendingReason }) => {
                    const hasSelfie = Boolean(log.punch_in_selfie_url || log.punch_out_selfie_url);
                    const hasCoords =
                      log.punch_in_lat !== null && log.punch_in_lng !== null;
                    const effectiveEval = dayLogCount >= 2 ? dayEvaluated : evaluated;
                    const selectValue: AttendanceStatus = effectiveEval.isInvalid
                      ? 'invalid'
                      : log.status === 'late' && effectiveEval.attendanceStatus === 'present'
                        ? 'late'
                        : effectiveEval.attendanceStatus;

                    const isLocationFlagged = Boolean(log.is_location_suspicious);
                    const isPending = log.approval_status === 'pending';

                    return (
                      <tr
                        key={log.id}
                        className={`transition-colors ${
                          isLocationFlagged
                            ? 'bg-red-50/70 hover:bg-red-50 border-l-4 border-l-[#A31C1B]'
                            : isPending
                              ? 'bg-amber-50/55 hover:bg-amber-50 border-l-4 border-l-amber-400'
                              : 'hover:bg-slate-50'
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
                                month:
                                  filterMode === 'month' ? selectedMonth : log.date.slice(0, 7),
                              })
                            }
                            title="Open monthly attendance calendar"
                            className="group text-left"
                          >
                            <p className="font-semibold text-slate-900 group-hover:text-[#0E68B3] inline-flex items-center gap-1.5 transition-colors">
                              <span>{log.users?.full_name || 'Employee'}</span>
                              <CalendarDays className="w-3.5 h-3.5 text-slate-400 group-hover:text-[#0E68B3] shrink-0" />
                            </p>
                            <p className="text-xs text-slate-500">
                              {log.branches?.name || 'No branch'}
                            </p>
                          </button>
                        </td>
                        <td className="px-4 py-3 font-mono tabular-nums text-xs text-slate-700 whitespace-nowrap">
                          <div>{log.date}</div>
                          {dayLogCount >= 2 && (
                            <span className="inline-flex items-center mt-1 px-1.5 py-0.5 rounded bg-slate-100 border border-slate-200 font-sans text-[10px] font-semibold text-slate-700">
                              Shift {getLogShiftSlot(log)}
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-3 font-mono tabular-nums text-xs text-slate-700 whitespace-nowrap">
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
                            <div className="text-[11px] text-slate-500 mt-0.5">
                              {formatMinutesAsDuration(evaluated.workedMinutes)}
                              {evaluated.breakMinutes > 0
                                ? ` (−${evaluated.breakMinutes}m break)`
                                : ''}
                            </div>
                          )}
                          {dayLogCount >= 2 && dayEvaluated.workedMinutes > 0 && (
                            <div className="text-[10px] font-semibold text-[#15803D] mt-0.5">
                              Day total: {formatMinutesAsDuration(dayEvaluated.workedMinutes)}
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
                                className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-700 hover:text-[#0E68B3] transition-colors whitespace-nowrap"
                              >
                                {log.punch_in_selfie_url ? (
                                  // eslint-disable-next-line @next/next/no-img-element
                                  <img
                                    src={log.punch_in_selfie_url}
                                    alt="Selfie thumbnail"
                                    className="w-7 h-7 rounded-md object-cover border border-slate-200"
                                    referrerPolicy="no-referrer"
                                  />
                                ) : (
                                  <Camera className="w-4 h-4" />
                                )}
                                <span>View Selfie</span>
                              </button>
                            ) : (
                              <span className="text-xs text-slate-400">No selfie</span>
                            )}

                            {hasCoords && (
                              <>
                                <span className="text-slate-300">·</span>
                                <a
                                  href={getGoogleMapsUrl(log.punch_in_lat!, log.punch_in_lng!)}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex items-center gap-1 text-xs font-medium text-[#0E68B3] hover:underline whitespace-nowrap"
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
                                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-red-50 border border-red-200 text-[11px] font-bold text-[#A31C1B] hover:bg-red-100 transition-colors whitespace-nowrap"
                              >
                                <ShieldAlert className="w-3 h-3 shrink-0" />
                                <span>Location Flagged</span>
                              </button>
                              {log.suspicious_reason && (
                                <p className="text-[11px] text-[#A31C1B] leading-snug max-w-[260px]">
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
                              className={`px-2 py-1 text-xs font-medium border rounded-md bg-white ${
                                effectiveEval.isInvalid
                                  ? 'border-red-300 text-[#A31C1B]'
                                  : effectiveEval.attendanceStatus === 'half_day'
                                    ? 'border-amber-300 text-amber-800'
                                    : effectiveEval.attendanceStatus === 'absent'
                                      ? 'border-red-300 text-[#A31C1B]'
                                      : 'border-slate-300 text-slate-900'
                              }`}
                            >
                              <option value="present">Full Day (Present)</option>
                              <option value="half_day">Half-Day</option>
                              <option value="invalid">Invalid / Incomplete</option>
                              <option value="absent">Absent</option>
                              {selectValue === 'late' && <option value="late">Full Day (Late)</option>}
                            </select>
                          ) : (
                            <span
                              className={`font-semibold ${
                                effectiveEval.isInvalid
                                  ? 'text-[#A31C1B]'
                                  : effectiveEval.attendanceStatus === 'half_day'
                                    ? 'text-amber-700'
                                    : effectiveEval.attendanceStatus === 'absent'
                                      ? 'text-[#A31C1B]'
                                      : 'text-[#15803D]'
                              }`}
                            >
                              {effectiveEval.displayLabel}
                            </span>
                          )}

                          {(evaluated.isLate || evaluated.isEarly) && (
                            <div className="flex flex-wrap items-center gap-1">
                              {evaluated.isLate && (
                                <span className="inline-flex items-center px-1.5 py-0.5 rounded bg-orange-50 border border-orange-200 text-[10px] font-semibold text-orange-700">
                                  Late{evaluated.lateMinutes > 0 ? ` (${evaluated.lateMinutes}m)` : ''}
                                </span>
                              )}
                              {evaluated.isEarly && (
                                <span className="inline-flex items-center px-1.5 py-0.5 rounded bg-amber-50 border border-amber-200 text-[10px] font-semibold text-amber-800">
                                  Early{evaluated.earlyMinutes > 0 ? ` (${evaluated.earlyMinutes}m)` : ''}
                                </span>
                              )}
                            </div>
                          )}

                          {effectiveEval.statusReason && (
                            <p className="inline-flex items-center gap-1 text-[11px] text-[#A31C1B]">
                              <AlertTriangle className="w-3 h-3 shrink-0" />
                              <span>{effectiveEval.statusReason}</span>
                            </p>
                          )}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-xs">
                        <div className="space-y-1">
                          {isAutoApproved ? (
                            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-emerald-50 border border-emerald-200 text-[11px] font-semibold text-[#15803D] whitespace-nowrap">
                              <CheckCircle2 className="w-3 h-3 shrink-0" />
                              <span>Auto-Approved</span>
                            </span>
                          ) : log.approval_status === 'approved' ? (
                            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-emerald-50/70 border border-emerald-200 text-[11px] font-semibold text-[#15803D] whitespace-nowrap">
                              <Check className="w-3 h-3 shrink-0" />
                              <span>Approved</span>
                            </span>
                          ) : log.approval_status === 'rejected' ? (
                            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-red-50 border border-red-200 text-[11px] font-semibold text-[#A31C1B] whitespace-nowrap">
                              <X className="w-3 h-3 shrink-0" />
                              <span>Rejected</span>
                            </span>
                          ) : (
                            <div className="space-y-1">
                              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-amber-100 border border-amber-300 text-[11px] font-bold text-amber-900 whitespace-nowrap">
                                <Clock className="w-3 h-3 shrink-0" />
                                <span>Pending</span>
                              </span>
                              {pendingReason && pendingReason !== 'Pending Review' && (
                                <p className="text-[10px] font-semibold text-amber-800 whitespace-nowrap">
                                  {pendingReason}
                                </p>
                              )}
                            </div>
                          )}
                        </div>
                      </td>
                      {canApprove && (
                        <td className="px-4 py-3 text-right">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => handleApprovalUpdate(log.id, 'approved')}
                              disabled={log.approval_status === 'approved'}
                              title="Approve"
                              className="p-1.5 rounded-lg border border-slate-200 text-[#15803D] hover:bg-emerald-50 disabled:opacity-40 transition-colors"
                            >
                              <Check className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleApprovalUpdate(log.id, 'rejected')}
                              disabled={log.approval_status === 'rejected'}
                              title="Reject"
                              className="p-1.5 rounded-lg border border-slate-200 text-[#A31C1B] hover:bg-red-50 disabled:opacity-40 transition-colors"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                      )}
                    </tr>
                    );
                  }
                )}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Selfie & GPS Inspection Modal */}
      {selfieModalLog && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-4 overflow-y-auto"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-2xl shadow-2xl overflow-hidden">
            <div className="flex items-start justify-between gap-4 px-6 py-4 border-b border-slate-200">
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="font-serif text-base font-semibold text-slate-900">
                    Selfie &amp; Location Inspection — {selfieModalLog.users?.full_name}
                  </h3>
                  {selfieModalLog.is_location_suspicious && (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-red-50 border border-red-200 text-[11px] font-bold text-[#A31C1B]">
                      <ShieldAlert className="w-3 h-3 shrink-0" />
                      <span>Location Flagged</span>
                    </span>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-600 font-mono tabular-nums">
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
                        className="inline-flex items-center gap-1 font-sans font-semibold text-[#0E68B3] hover:underline"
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
                className="p-2 rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900 shrink-0"
                aria-label="Close selfie preview"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {selfieModalLog.is_location_suspicious && (
              <div className="mx-6 mt-5 flex items-start gap-2.5 p-3.5 rounded-xl bg-red-50 border border-red-200 text-xs text-[#A31C1B]">
                <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5 text-[#A31C1B]" />
                <div>
                  <p className="font-bold text-slate-900">Location Flagged for Review</p>
                  <p className="mt-0.5 leading-relaxed">
                    {selfieModalLog.suspicious_reason ||
                      'GPS accuracy or travel speed anomaly detected during punch verification.'}
                  </p>
                </div>
              </div>
            )}

            <div className="p-6 grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-2">
                <p className="text-xs font-semibold text-slate-700">Punch-In Selfie</p>
                {selfieModalLog.punch_in_selfie_url ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={selfieModalLog.punch_in_selfie_url}
                    alt="Punch in selfie"
                    className="w-full aspect-square object-cover rounded-xl border border-slate-200 bg-slate-50"
                    referrerPolicy="no-referrer"
                  />
                ) : (
                  <div className="w-full aspect-square rounded-xl border border-slate-200 bg-slate-50 flex items-center justify-center text-xs text-slate-400">
                    No punch-in selfie
                  </div>
                )}
              </div>

              <div className="space-y-2">
                <p className="text-xs font-semibold text-slate-700">Punch-Out Selfie</p>
                {selfieModalLog.punch_out_selfie_url ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={selfieModalLog.punch_out_selfie_url}
                    alt="Punch out selfie"
                    className="w-full aspect-square object-cover rounded-xl border border-slate-200 bg-slate-50"
                    referrerPolicy="no-referrer"
                  />
                ) : (
                  <div className="w-full aspect-square rounded-xl border border-slate-200 bg-slate-50 flex items-center justify-center text-xs text-slate-400">
                    No punch-out selfie recorded
                  </div>
                )}
              </div>
            </div>

            {canApprove && (
              <div className="px-6 py-3.5 border-t border-slate-200 bg-slate-50 flex items-center justify-between gap-3">
                <span className="text-xs text-slate-600">
                  Approval Status:{' '}
                  <strong className="text-slate-900 capitalize">
                    {evaluatedLogs.find((item) => item.log.id === selfieModalLog.id)?.isAutoApproved
                      ? 'Auto-Approved'
                      : selfieModalLog.approval_status}
                  </strong>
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
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-red-200 bg-red-50 hover:bg-red-100 disabled:opacity-40 text-[#A31C1B] text-xs font-semibold transition-colors"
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
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#15803D] hover:bg-[#166534] disabled:opacity-40 text-white text-xs font-semibold transition-colors"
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
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-md shadow-2xl">
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200">
              <h3 className="font-serif text-base font-semibold text-slate-900">Record Manual Attendance</h3>
              <button
                type="button"
                onClick={() => setManualModalOpen(false)}
                className="p-2 rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleCreateManualLog} className="p-6 space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Employee
                </label>
                <select
                  required
                  value={manualUserId}
                  onChange={(e) => setManualUserId(e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-300 text-slate-900 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0E68B3]/20 focus:border-[#0E68B3]"
                >
                  {users.map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.full_name} ({u.role})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Date</label>
                <input
                  type="date"
                  required
                  value={manualDate}
                  onChange={(e) => setManualDate(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono bg-white border border-slate-300 text-slate-900 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0E68B3]/20 focus:border-[#0E68B3]"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Attendance Status
                </label>
                <select
                  value={manualStatus}
                  onChange={(e) => setManualStatus(e.target.value as AttendanceStatus)}
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-300 text-slate-900 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0E68B3]/20 focus:border-[#0E68B3]"
                >
                  <option value="absent">Absent</option>
                  <option value="present">Present (Full Day)</option>
                  <option value="half_day">Half-Day</option>
                  <option value="late">Late</option>
                  <option value="invalid">Invalid / Incomplete</option>
                </select>
              </div>
              <div className="pt-3 border-t border-slate-200 flex justify-end gap-3">
                <button
                  type="button"
                  onClick={() => setManualModalOpen(false)}
                  className="px-4 py-2 text-xs font-medium rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingManual}
                  className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-lg bg-[#A31C1B] hover:bg-[#B92423] text-white shadow-xs"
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
