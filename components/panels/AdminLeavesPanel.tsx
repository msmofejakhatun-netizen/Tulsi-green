'use client';

import React, { useEffect, useState, useCallback, useMemo } from 'react';
import {
  CalendarOff,
  Check,
  X,
  Plus,
  Edit3,
  Loader2,
  AlertCircle,
  CheckCircle2,
  CalendarDays,
  Search,
  Power,
  Users,
} from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { getTodayLocalDate } from '@/lib/payroll';
import {
  calculateInclusiveDays,
  computeLeaveSummary,
  formatShortDate,
} from '@/lib/staff-helpers';
import type {
  LeaveBalance,
  LeaveRequest,
  LeaveStatus,
  LeaveType,
  UserProfile,
} from '@/types/database';

interface AdminLeavesPanelProps {
  isAdmin: boolean;
  canManageQuotas: boolean;
  canApproveLeaves: boolean;
}

const LEAVE_TYPES: Array<{ value: LeaveType; label: string }> = [
  { value: 'casual', label: 'Casual Leave' },
  { value: 'paid', label: 'Paid Leave' },
  { value: 'sick', label: 'Sick Leave' },
  { value: 'unpaid', label: 'Unpaid Leave' },
];

export default function AdminLeavesPanel({
  isAdmin,
  canManageQuotas,
  canApproveLeaves,
}: AdminLeavesPanelProps) {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  // Master toggle state (public.app_settings id = 1)
  const [leavesEnabled, setLeavesEnabled] = useState<boolean>(true);
  const [togglingModule, setTogglingModule] = useState(false);

  // Live Supabase datasets
  const [employees, setEmployees] = useState<UserProfile[]>([]);
  const [leaveBalances, setLeaveBalances] = useState<LeaveBalance[]>([]);
  const [leaveRequests, setLeaveRequests] = useState<LeaveRequest[]>([]);

  // Employee inspector selector & filters
  const [selectedUserId, setSelectedUserId] = useState<string>('');
  const [balanceViewMode, setBalanceViewMode] = useState<'single' | 'all'>('single');
  const [statusFilter, setStatusFilter] = useState<'all' | LeaveStatus>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [updatingRequestId, setUpdatingRequestId] = useState<string | null>(null);

  // Edit Quota Modal state
  const [quotaModalOpen, setQuotaModalOpen] = useState(false);
  const [quotaForm, setQuotaForm] = useState({
    casual_total: '6',
    paid_total: '12',
    sick_total: '6',
    unpaid_used: '0',
  });
  const [savingQuota, setSavingQuota] = useState(false);

  // Grant / Log Leave Modal state
  const today = getTodayLocalDate();
  const [grantModalOpen, setGrantModalOpen] = useState(false);
  const [grantForm, setGrantForm] = useState<{
    user_id: string;
    leave_type: LeaveType;
    start_date: string;
    end_date: string;
    status: 'approved' | 'pending';
    reason: string;
  }>({
    user_id: '',
    leave_type: 'casual',
    start_date: today,
    end_date: today,
    status: 'approved',
    reason: '',
  });
  const [savingGrant, setSavingGrant] = useState(false);

  const loadLeavesData = useCallback(async () => {
    await Promise.resolve();
    setLoading(true);
    setError(null);

    try {
      const [settingsRes, usersRes, balancesRes, requestsRes] = await Promise.all([
        supabase.from('app_settings').select('*').eq('id', 1).maybeSingle(),
        supabase
          .from('users')
          .select('*, branches(id, name)')
          .order('full_name', { ascending: true }),
        supabase.from('leave_balances').select('*'),
        supabase
          .from('leave_requests')
          .select('*, users(id, full_name, email, phone, role, branch_id, branches(id, name))')
          .order('created_at', { ascending: false })
          .limit(200),
      ]);

      if (usersRes.error) throw usersRes.error;
      if (balancesRes.error) throw balancesRes.error;
      if (requestsRes.error) throw requestsRes.error;

      if (settingsRes.error) {
        setError(
          `App settings table not found (${settingsRes.error.message}). Run the latest supabase/migration.sql to enable the Master Leaves Switch.`
        );
      } else if (settingsRes.data) {
        setLeavesEnabled(Boolean(settingsRes.data.leaves_enabled));
      } else {
        setLeavesEnabled(true);
      }

      const loadedUsers = (usersRes.data as UserProfile[]) ?? [];
      setEmployees(loadedUsers);
      setLeaveBalances((balancesRes.data as LeaveBalance[]) ?? []);
      setLeaveRequests((requestsRes.data as LeaveRequest[]) ?? []);

      const defaultEmp =
        loadedUsers.find((u) => u.role === 'staff' && u.is_active) ||
        loadedUsers.find((u) => u.is_active) ||
        loadedUsers[0];

      setSelectedUserId((prev) =>
        prev && loadedUsers.some((u) => u.id === prev) ? prev : defaultEmp?.id || ''
      );
      setGrantForm((prev) => ({
        ...prev,
        user_id:
          prev.user_id && loadedUsers.some((u) => u.id === prev.user_id)
            ? prev.user_id
            : defaultEmp?.id || '',
      }));
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Unable to load leaves data. Ensure supabase/migration.sql has been executed.'
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => {
      if (active) return loadLeavesData();
    });

    const settingsChannel = supabase
      .channel('admin-app-settings-leaves-sync')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'app_settings', filter: 'id=eq.1' },
        (payload) => {
          const nextRow = payload.new as { leaves_enabled?: boolean } | null;
          if (nextRow && typeof nextRow.leaves_enabled === 'boolean') {
            setLeavesEnabled(nextRow.leaves_enabled);
          }
        }
      )
      .subscribe();

    return () => {
      active = false;
      supabase.removeChannel(settingsChannel);
    };
  }, [loadLeavesData]);

  const handleToggleMasterLeaves = async () => {
    if (!isAdmin) return;
    setTogglingModule(true);
    setError(null);
    setFeedback(null);

    const nextValue = !leavesEnabled;
    try {
      const { error: upsertErr } = await supabase
        .from('app_settings')
        .upsert(
          {
            id: 1,
            leaves_enabled: nextValue,
            updated_at: new Date().toISOString(),
          },
          { onConflict: 'id' }
        );

      if (upsertErr) throw upsertErr;

      setLeavesEnabled(nextValue);
      setFeedback(
        nextValue
          ? 'Employee Leaves Module enabled across all staff devices.'
          : 'Employee Leaves Module disabled — hidden from staff dashboards in real time.'
      );
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Unable to update app_settings. Run the latest supabase/migration.sql.'
      );
    } finally {
      setTogglingModule(false);
    }
  };

  const selectedEmployee = useMemo(
    () => employees.find((u) => u.id === selectedUserId) || null,
    [employees, selectedUserId]
  );

  const selectedBalance = useMemo(
    () => leaveBalances.find((b) => b.user_id === selectedUserId) || null,
    [leaveBalances, selectedUserId]
  );

  const selectedUserRequests = useMemo(
    () => leaveRequests.filter((r) => r.user_id === selectedUserId),
    [leaveRequests, selectedUserId]
  );

  const selectedCategories = useMemo(
    () => computeLeaveSummary(selectedBalance, selectedUserRequests),
    [selectedBalance, selectedUserRequests]
  );

  const openEditQuotaModalFor = (emp: UserProfile) => {
    setSelectedUserId(emp.id);
    const bal = leaveBalances.find((b) => b.user_id === emp.id) || null;
    setQuotaForm({
      casual_total: String(bal?.casual_total ?? 6),
      paid_total: String(bal?.paid_total ?? 12),
      sick_total: String(bal?.sick_total ?? 6),
      unpaid_used: String(bal?.unpaid_used ?? 0),
    });
    setError(null);
    setQuotaModalOpen(true);
  };

  const openEditQuotaModal = () => {
    if (!selectedEmployee) return;
    openEditQuotaModalFor(selectedEmployee);
  };

  const handleSaveQuota = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedEmployee) return;
    setError(null);
    setFeedback(null);

    const casual = Math.max(0, Math.round(Number(quotaForm.casual_total)));
    const paid = Math.max(0, Math.round(Number(quotaForm.paid_total)));
    const sick = Math.max(0, Math.round(Number(quotaForm.sick_total)));
    const unpaid = Math.max(0, Math.round(Number(quotaForm.unpaid_used)));

    if (![casual, paid, sick, unpaid].every(Number.isFinite)) {
      setError('Enter valid non-negative numbers for leave quotas.');
      return;
    }

    setSavingQuota(true);
    try {
      const { error: upsertErr } = await supabase.from('leave_balances').upsert(
        {
          user_id: selectedEmployee.id,
          casual_total: casual,
          paid_total: paid,
          sick_total: sick,
          unpaid_used: unpaid,
        },
        { onConflict: 'user_id' }
      );
      if (upsertErr) throw upsertErr;

      setQuotaModalOpen(false);
      setFeedback(`Updated leave quota for ${selectedEmployee.full_name}.`);
      await loadLeavesData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save leave quota.');
    } finally {
      setSavingQuota(false);
    }
  };

  const handleGrantLeave = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setFeedback(null);

    if (!grantForm.user_id) {
      setError('Please select an employee.');
      return;
    }

    const daysCount = calculateInclusiveDays(grantForm.start_date, grantForm.end_date);
    if (daysCount <= 0) {
      setError('End date must be on or after the start date.');
      return;
    }

    setSavingGrant(true);
    try {
      const { error: insertErr } = await supabase.from('leave_requests').insert({
        user_id: grantForm.user_id,
        leave_type: grantForm.leave_type,
        start_date: grantForm.start_date,
        end_date: grantForm.end_date,
        days_count: daysCount,
        reason: grantForm.reason.trim() || 'Assigned by administrator',
        status: grantForm.status,
      });

      if (insertErr) throw insertErr;

      const empName =
        employees.find((u) => u.id === grantForm.user_id)?.full_name || 'employee';
      setGrantModalOpen(false);
      setGrantForm((prev) => ({
        ...prev,
        start_date: today,
        end_date: today,
        reason: '',
      }));
      setFeedback(`Logged ${daysCount}d ${grantForm.leave_type} leave for ${empName}.`);
      await loadLeavesData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to grant leave.');
    } finally {
      setSavingGrant(false);
    }
  };

  const handleUpdateLeaveStatus = async (
    requestId: string,
    nextStatus: 'approved' | 'rejected'
  ) => {
    setUpdatingRequestId(requestId);
    setError(null);
    setFeedback(null);

    try {
      const { error: updateErr } = await supabase
        .from('leave_requests')
        .update({ status: nextStatus })
        .eq('id', requestId);

      if (updateErr) throw updateErr;

      setFeedback(`Leave request ${nextStatus}. Employee leave balances updated.`);
      await loadLeavesData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update leave request.');
    } finally {
      setUpdatingRequestId(null);
    }
  };

  const filteredRequests = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return leaveRequests.filter((req) => {
      if (statusFilter !== 'all' && req.status !== statusFilter) return false;
      if (!q) return true;
      const name = req.users?.full_name?.toLowerCase() || '';
      const email = req.users?.email?.toLowerCase() || '';
      const branch = req.users?.branches?.name?.toLowerCase() || '';
      const type = req.leave_type.toLowerCase();
      return (
        name.includes(q) ||
        email.includes(q) ||
        branch.includes(q) ||
        type.includes(q)
      );
    });
  }, [leaveRequests, statusFilter, searchQuery]);

  const pendingCount = leaveRequests.filter((r) => r.status === 'pending').length;
  const grantDaysCount = calculateInclusiveDays(grantForm.start_date, grantForm.end_date);

  return (
    <div className="space-y-6">
      {/* Page Title & Quick Action */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-serif text-xl font-bold text-[#F5F5F0]">Employee Leaves</h1>
          <p className="text-xs text-[#9CA3AF] mt-0.5">
            Control staff leave availability, inspect &amp; edit employee quotas, and review requests
          </p>
        </div>

        {canApproveLeaves && (
          <button
            type="button"
            onClick={() => {
              setGrantForm((prev) => ({
                ...prev,
                user_id: selectedUserId || prev.user_id,
              }));
              setGrantModalOpen(true);
            }}
            className="min-h-[42px] px-4 py-2 rounded-xl bg-[#A31C1B] hover:bg-[#B92423] text-[#F5F5F0] text-xs font-semibold inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap shrink-0"
          >
            <Plus className="w-4 h-4" />
            <span>Grant / Log Leave</span>
          </button>
        )}
      </div>

      {/* Master Feature Switch Card */}
      <section className="bg-[#171717] border border-white/[0.08] shadow-[0_10px_28px_rgba(0,0,0,0.4)] rounded-2xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-start gap-3.5">
          <div
            className={`w-11 h-11 rounded-xl flex items-center justify-center shrink-0 ${
              leavesEnabled
                ? 'bg-[#0F3322] border border-[#4D7C3E]/40 text-[#86EFAC]'
                : 'bg-white/[0.06] border border-white/[0.08] text-[#9CA3AF]'
            }`}
          >
            <Power className="w-5 h-5" />
          </div>
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2.5">
              <h2 className="font-serif text-sm font-bold text-[#F5F5F0]">Employee Leaves Module</h2>
              <span
                className={`text-xs font-bold ${
                  leavesEnabled ? 'text-[#6EE7B7]' : 'text-[#FCA5A5]'
                }`}
              >
                {leavesEnabled ? 'Enabled' : 'Disabled'}
              </span>
            </div>
            <p className="text-xs text-[#9CA3AF] leading-relaxed max-w-xl">
              {leavesEnabled
                ? 'Staff can view leave balances and submit leave requests from their Tulsi Greens mobile dashboard.'
                : 'Leaves tab, quick action, and leave balance cards are hidden from all staff dashboards in real time.'}
            </p>
          </div>
        </div>

        {isAdmin ? (
          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              role="switch"
              aria-checked={leavesEnabled}
              aria-label="Toggle Employee Leaves Module"
              disabled={togglingModule || loading}
              onClick={handleToggleMasterLeaves}
              className={`relative inline-flex h-7 w-13 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4D7C3E] disabled:opacity-60 ${
                leavesEnabled ? 'bg-[#1F5E3B]' : 'bg-white/20'
              }`}
            >
              <span
                className={`pointer-events-none inline-block h-6 w-6 transform rounded-full bg-[#F5F5F0] shadow-sm ring-0 transition duration-200 ${
                  leavesEnabled ? 'translate-x-6' : 'translate-x-0'
                }`}
              />
            </button>
            <button
              type="button"
              disabled={togglingModule || loading}
              onClick={handleToggleMasterLeaves}
              className={`min-h-[38px] px-3.5 py-1.5 rounded-xl text-xs font-semibold border transition-colors whitespace-nowrap ${
                leavesEnabled
                  ? 'border-[#A31C1B]/45 bg-[#A31C1B]/20 text-[#FCA5A5] hover:bg-[#A31C1B]/35'
                  : 'border-[#4D7C3E]/40 bg-[#1F5E3B] text-[#F5F5F0] hover:bg-[#277349]'
              }`}
            >
              {togglingModule
                ? 'Updating...'
                : leavesEnabled
                  ? 'Disable Leaves'
                  : 'Enable Leaves'}
            </button>
          </div>
        ) : (
          <span className="text-xs text-[#6B7280] shrink-0">Managed by Admin</span>
        )}
      </section>

      {feedback && (
        <div className="flex items-center gap-2 p-3.5 rounded-xl bg-[#0F3322] border border-[#4D7C3E]/40 text-xs text-[#86EFAC]">
          <CheckCircle2 className="w-4 h-4 text-[#6EE7B7] shrink-0" />
          <span>{feedback}</span>
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="flex items-start gap-2 p-3.5 rounded-xl bg-[#A31C1B]/20 border border-[#A31C1B]/45 text-xs text-[#FCA5A5]"
        >
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}

      {loading ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((i) => (
            <div
              key={i}
              className="h-32 bg-[#171717] border border-white/[0.08] rounded-2xl animate-pulse"
            />
          ))}
        </div>
      ) : (
        <>
          {/* Section 1: Employee Leave Balance Inspector (Exact Staff Card Layout) */}
          <section className="space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 flex-wrap">
                <div className="flex items-center gap-2">
                  <Users className="w-4 h-4 text-[#86EFAC]" />
                  <h2 className="font-serif text-sm font-bold text-[#F5F5F0]">Employee Leave Balances</h2>
                </div>

                <div className="inline-flex items-center gap-1 p-1 bg-[#0D1410] border border-white/[0.08] rounded-lg">
                  <button
                    type="button"
                    onClick={() => setBalanceViewMode('single')}
                    className={`px-2.5 py-1 rounded-md text-xs font-semibold transition-colors whitespace-nowrap ${
                      balanceViewMode === 'single'
                        ? 'bg-[#A31C1B] text-[#F5F5F0] shadow-xs'
                        : 'text-[#9CA3AF] hover:text-[#F5F5F0]'
                    }`}
                  >
                    Employee View
                  </button>
                  <button
                    type="button"
                    onClick={() => setBalanceViewMode('all')}
                    className={`px-2.5 py-1 rounded-md text-xs font-semibold transition-colors whitespace-nowrap ${
                      balanceViewMode === 'all'
                        ? 'bg-[#A31C1B] text-[#F5F5F0] shadow-xs'
                        : 'text-[#9CA3AF] hover:text-[#F5F5F0]'
                    }`}
                  >
                    All Staff ({employees.length})
                  </button>
                </div>

                {balanceViewMode === 'single' && (
                  <select
                    aria-label="Select employee to inspect leave balance"
                    value={selectedUserId}
                    onChange={(e) => setSelectedUserId(e.target.value)}
                    className="min-h-[38px] px-3 py-1.5 text-xs font-semibold border border-[#F5F5F0]/14 rounded-xl bg-[#0D1410] text-[#F5F5F0] focus:outline-none focus:ring-2 focus:ring-[#4D7C3E]/30 focus:border-[#4D7C3E]"
                  >
                    {employees.map((emp) => (
                      <option key={emp.id} value={emp.id} className="bg-[#171717] text-[#F5F5F0]">
                        {emp.full_name} ({emp.role}
                        {emp.branches?.name ? ` · ${emp.branches.name}` : ''})
                      </option>
                    ))}
                  </select>
                )}
              </div>

              {balanceViewMode === 'single' && canManageQuotas && selectedEmployee && (
                <button
                  type="button"
                  onClick={openEditQuotaModal}
                  className="min-h-[38px] px-3.5 py-1.5 rounded-xl border border-white/[0.08] bg-[#171717] hover:bg-white/[0.08] text-[#F5F5F0] text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap w-fit"
                >
                  <Edit3 className="w-3.5 h-3.5 text-[#86EFAC]" />
                  <span>Edit Leave Quota</span>
                </button>
              )}
            </div>

            {employees.length === 0 ? (
              <div className="bg-[#171717] border border-white/[0.08] rounded-2xl p-6 text-center text-xs text-[#9CA3AF]">
                No employees found. Create staff members in Staff &amp; Users first.
              </div>
            ) : balanceViewMode === 'single' && selectedEmployee ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
                {selectedCategories.map((cat) => (
                  <article
                    key={cat.type}
                    className="bg-[#171717] border border-white/[0.08] shadow-[0_10px_28px_rgba(0,0,0,0.4)] rounded-2xl p-4 space-y-3"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="text-sm font-bold text-[#F5F5F0]">{cat.label}</h3>
                      <p className="text-sm font-bold font-mono tabular-nums text-[#86EFAC]">
                        {cat.available !== null
                          ? `${cat.available} ${cat.available === 1 ? 'day' : 'days'} left`
                          : `${cat.used} ${cat.used === 1 ? 'day' : 'days'} taken`}
                      </p>
                    </div>

                    {cat.total !== null && cat.total > 0 ? (
                      <div className="w-full h-1.5 bg-white/[0.08] rounded-full overflow-hidden">
                        <div
                          className="h-full bg-[#4D7C3E] rounded-full transition-all"
                          style={{
                            width: `${Math.min(
                              100,
                              Math.round(((cat.available ?? 0) / cat.total) * 100)
                            )}%`,
                          }}
                        />
                      </div>
                    ) : (
                      <div className="w-full h-1.5 bg-white/[0.08] rounded-full" />
                    )}

                    <div className="grid grid-cols-3 gap-2 pt-1 text-xs">
                      <div>
                        <p className="text-[11px] text-[#9CA3AF]">Total</p>
                        <p className="font-mono tabular-nums font-semibold text-[#F5F5F0] mt-0.5">
                          {cat.total !== null ? `${cat.total}d` : 'As needed'}
                        </p>
                      </div>
                      <div>
                        <p className="text-[11px] text-[#9CA3AF]">Used</p>
                        <p className="font-mono tabular-nums font-semibold text-[#F5F5F0] mt-0.5">
                          {cat.used}d
                        </p>
                      </div>
                      <div className="text-right">
                        <p className="text-[11px] text-[#9CA3AF]">Pending</p>
                        <p className="font-mono tabular-nums font-semibold text-amber-300 mt-0.5">
                          {cat.pending}d
                        </p>
                      </div>
                    </div>
                  </article>
                ))}
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
                {employees.map((emp) => {
                  const empBalance = leaveBalances.find((b) => b.user_id === emp.id) || null;
                  const empRequests = leaveRequests.filter((r) => r.user_id === emp.id);
                  const empSummary = computeLeaveSummary(empBalance, empRequests);
                  return (
                    <article
                      key={emp.id}
                      className="bg-[#171717] border border-white/[0.08] shadow-[0_10px_28px_rgba(0,0,0,0.4)] rounded-2xl p-4 space-y-3"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedUserId(emp.id);
                              setBalanceViewMode('single');
                            }}
                            className="text-sm font-bold text-[#F5F5F0] hover:text-[#86EFAC] truncate block text-left"
                          >
                            {emp.full_name}
                          </button>
                          <p className="text-[11px] text-[#9CA3AF] capitalize truncate">
                            {emp.role}
                            {emp.branches?.name ? ` · ${emp.branches.name}` : ''}
                          </p>
                        </div>
                        {canManageQuotas && (
                          <button
                            type="button"
                            onClick={() => openEditQuotaModalFor(emp)}
                            className="px-2.5 py-1 rounded-lg border border-white/[0.08] bg-white/[0.05] hover:bg-white/[0.1] text-[11px] font-semibold text-[#D1D5DB] inline-flex items-center gap-1 shrink-0 whitespace-nowrap"
                          >
                            <Edit3 className="w-3 h-3 text-[#86EFAC]" />
                            <span>Edit Quota</span>
                          </button>
                        )}
                      </div>

                      <div className="grid grid-cols-4 gap-2 pt-2 border-t border-white/[0.08] text-xs">
                        {empSummary.map((cat) => (
                          <div key={cat.type}>
                            <p className="text-[10px] text-[#9CA3AF]">
                              {cat.label.replace(' Leave', '')}
                            </p>
                            <p className="font-mono tabular-nums font-bold text-[#86EFAC] mt-0.5">
                              {cat.available !== null ? `${cat.available}d` : `${cat.used}d`}
                            </p>
                            <p className="text-[10px] font-mono tabular-nums text-[#6B7280]">
                              {cat.total !== null ? `of ${cat.total}d` : 'taken'}
                            </p>
                          </div>
                        ))}
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </section>

          {/* Section 2: All Employee Leave Requests */}
          <section className="bg-[#171717] border border-white/[0.08] shadow-[0_10px_28px_rgba(0,0,0,0.4)] rounded-2xl overflow-hidden">
            <div className="px-5 py-4 border-b border-white/[0.08] flex flex-col md:flex-row md:items-center justify-between gap-3">
              <div>
                <h2 className="font-serif text-sm font-bold text-[#F5F5F0]">All Employee Leave Requests</h2>
                <p className="text-xs text-[#9CA3AF] mt-0.5 font-mono tabular-nums">
                  {pendingCount} pending · {leaveRequests.length} total requests
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-[#9CA3AF] absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search employee or type..."
                    className="pl-8 pr-3 py-1.5 text-xs bg-[#0D1410] border border-[#F5F5F0]/14 text-[#F5F5F0] placeholder:text-[#6B7280] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#4D7C3E]/30 focus:border-[#4D7C3E]"
                  />
                </div>

                <div className="inline-flex items-center gap-1 p-1 bg-[#0D1410] border border-white/[0.08] rounded-lg">
                  {(['all', 'pending', 'approved', 'rejected'] as const).map((status) => (
                    <button
                      key={status}
                      type="button"
                      onClick={() => setStatusFilter(status)}
                      className={`px-2.5 py-1 rounded-md text-xs font-semibold capitalize transition-colors whitespace-nowrap ${
                        statusFilter === status
                          ? 'bg-[#A31C1B] text-[#F5F5F0] shadow-xs'
                          : 'text-[#9CA3AF] hover:text-[#F5F5F0]'
                      }`}
                    >
                      {status}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {filteredRequests.length === 0 ? (
              <div className="p-10 text-center space-y-2">
                <CalendarOff className="w-8 h-8 text-[#6B7280] mx-auto" />
                <p className="text-sm font-semibold text-[#D1D5DB]">No matching leave requests</p>
                <p className="text-xs text-[#9CA3AF]">
                  Leave requests submitted by staff or granted by Admin will appear here.
                </p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-[#0D1410] border-b border-white/[0.08] text-[#9CA3AF]">
                    <tr>
                      <th className="px-5 py-3 font-semibold">Employee</th>
                      <th className="px-4 py-3 font-semibold">Leave Type</th>
                      <th className="px-4 py-3 font-semibold">Date Range</th>
                      <th className="px-4 py-3 font-semibold">Reason</th>
                      <th className="px-4 py-3 font-semibold">Status</th>
                      {canApproveLeaves && (
                        <th className="px-5 py-3 font-semibold text-right">Actions</th>
                      )}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/[0.06]">
                    {filteredRequests.map((req) => (
                      <tr key={req.id} className="hover:bg-white/[0.03] transition-colors">
                        <td className="px-5 py-3.5">
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedUserId(req.user_id);
                              setBalanceViewMode('single');
                            }}
                            className="font-semibold text-[#F5F5F0] hover:text-[#86EFAC] text-left transition-colors"
                          >
                            {req.users?.full_name || 'Employee'}
                          </button>
                          <p className="text-[11px] text-[#9CA3AF] capitalize">
                            {req.users?.role || 'staff'}
                            {req.users?.branches?.name ? ` · ${req.users.branches.name}` : ''}
                          </p>
                        </td>
                        <td className="px-4 py-3.5 capitalize font-semibold text-[#F5F5F0] whitespace-nowrap">
                          {req.leave_type} Leave
                        </td>
                        <td className="px-4 py-3.5 font-mono tabular-nums text-[#D1D5DB] whitespace-nowrap">
                          {formatShortDate(req.start_date)}
                          {req.end_date !== req.start_date
                            ? ` – ${formatShortDate(req.end_date)}`
                            : ''}{' '}
                          · <strong className="text-[#F5F5F0]">{req.days_count}d</strong>
                        </td>
                        <td className="px-4 py-3.5 text-[#9CA3AF] max-w-xs truncate">
                          {req.reason || '—'}
                        </td>
                        <td className="px-4 py-3.5 capitalize font-bold whitespace-nowrap">
                          <span
                            className={
                              req.status === 'approved'
                                ? 'text-[#6EE7B7]'
                                : req.status === 'rejected'
                                  ? 'text-[#FCA5A5]'
                                  : 'text-amber-300'
                            }
                          >
                            {req.status}
                          </span>
                        </td>
                        {canApproveLeaves && (
                          <td className="px-5 py-3.5 text-right whitespace-nowrap">
                            {req.status === 'pending' ? (
                              <div className="inline-flex items-center gap-1.5">
                                <button
                                  type="button"
                                  disabled={updatingRequestId === req.id}
                                  onClick={() => handleUpdateLeaveStatus(req.id, 'approved')}
                                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#1F5E3B] hover:bg-[#277349] disabled:opacity-60 text-[#F5F5F0] font-semibold transition-colors"
                                >
                                  <Check className="w-3.5 h-3.5" />
                                  <span>Approve</span>
                                </button>
                                <button
                                  type="button"
                                  disabled={updatingRequestId === req.id}
                                  onClick={() => handleUpdateLeaveStatus(req.id, 'rejected')}
                                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#A31C1B]/45 bg-[#A31C1B]/20 text-[#FCA5A5] hover:bg-[#A31C1B]/35 disabled:opacity-60 font-semibold transition-colors"
                                >
                                  <X className="w-3.5 h-3.5" />
                                  <span>Reject</span>
                                </button>
                              </div>
                            ) : (
                              <span className="text-[#6B7280]">Reviewed</span>
                            )}
                          </td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      )}

      {/* Edit Leave Quota Modal */}
      {quotaModalOpen && selectedEmployee && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="edit-quota-title"
        >
          <div className="bg-[#171717] border border-white/[0.08] rounded-2xl w-full max-w-md shadow-[0_12px_36px_rgba(0,0,0,0.6)] overflow-hidden">
            <div className="px-5 py-4 border-b border-white/[0.08] flex items-center justify-between">
              <div>
                <h2 id="edit-quota-title" className="font-serif text-base font-bold text-[#F5F5F0]">
                  Edit Leave Quota
                </h2>
                <p className="text-xs text-[#9CA3AF] mt-0.5">{selectedEmployee.full_name}</p>
              </div>
              <button
                type="button"
                onClick={() => setQuotaModalOpen(false)}
                aria-label="Close quota editor"
                className="p-2 rounded-lg text-[#9CA3AF] hover:bg-white/[0.08] hover:text-[#F5F5F0]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveQuota} className="p-5 space-y-4">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-[#D1D5DB] mb-1">
                    Casual Total (Days)
                  </label>
                  <input
                    type="number"
                    min={0}
                    required
                    value={quotaForm.casual_total}
                    onChange={(e) =>
                      setQuotaForm((prev) => ({ ...prev, casual_total: e.target.value }))
                    }
                    className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-[#0D1410] border border-[#F5F5F0]/14 text-[#F5F5F0] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#4D7C3E]/30 focus:border-[#4D7C3E]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#D1D5DB] mb-1">
                    Paid Total (Days)
                  </label>
                  <input
                    type="number"
                    min={0}
                    required
                    value={quotaForm.paid_total}
                    onChange={(e) =>
                      setQuotaForm((prev) => ({ ...prev, paid_total: e.target.value }))
                    }
                    className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-[#0D1410] border border-[#F5F5F0]/14 text-[#F5F5F0] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#4D7C3E]/30 focus:border-[#4D7C3E]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#D1D5DB] mb-1">
                    Sick Total (Days)
                  </label>
                  <input
                    type="number"
                    min={0}
                    required
                    value={quotaForm.sick_total}
                    onChange={(e) =>
                      setQuotaForm((prev) => ({ ...prev, sick_total: e.target.value }))
                    }
                    className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-[#0D1410] border border-[#F5F5F0]/14 text-[#F5F5F0] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#4D7C3E]/30 focus:border-[#4D7C3E]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#D1D5DB] mb-1">
                    Unpaid Used (Days)
                  </label>
                  <input
                    type="number"
                    min={0}
                    required
                    value={quotaForm.unpaid_used}
                    onChange={(e) =>
                      setQuotaForm((prev) => ({ ...prev, unpaid_used: e.target.value }))
                    }
                    className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-[#0D1410] border border-[#F5F5F0]/14 text-[#F5F5F0] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#4D7C3E]/30 focus:border-[#4D7C3E]"
                  />
                </div>
              </div>

              <div className="flex items-center gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={() => setQuotaModalOpen(false)}
                  className="flex-1 min-h-[42px] px-4 py-2 rounded-xl border border-white/[0.08] bg-white/[0.05] text-xs font-semibold text-[#D1D5DB] hover:bg-white/[0.1]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingQuota}
                  className="flex-1 min-h-[42px] inline-flex items-center justify-center gap-2 px-4 py-2 rounded-xl bg-[#A31C1B] hover:bg-[#B92423] disabled:opacity-40 text-[#F5F5F0] text-xs font-semibold"
                >
                  {savingQuota ? <Loader2 className="w-4 h-4 animate-spin" /> : null}
                  <span>Save Quota</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Grant / Log Leave Modal */}
      {grantModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="grant-leave-title"
        >
          <div className="bg-[#171717] border border-white/[0.08] rounded-2xl w-full max-w-md shadow-[0_12px_36px_rgba(0,0,0,0.6)] overflow-hidden">
            <div className="px-5 py-4 border-b border-white/[0.08] flex items-center justify-between">
              <div>
                <h2 id="grant-leave-title" className="font-serif text-base font-bold text-[#F5F5F0]">
                  Grant / Log Employee Leave
                </h2>
                <p className="text-xs text-[#9CA3AF] mt-0.5">
                  Directly assign or log a leave record in Supabase
                </p>
              </div>
              <button
                type="button"
                onClick={() => setGrantModalOpen(false)}
                aria-label="Close grant leave modal"
                className="p-2 rounded-lg text-[#9CA3AF] hover:bg-white/[0.08] hover:text-[#F5F5F0]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleGrantLeave} className="p-5 space-y-4">
              <div>
                <label className="block text-xs font-semibold text-[#D1D5DB] mb-1">Employee</label>
                <select
                  required
                  value={grantForm.user_id}
                  onChange={(e) =>
                    setGrantForm((prev) => ({ ...prev, user_id: e.target.value }))
                  }
                  className="w-full px-3 py-2.5 text-xs bg-[#0D1410] border border-[#F5F5F0]/14 text-[#F5F5F0] rounded-xl focus:outline-none focus:border-[#4D7C3E]"
                >
                  {employees.map((emp) => (
                    <option key={emp.id} value={emp.id} className="bg-[#171717] text-[#F5F5F0]">
                      {emp.full_name} ({emp.role})
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-[#D1D5DB] mb-1">
                    Leave Type
                  </label>
                  <select
                    value={grantForm.leave_type}
                    onChange={(e) =>
                      setGrantForm((prev) => ({
                        ...prev,
                        leave_type: e.target.value as LeaveType,
                      }))
                    }
                    className="w-full px-3 py-2.5 text-xs bg-[#0D1410] border border-[#F5F5F0]/14 text-[#F5F5F0] rounded-xl focus:outline-none focus:border-[#4D7C3E]"
                  >
                    {LEAVE_TYPES.map((lt) => (
                      <option key={lt.value} value={lt.value} className="bg-[#171717] text-[#F5F5F0]">
                        {lt.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#D1D5DB] mb-1">Status</label>
                  <select
                    value={grantForm.status}
                    onChange={(e) =>
                      setGrantForm((prev) => ({
                        ...prev,
                        status: e.target.value as 'approved' | 'pending',
                      }))
                    }
                    className="w-full px-3 py-2.5 text-xs bg-[#0D1410] border border-[#F5F5F0]/14 text-[#F5F5F0] rounded-xl focus:outline-none focus:border-[#4D7C3E]"
                  >
                    <option value="approved" className="bg-[#171717] text-[#F5F5F0]">Approved Immediately</option>
                    <option value="pending" className="bg-[#171717] text-[#F5F5F0]">Pending Review</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-[#D1D5DB] mb-1">
                    Start Date
                  </label>
                  <input
                    type="date"
                    required
                    value={grantForm.start_date}
                    onChange={(e) =>
                      setGrantForm((prev) => ({
                        ...prev,
                        start_date: e.target.value,
                        end_date:
                          e.target.value > prev.end_date ? e.target.value : prev.end_date,
                      }))
                    }
                    className="w-full px-3 py-2 text-xs font-mono tabular-nums bg-[#0D1410] border border-[#F5F5F0]/14 text-[#F5F5F0] rounded-xl focus:outline-none focus:border-[#4D7C3E]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#D1D5DB] mb-1">
                    End Date
                  </label>
                  <input
                    type="date"
                    required
                    min={grantForm.start_date}
                    value={grantForm.end_date}
                    onChange={(e) =>
                      setGrantForm((prev) => ({ ...prev, end_date: e.target.value }))
                    }
                    className="w-full px-3 py-2 text-xs font-mono tabular-nums bg-[#0D1410] border border-[#F5F5F0]/14 text-[#F5F5F0] rounded-xl focus:outline-none focus:border-[#4D7C3E]"
                  />
                </div>
              </div>

              <div className="flex items-center justify-between px-3.5 py-2.5 rounded-xl bg-[#0F3322] border border-[#4D7C3E]/40 text-xs">
                <span className="text-[#86EFAC] font-medium inline-flex items-center gap-1.5">
                  <CalendarDays className="w-3.5 h-3.5 text-[#6EE7B7]" />
                  Duration
                </span>
                <span className="font-mono tabular-nums font-bold text-[#F5F5F0]">
                  {grantDaysCount > 0 ? `${grantDaysCount} days` : 'Invalid range'}
                </span>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#D1D5DB] mb-1">Reason</label>
                <textarea
                  rows={2}
                  value={grantForm.reason}
                  onChange={(e) =>
                    setGrantForm((prev) => ({ ...prev, reason: e.target.value }))
                  }
                  placeholder="Optional note or reason..."
                  className="w-full px-3 py-2 text-xs bg-[#0D1410] border border-[#F5F5F0]/14 text-[#F5F5F0] placeholder:text-[#6B7280] rounded-xl resize-none focus:outline-none focus:border-[#4D7C3E]"
                />
              </div>

              <div className="flex items-center gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={() => setGrantModalOpen(false)}
                  className="flex-1 min-h-[42px] px-4 py-2 rounded-xl border border-white/[0.08] bg-white/[0.05] text-xs font-semibold text-[#D1D5DB] hover:bg-white/[0.1]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingGrant || grantDaysCount <= 0}
                  className="flex-1 min-h-[42px] inline-flex items-center justify-center gap-2 px-4 py-2 rounded-xl bg-[#A31C1B] hover:bg-[#B92423] disabled:opacity-40 text-[#F5F5F0] text-xs font-semibold"
                >
                  {savingGrant ? <Loader2 className="w-4 h-4 animate-spin" /> : null}
                  <span>Save Leave</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
