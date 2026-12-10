'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Plus,
  Search,
  CheckCircle2,
  XCircle,
  Clock,
  AlertCircle,
  Loader2,
  Eye,
  X,
  Banknote,
  CheckCheck,
  Trash2,
  Image as ImageIcon,
} from 'lucide-react';
import { supabase } from '@/lib/supabase';
import {
  formatCurrency,
  formatMonthLabel,
  getCurrentMonthYear,
  getTodayLocalDate,
} from '@/lib/payroll';
import { getDisplayEmpCode, isSafeHttpUrl } from '@/lib/hr-letters';
import {
  ADVANCE_PAYMENT_MODES,
  formatAdvanceDate,
  formatSupabaseError,
  getAdvanceStatusStyle,
  getPaymentModeStyle,
  summarizeAdvances,
  uploadAdvanceProof,
} from '@/lib/advances';
import {
  AdvancePhotoViewerModal,
  AdvanceProofCaptureField,
} from '@/components/AdvancePhotoProofModal';
import type {
  AdvancePaymentMode,
  AdvanceStatus,
  Branch,
  StaffAdvance,
  UserProfile,
} from '@/types/database';

interface AdvancesPanelProps {
  currentUser: UserProfile;
  canManageAdvances: boolean;
  onAdvancesUpdated?: () => void;
}

export default function AdvancesPanel({
  currentUser,
  canManageAdvances,
  onAdvancesUpdated,
}: AdvancesPanelProps) {
  const [advances, setAdvances] = useState<StaffAdvance[]>([]);
  const [staffList, setStaffList] = useState<UserProfile[]>([]);
  const [branches, setBranches] = useState<Branch[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  // Filters
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | AdvanceStatus>('all');
  const [monthFilter, setMonthFilter] = useState('');

  // Give Advance Modal
  const [modalOpen, setModalOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [selectedUserId, setSelectedUserId] = useState('');
  const [amountInput, setAmountInput] = useState('');
  const [advanceDate, setAdvanceDate] = useState(getTodayLocalDate());
  const [deductMonth, setDeductMonth] = useState(getCurrentMonthYear());
  const [paymentMode, setPaymentMode] = useState<AdvancePaymentMode>('Cash');
  const [reason, setReason] = useState('');
  const [proofFile, setProofFile] = useState<File | Blob | null>(null);
  const [proofPreviewUrl, setProofPreviewUrl] = useState<string | null>(null);

  // Photo Proof Viewer Modal
  const [viewingAdvance, setViewingAdvance] = useState<StaffAdvance | null>(null);

  const loadData = useCallback(async () => {
    await Promise.resolve();
    setLoading(true);
    setError(null);
    try {
      const [usersRes, branchesRes, joinedAdvRes] = await Promise.all([
        supabase
          .from('users')
          .select('*, branches(id, name)')
          .order('full_name'),
        supabase.from('branches').select('*').order('name'),
        supabase
          .from('staff_advances')
          .select(
            '*, users:user_id(id, emp_code, full_name, email, phone, role, designation, branch_id, organization_id, branches(id, name)), approver:approved_by(id, full_name, role)'
          )
          .order('created_at', { ascending: false }),
      ]);

      if (usersRes.error) throw usersRes.error;
      if (branchesRes.error) throw branchesRes.error;

      const allUsers = (usersRes.data as UserProfile[]) ?? [];
      const loadedBranches = (branchesRes.data as Branch[]) ?? [];

      const userById = new Map<string, UserProfile>(
        allUsers.map((u) => [u.id, u])
      );
      const branchById = new Map<string, Branch>(
        loadedBranches.map((b) => [b.id, b])
      );

      let rawAdvances: StaffAdvance[];
      if (joinedAdvRes.error) {
        // Fallback to plain staff_advances query when relational joins fail
        const plainRes = await supabase
          .from('staff_advances')
          .select('*')
          .order('created_at', { ascending: false });

        if (plainRes.error) throw plainRes.error;
        rawAdvances = (plainRes.data as StaffAdvance[]) ?? [];
      } else {
        rawAdvances = (joinedAdvRes.data as StaffAdvance[]) ?? [];
      }

      // Enrich every advance with local employee names, codes, and branch names
      const enrichedAdvances: StaffAdvance[] = rawAdvances.map((adv) => {
        const localUser = userById.get(adv.user_id) || null;
        const resolvedBranchId = adv.branch_id || localUser?.branch_id || null;
        const resolvedBranch =
          adv.users?.branches ||
          adv.branches ||
          localUser?.branches ||
          (resolvedBranchId ? branchById.get(resolvedBranchId) || null : null);

        const mappedUser = adv.users
          ? {
              ...adv.users,
              branches: resolvedBranch
                ? { id: resolvedBranch.id, name: resolvedBranch.name }
                : null,
            }
          : localUser
            ? {
                id: localUser.id,
                emp_code: localUser.emp_code,
                full_name: localUser.full_name,
                email: localUser.email,
                phone: localUser.phone,
                role: localUser.role,
                designation: localUser.designation,
                branch_id: localUser.branch_id,
                organization_id: localUser.organization_id,
                branches: resolvedBranch
                  ? { id: resolvedBranch.id, name: resolvedBranch.name }
                  : null,
              }
            : null;

        return {
          ...adv,
          branches: resolvedBranch
            ? { id: resolvedBranch.id, name: resolvedBranch.name }
            : null,
          users: mappedUser,
        };
      });

      setBranches(loadedBranches);
      setAdvances(enrichedAdvances);
      const activeStaff = allUsers.filter(
        (u) => u.is_active && (u.role === 'staff' || u.role === 'manager')
      );
      setStaffList(activeStaff);
      setSelectedUserId((prev) => prev || activeStaff[0]?.id || '');
    } catch (err) {
      setError(formatSupabaseError(err, 'Unable to load staff advances.'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => {
      if (active) return loadData();
    });
    return () => {
      active = false;
    };
  }, [loadData]);

  const currentMonth = getCurrentMonthYear();
  const kpis = useMemo(
    () => summarizeAdvances(advances, currentMonth),
    [advances, currentMonth]
  );

  const filteredAdvances = useMemo(() => {
    const q = search.trim().toLowerCase();
    return advances.filter((adv) => {
      if (statusFilter !== 'all' && adv.status !== statusFilter) return false;
      if (monthFilter && adv.deduct_month !== monthFilter) return false;
      if (!q) return true;
      const staffName = adv.users?.full_name?.toLowerCase() || '';
      const empCode = adv.users?.emp_code?.toLowerCase() || '';
      const note = adv.reason?.toLowerCase() || '';
      const mode = adv.payment_mode?.toLowerCase() || '';
      return (
        staffName.includes(q) ||
        empCode.includes(q) ||
        note.includes(q) ||
        mode.includes(q)
      );
    });
  }, [advances, search, statusFilter, monthFilter]);

  const resetGiveModal = () => {
    if (proofPreviewUrl && proofPreviewUrl.startsWith('blob:')) {
      URL.revokeObjectURL(proofPreviewUrl);
    }
    setAmountInput('');
    setAdvanceDate(getTodayLocalDate());
    setDeductMonth(getCurrentMonthYear());
    setPaymentMode('Cash');
    setReason('');
    setProofFile(null);
    setProofPreviewUrl(null);
    setSelectedUserId(staffList[0]?.id || '');
  };

  const handleGiveAdvance = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canManageAdvances) return;

    const numericAmount = Number(amountInput);
    if (!selectedUserId) {
      setError('Please select a staff member.');
      return;
    }
    if (!Number.isFinite(numericAmount) || numericAmount <= 0) {
      setError('Enter a valid advance amount greater than ₹0.');
      return;
    }
    if (!/^\d{4}-\d{2}$/.test(deductMonth)) {
      setError('Please select a valid deduction month.');
      return;
    }

    setSubmitting(true);
    setError(null);
    setFeedback(null);

    try {
      const targetUser = staffList.find((u) => u.id === selectedUserId);
      const orgId = targetUser?.organization_id || currentUser.organization_id || null;
      const targetBranchId =
        targetUser?.branch_id || branches[0]?.id || null;

      let uploadedPhotoUrl: string | null = null;
      if (proofFile) {
        uploadedPhotoUrl = await uploadAdvanceProof(proofFile, {
          organizationId: orgId,
          userId: selectedUserId,
        });
      }

      const insertPayload: Record<string, unknown> = {
        user_id: selectedUserId,
        branch_id: targetBranchId,
        amount: Math.round(numericAmount * 100) / 100,
        advance_date: advanceDate || getTodayLocalDate(),
        deduct_month: deductMonth,
        payment_mode: paymentMode,
        reason: reason.trim(),
        photo_url: uploadedPhotoUrl,
        status: 'approved',
        created_by: currentUser.id,
        ...(orgId ? { organization_id: orgId } : {}),
        approved_by: currentUser.id,
      };

      let { error: insertErr } = await supabase
        .from('staff_advances')
        .insert(insertPayload);

      // Retry gracefully if optional columns are absent in live schema cache
      if (insertErr && insertErr.code === 'PGRST204') {
        const cleanedPayload = { ...insertPayload };
        let retried = false;
        for (const optionalCol of ['approved_by', 'organization_id', 'branch_id']) {
          if (insertErr.message?.includes(`'${optionalCol}'`)) {
            delete cleanedPayload[optionalCol];
            retried = true;
          }
        }
        if (retried) {
          const retryRes = await supabase
            .from('staff_advances')
            .insert(cleanedPayload);
          insertErr = retryRes.error;
        }
      }

      if (insertErr) throw insertErr;

      setFeedback(
        `Advance of ${formatCurrency(numericAmount)} recorded for ${
          targetUser?.full_name || 'staff member'
        } (${formatMonthLabel(deductMonth)} deduction).`
      );
      resetGiveModal();
      setModalOpen(false);
      await loadData();
      onAdvancesUpdated?.();
    } catch (err) {
      setError(formatSupabaseError(err, 'Unable to save advance entry.'));
    } finally {
      setSubmitting(false);
    }
  };

  const handleUpdateStatus = async (
    adv: StaffAdvance,
    nextStatus: Extract<AdvanceStatus, 'approved' | 'rejected' | 'deducted'>
  ) => {
    if (!canManageAdvances) return;
    setBusyId(adv.id);
    setError(null);
    setFeedback(null);
    try {
      const updatePayload: Record<string, unknown> = {
        status: nextStatus,
        updated_at: new Date().toISOString(),
      };
      if (nextStatus === 'approved' || nextStatus === 'rejected') {
        updatePayload.approved_by = currentUser.id;
      }

      let { error: updateErr } = await supabase
        .from('staff_advances')
        .update(updatePayload)
        .eq('id', adv.id);

      if (updateErr && updateErr.code === 'PGRST204') {
        const cleanedUpdate = { ...updatePayload };
        let retried = false;
        for (const optionalCol of ['approved_by', 'updated_at']) {
          if (updateErr.message?.includes(`'${optionalCol}'`)) {
            delete cleanedUpdate[optionalCol];
            retried = true;
          }
        }
        if (retried) {
          const retryRes = await supabase
            .from('staff_advances')
            .update(cleanedUpdate)
            .eq('id', adv.id);
          updateErr = retryRes.error;
        }
      }

      if (updateErr) throw updateErr;

      const labelMap = {
        approved: 'approved',
        rejected: 'rejected',
        deducted: 'marked as deducted',
      };
      setFeedback(
        `Advance of ${formatCurrency(Number(adv.amount))} for ${
          adv.users?.full_name || 'staff'
        } ${labelMap[nextStatus]}.`
      );
      await loadData();
      onAdvancesUpdated?.();
    } catch (err) {
      setError(formatSupabaseError(err, 'Unable to update advance status.'));
    } finally {
      setBusyId(null);
    }
  };

  const handleDeleteAdvance = async (adv: StaffAdvance) => {
    if (!canManageAdvances) return;
    setBusyId(adv.id);
    setError(null);
    setFeedback(null);
    try {
      const { error: delErr } = await supabase
        .from('staff_advances')
        .delete()
        .eq('id', adv.id);
      if (delErr) throw delErr;
      setFeedback('Advance entry removed.');
      await loadData();
      onAdvancesUpdated?.();
    } catch (err) {
      setError(formatSupabaseError(err, 'Unable to delete advance entry.'));
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="font-serif text-xl font-bold text-slate-900">Staff Advance Payments</h2>
          <p className="text-sm text-slate-600 mt-0.5">
            Track salary advances with photo proof and auto-deduct them in monthly payroll.
          </p>
        </div>

        {canManageAdvances && (
          <button
            type="button"
            onClick={() => {
              resetGiveModal();
              setModalOpen(true);
            }}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-[#A31C1B] hover:bg-[#B92423] text-white text-xs font-semibold transition-colors whitespace-nowrap shrink-0 self-start sm:self-auto shadow-xs"
          >
            <Plus className="w-4 h-4" />
            <span>Give Advance</span>
          </button>
        )}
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

      {/* Summary KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white border border-slate-200 shadow-xs rounded-xl p-4">
          <div className="flex items-center justify-between">
            <p className="text-xs font-medium text-slate-600">
              Total Advance Given ({formatMonthLabel(currentMonth)})
            </p>
            <Banknote className="w-4 h-4 text-[#15803D]" />
          </div>
          <p className="text-2xl font-bold font-mono tabular-nums text-slate-900 mt-2">
            {formatCurrency(kpis.totalGivenThisMonth)}
          </p>
          <p className="text-[11px] text-slate-500 mt-1">Approved &amp; deducted this month</p>
        </div>

        <div className="bg-white border border-slate-200 shadow-xs rounded-xl p-4">
          <div className="flex items-center justify-between">
            <p className="text-xs font-medium text-slate-600">Pending Deduction</p>
            <Clock className="w-4 h-4 text-[#0E68B3]" />
          </div>
          <p className="text-2xl font-bold font-mono tabular-nums text-[#0E68B3] mt-2">
            {formatCurrency(kpis.pendingDeduction)}
          </p>
          <p className="text-[11px] text-slate-500 mt-1">
            Approved advances queued for payroll deduction
          </p>
        </div>

        <div className="bg-white border border-slate-200 shadow-xs rounded-xl p-4">
          <div className="flex items-center justify-between">
            <p className="text-xs font-medium text-slate-600">Pending Requests</p>
            <AlertCircle className="w-4 h-4 text-amber-600" />
          </div>
          <p className="text-2xl font-bold font-mono tabular-nums text-amber-700 mt-2">
            {kpis.pendingRequestsCount}
          </p>
          <p className="text-[11px] text-slate-500 mt-1 font-mono tabular-nums">
            Total requested: {formatCurrency(kpis.pendingRequestsAmount)}
          </p>
        </div>
      </div>

      {/* Filters */}
      <div className="bg-white border border-slate-200 shadow-xs rounded-xl p-4 flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="relative flex-1 max-w-sm">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search staff name, code, mode, note..."
            className="w-full pl-9 pr-3 py-2 text-xs bg-white border border-slate-300 text-slate-900 placeholder:text-slate-400 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0E68B3]/20 focus:border-[#0E68B3]"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as 'all' | AdvanceStatus)}
            className="px-3 py-2 text-xs bg-white border border-slate-300 text-slate-900 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0E68B3]/20 focus:border-[#0E68B3]"
          >
            <option value="all">All Statuses</option>
            <option value="pending">Pending Requests</option>
            <option value="approved">Approved (To Deduct)</option>
            <option value="deducted">Deducted</option>
            <option value="rejected">Rejected</option>
          </select>

          <div className="flex items-center gap-1.5">
            <input
              type="month"
              value={monthFilter}
              onChange={(e) => setMonthFilter(e.target.value)}
              aria-label="Filter by deduction month"
              className="px-3 py-1.5 text-xs font-mono bg-white border border-slate-300 text-slate-900 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0E68B3]/20 focus:border-[#0E68B3]"
            />
            {monthFilter && (
              <button
                type="button"
                onClick={() => setMonthFilter('')}
                className="text-xs text-slate-500 hover:text-slate-900 px-2 py-1"
              >
                Clear
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Advance Ledger */}
      <div className="bg-white border border-slate-200 shadow-xs rounded-xl overflow-hidden">
        {loading ? (
          <div className="p-6 space-y-3">
            {[1, 2, 3, 4].map((r) => (
              <div key={r} className="h-14 bg-slate-100 rounded-lg animate-pulse" />
            ))}
          </div>
        ) : filteredAdvances.length === 0 ? (
          <div className="p-12 text-center space-y-2">
            <Banknote className="w-8 h-8 text-slate-400 mx-auto" />
            <p className="text-sm font-semibold text-slate-700">No advance records found</p>
            <p className="text-xs text-slate-500">
              Record a new advance payment or adjust your filters to view past entries.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-600">
                <tr>
                  <th className="text-left font-semibold px-4 py-3">Staff Member</th>
                  <th className="text-right font-semibold px-4 py-3">Amount</th>
                  <th className="text-left font-semibold px-4 py-3">Advance / Deduct Month</th>
                  <th className="text-left font-semibold px-4 py-3">Mode</th>
                  <th className="text-left font-semibold px-4 py-3">Photo Proof</th>
                  <th className="text-left font-semibold px-4 py-3">Status</th>
                  <th className="text-right font-semibold px-4 py-3">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredAdvances.map((adv) => {
                  const statusMeta = getAdvanceStatusStyle(adv.status, 'light');
                  const modeClass = getPaymentModeStyle(adv.payment_mode, 'light');
                  const hasPhoto = isSafeHttpUrl(adv.photo_url);
                  const isBusy = busyId === adv.id;

                  return (
                    <tr key={adv.id} className="hover:bg-slate-50 transition-colors">
                      <td className="px-4 py-3">
                        <p className="font-semibold text-slate-900">
                          {adv.users?.full_name || 'Unknown Staff'}
                        </p>
                        <p className="text-xs text-slate-500">
                          {adv.users ? getDisplayEmpCode(adv.users) : '—'}
                          {adv.users?.branches?.name ? ` · ${adv.users.branches.name}` : ''}
                        </p>
                        {adv.reason && (
                          <p className="text-xs text-slate-600 mt-0.5 line-clamp-1">
                            {adv.reason}
                          </p>
                        )}
                      </td>

                      <td className="px-4 py-3 text-right font-mono tabular-nums font-bold text-slate-900 whitespace-nowrap">
                        {formatCurrency(Number(adv.amount || 0))}
                      </td>

                      <td className="px-4 py-3 text-xs whitespace-nowrap">
                        <p className="font-mono text-slate-900 font-medium">
                          {formatAdvanceDate(adv.advance_date)}
                        </p>
                        <p className="text-slate-500 font-mono">
                          Deduct: {formatMonthLabel(adv.deduct_month)}
                        </p>
                      </td>

                      <td className="px-4 py-3 whitespace-nowrap">
                        <span
                          className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-semibold border ${modeClass}`}
                        >
                          {adv.payment_mode}
                        </span>
                      </td>

                      <td className="px-4 py-3 whitespace-nowrap">
                        {hasPhoto && adv.photo_url ? (
                          <button
                            type="button"
                            onClick={() => setViewingAdvance(adv)}
                            className="inline-flex items-center gap-2 px-2 py-1 rounded-lg border border-slate-200 bg-white hover:border-sky-200 hover:bg-sky-50 transition-colors"
                          >
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img
                              src={adv.photo_url}
                              alt="Proof"
                              className="w-7 h-7 rounded object-cover border border-slate-200"
                            />
                            <span className="text-xs font-medium text-[#0E68B3] inline-flex items-center gap-1">
                              <Eye className="w-3.5 h-3.5" />
                              View
                            </span>
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setViewingAdvance(adv)}
                            className="inline-flex items-center gap-1 text-xs text-slate-500 hover:text-slate-900"
                          >
                            <ImageIcon className="w-3.5 h-3.5" />
                            <span>Details</span>
                          </button>
                        )}
                      </td>

                      <td className="px-4 py-3 whitespace-nowrap">
                        <span
                          className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-semibold border ${statusMeta.badgeClass}`}
                        >
                          {statusMeta.label}
                        </span>
                      </td>

                      <td className="px-4 py-3 text-right whitespace-nowrap">
                        {canManageAdvances ? (
                          <div className="inline-flex items-center justify-end gap-1.5">
                            {adv.status === 'pending' && (
                              <>
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => handleUpdateStatus(adv, 'approved')}
                                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#15803D] hover:bg-[#166534] disabled:opacity-60 text-white text-xs font-semibold"
                                >
                                  <CheckCircle2 className="w-3.5 h-3.5" />
                                  <span>Approve</span>
                                </button>
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => handleUpdateStatus(adv, 'rejected')}
                                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-red-200 bg-red-50 text-[#A31C1B] hover:bg-red-100 disabled:opacity-60 text-xs font-semibold"
                                >
                                  <XCircle className="w-3.5 h-3.5" />
                                  <span>Reject</span>
                                </button>
                              </>
                            )}
                            {adv.status === 'approved' && (
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => handleUpdateStatus(adv, 'deducted')}
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 disabled:opacity-60 text-slate-700 text-xs font-semibold"
                              >
                                <CheckCheck className="w-3.5 h-3.5 text-[#15803D]" />
                                <span>Mark Deducted</span>
                              </button>
                            )}
                            {currentUser.role === 'admin' && (
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => handleDeleteAdvance(adv)}
                                aria-label="Delete advance record"
                                className="p-1.5 rounded-lg text-slate-400 hover:text-[#A31C1B] hover:bg-red-50 disabled:opacity-60"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        ) : (
                          <span className="text-xs text-slate-400">Read-Only</span>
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

      {/* Give Advance Modal */}
      {modalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-4 overflow-y-auto"
          role="dialog"
          aria-modal="true"
          aria-labelledby="give-advance-title"
        >
          <div className="bg-white border border-slate-200 rounded-2xl w-full max-w-lg shadow-2xl overflow-hidden my-auto">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
              <div>
                <h3 id="give-advance-title" className="font-serif text-base font-bold text-slate-900">
                  Give Staff Advance
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Approved immediately &amp; queued for monthly payroll auto-deduction
                </p>
              </div>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                aria-label="Close give advance modal"
                className="p-2 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleGiveAdvance} className="p-6 space-y-4 max-h-[82vh] overflow-y-auto">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Staff Member
                </label>
                <select
                  required
                  value={selectedUserId}
                  onChange={(e) => setSelectedUserId(e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-300 text-slate-900 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0E68B3]/20 focus:border-[#0E68B3]"
                >
                  <option value="">Select staff member...</option>
                  {staffList.map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.full_name} ({getDisplayEmpCode(u)})
                      {u.branches?.name ? ` · ${u.branches.name}` : ''}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Advance Amount (₹)
                  </label>
                  <input
                    type="number"
                    required
                    min="1"
                    step="1"
                    value={amountInput}
                    onChange={(e) => setAmountInput(e.target.value)}
                    placeholder="e.g. 2500"
                    className="w-full px-3 py-2 text-sm font-mono bg-white border border-slate-300 text-slate-900 placeholder:text-slate-400 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0E68B3]/20 focus:border-[#0E68B3]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Payment Mode
                  </label>
                  <select
                    value={paymentMode}
                    onChange={(e) => setPaymentMode(e.target.value as AdvancePaymentMode)}
                    className="w-full px-3 py-2 text-sm bg-white border border-slate-300 text-slate-900 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0E68B3]/20 focus:border-[#0E68B3]"
                  >
                    {ADVANCE_PAYMENT_MODES.map((m) => (
                      <option key={m} value={m}>
                        {m}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Advance Date
                  </label>
                  <input
                    type="date"
                    required
                    value={advanceDate}
                    onChange={(e) => setAdvanceDate(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono bg-white border border-slate-300 text-slate-900 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0E68B3]/20 focus:border-[#0E68B3]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Deduction Month (Payroll)
                  </label>
                  <input
                    type="month"
                    required
                    value={deductMonth}
                    onChange={(e) => setDeductMonth(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono bg-white border border-slate-300 text-slate-900 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0E68B3]/20 focus:border-[#0E68B3]"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Reason / Note
                </label>
                <textarea
                  rows={2}
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  placeholder="e.g. Medical emergency, cash handover voucher #104..."
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-300 text-slate-900 placeholder:text-slate-400 rounded-lg resize-none focus:outline-none focus:ring-2 focus:ring-[#0E68B3]/20 focus:border-[#0E68B3]"
                />
              </div>

              <AdvanceProofCaptureField
                theme="light"
                file={proofFile}
                previewUrl={proofPreviewUrl}
                onChange={(f, url) => {
                  setProofFile(f);
                  setProofPreviewUrl(url);
                }}
              />

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="px-4 py-2 rounded-lg border border-slate-200 bg-white text-slate-700 text-xs font-semibold hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#A31C1B] hover:bg-[#B92423] disabled:opacity-40 text-white text-xs font-semibold shadow-xs"
                >
                  {submitting ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      <span>Saving Advance...</span>
                    </>
                  ) : (
                    <>
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>Save &amp; Approve Advance</span>
                    </>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Photo Proof Viewer Modal */}
      <AdvancePhotoViewerModal
        theme="light"
        advance={viewingAdvance}
        onClose={() => setViewingAdvance(null)}
      />
    </div>
  );
}
