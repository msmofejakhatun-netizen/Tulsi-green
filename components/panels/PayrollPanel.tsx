'use client';

import React, { useEffect, useState, useCallback } from 'react';
import {
  FileText,
  Calculator,
  CheckCircle2,
  Clock,
  AlertCircle,
  Loader2,
  CalendarDays,
} from 'lucide-react';
import { supabase } from '@/lib/supabase';
import {
  computeEmployeePayroll,
  formatCurrency,
  formatMonthLabel,
  getCurrentMonthYear,
} from '@/lib/payroll';
import {
  DEFAULT_ATTENDANCE_RULES,
  normalizeAttendanceRules,
  type AttendanceRules,
} from '@/lib/attendance-rules';
import SalarySlipModal, { type SalarySlipData } from '@/components/SalarySlipModal';
import AdminStaffCalendarModal, {
  type AdminCalendarStaffTarget,
} from '@/components/AdminStaffCalendarModal';
import type {
  AttendanceLog,
  Branch,
  PayrollRecord,
  StaffAdvance,
  StaffShift,
  UserProfile,
} from '@/types/database';

interface PayrollPanelProps {
  canGenerate: boolean;
  canEditCalendar?: boolean;
}

export default function PayrollPanel({ canGenerate, canEditCalendar }: PayrollPanelProps) {
  const allowCalendarEdit = canEditCalendar ?? canGenerate;
  const [monthYear, setMonthYear] = useState(getCurrentMonthYear());
  const [branchFilter, setBranchFilter] = useState('all');

  const [users, setUsers] = useState<UserProfile[]>([]);
  const [branches, setBranches] = useState<Branch[]>([]);
  const [logs, setLogs] = useState<AttendanceLog[]>([]);
  const [shifts, setShifts] = useState<StaffShift[]>([]);
  const [rules, setRules] = useState<AttendanceRules>(DEFAULT_ATTENDANCE_RULES);
  const [savedPayrolls, setSavedPayrolls] = useState<PayrollRecord[]>([]);
  const [monthAdvances, setMonthAdvances] = useState<StaffAdvance[]>([]);
  const [deductionOverrides, setDeductionOverrides] = useState<Record<string, number>>({});

  const [loading, setLoading] = useState(true);
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [activeSlip, setActiveSlip] = useState<SalarySlipData | null>(null);
  const [calendarStaff, setCalendarStaff] = useState<AdminCalendarStaffTarget | null>(null);

  const loadPayrollData = useCallback(async () => {
    await Promise.resolve();
    setLoading(true);
    setError(null);
    try {
      const [y, m] = monthYear.split('-').map(Number);
      const lastDay = new Date(y, m, 0).getDate();
      const startDate = `${monthYear}-01`;
      const endDate = `${monthYear}-${String(lastDay).padStart(2, '0')}`;

      const [usersRes, branchesRes, logsRes, payrollsRes, advancesRes, settingsRes, shiftsRes] =
        await Promise.all([
          supabase.from('users').select('*, branches(*)').eq('is_active', true).order('full_name'),
          supabase.from('branches').select('*').order('name'),
          supabase
            .from('attendance_logs')
            .select('*')
            .gte('date', startDate)
            .lte('date', endDate),
          supabase.from('payrolls').select('*').eq('month_year', monthYear),
          supabase
            .from('staff_advances')
            .select('*')
            .eq('deduct_month', monthYear)
            .in('status', ['approved', 'deducted'])
            .order('advance_date', { ascending: true }),
          supabase.from('app_settings').select('*').eq('id', 1).maybeSingle(),
          supabase
            .from('staff_shifts')
            .select('*')
            .gte('shift_date', startDate)
            .lte('shift_date', endDate),
        ]);

      if (usersRes.error) throw usersRes.error;
      if (branchesRes.error) throw branchesRes.error;
      if (logsRes.error) throw logsRes.error;
      if (payrollsRes.error) throw payrollsRes.error;

      const loadedUsers = (usersRes.data as UserProfile[]) ?? [];
      const loadedPayrolls = (payrollsRes.data as PayrollRecord[]) ?? [];
      const loadedAdvances = !advancesRes.error
        ? ((advancesRes.data as StaffAdvance[]) ?? [])
        : [];

      setUsers(loadedUsers);
      setBranches((branchesRes.data as Branch[]) ?? []);
      setLogs((logsRes.data as AttendanceLog[]) ?? []);
      setShifts(!shiftsRes.error ? ((shiftsRes.data as StaffShift[]) ?? []) : []);
      if (!settingsRes.error && settingsRes.data) {
        setRules(normalizeAttendanceRules(settingsRes.data as Partial<AttendanceRules>));
      }
      setSavedPayrolls(loadedPayrolls);
      setMonthAdvances(loadedAdvances);

      const approvedByUser: Record<string, number> = {};
      for (const adv of loadedAdvances) {
        if (adv.status === 'approved') {
          approvedByUser[adv.user_id] =
            (approvedByUser[adv.user_id] || 0) + Number(adv.amount || 0);
        }
      }

      const initialDeductions: Record<string, number> = {};
      for (const u of loadedUsers) {
        const saved = loadedPayrolls.find((p) => p.user_id === u.id);
        const pendingApproved = approvedByUser[u.id] || 0;
        if (saved) {
          initialDeductions[u.id] = Number(saved.deductions || 0) + pendingApproved;
        } else if (pendingApproved > 0) {
          initialDeductions[u.id] = pendingApproved;
        }
      }
      setDeductionOverrides(initialDeductions);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load payroll data.');
    } finally {
      setLoading(false);
    }
  }, [monthYear]);

  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => {
      if (active) return loadPayrollData();
    });
    return () => {
      active = false;
    };
  }, [loadPayrollData]);

  const filteredUsers = users.filter(
    (u) => branchFilter === 'all' || u.branch_id === branchFilter
  );

  const computedRows = filteredUsers.map((user) => {
    const existing = savedPayrolls.find((p) => p.user_id === user.id) || null;
    const userAdvances = monthAdvances.filter((a) => a.user_id === user.id);
    const pendingAdvanceTotal = userAdvances
      .filter((a) => a.status === 'approved')
      .reduce((acc, a) => acc + Number(a.amount || 0), 0);
    const totalMonthAdvance = userAdvances.reduce(
      (acc, a) => acc + Number(a.amount || 0),
      0
    );
    const deductions =
      deductionOverrides[user.id] ??
      (existing ? Number(existing.deductions || 0) : pendingAdvanceTotal);
    const summary = computeEmployeePayroll(user, logs, monthYear, {
      deductions,
      rules,
      shifts,
    });
    return { user, summary, existing, userAdvances, totalMonthAdvance };
  });

  const totalNetPayroll = computedRows.reduce((acc, r) => acc + r.summary.netSalary, 0);

  const handleGeneratePayroll = async () => {
    if (!canGenerate || computedRows.length === 0) return;
    setGenerating(true);
    setError(null);
    setFeedback(null);

    try {
      const payload = computedRows.map(({ user, summary, existing }) => ({
        user_id: user.id,
        month_year: monthYear,
        total_days: summary.totalDaysInMonth,
        present_days: summary.effectivePresentDays,
        overtime_hours: summary.overtimeHours,
        deductions: summary.deductions,
        net_salary: summary.netSalary,
        payment_status: existing?.payment_status ?? 'pending',
      }));

      const { error: upsertErr } = await supabase
        .from('payrolls')
        .upsert(payload, { onConflict: 'user_id,month_year' });

      if (upsertErr) throw upsertErr;

      // Mark included approved advances for this month as deducted so they aren't double-deducted
      const approvedIdsToDeduct = computedRows.flatMap(({ userAdvances }) =>
        userAdvances.filter((a) => a.status === 'approved').map((a) => a.id)
      );

      if (approvedIdsToDeduct.length > 0) {
        await supabase
          .from('staff_advances')
          .update({ status: 'deducted', updated_at: new Date().toISOString() })
          .in('id', approvedIdsToDeduct);
      }

      setFeedback(
        `Processed payroll for ${payload.length} employees for ${formatMonthLabel(monthYear)}${
          approvedIdsToDeduct.length > 0
            ? ` and deducted ${approvedIdsToDeduct.length} approved advance(s).`
            : '.'
        }`
      );
      await loadPayrollData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to process payroll.');
    } finally {
      setGenerating(false);
    }
  };

  const handleTogglePaymentStatus = async (record: PayrollRecord) => {
    if (!canGenerate) return;
    const nextStatus = record.payment_status === 'paid' ? 'pending' : 'paid';
    setError(null);
    try {
      const { error: updateErr } = await supabase
        .from('payrolls')
        .update({ payment_status: nextStatus })
        .eq('id', record.id);
      if (updateErr) throw updateErr;
      setSavedPayrolls((prev) =>
        prev.map((p) => (p.id === record.id ? { ...p, payment_status: nextStatus } : p))
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update payment status.');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="font-serif text-xl font-bold text-[#F5F5F0]">Automated Payroll Engine</h2>
          <p className="text-sm text-[#9CA3AF] mt-0.5">
            Formula: (Base Salary / Days in Month) × Effective Present Days + Overtime − Deductions
          </p>
        </div>

        {canGenerate && (
          <button
            type="button"
            onClick={handleGeneratePayroll}
            disabled={generating || loading || computedRows.length === 0}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-[#A31C1B] hover:bg-[#B92423] disabled:opacity-40 text-[#F5F5F0] text-xs font-semibold transition-colors whitespace-nowrap shrink-0 self-start sm:self-auto"
          >
            {generating ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Calculator className="w-4 h-4" />
            )}
            <span>Generate / Process Payroll</span>
          </button>
        )}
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

      {/* Controls & Summary Strip */}
      <div className="bg-[#171717] border border-white/[0.08] shadow-[0_10px_28px_rgba(0,0,0,0.4)] rounded-xl p-4 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-3">
          <div>
            <label className="block text-[11px] font-medium text-[#9CA3AF] mb-1">
              Pay Period
            </label>
            <input
              type="month"
              value={monthYear}
              onChange={(e) => setMonthYear(e.target.value)}
              className="px-3 py-1.5 text-xs font-mono bg-[#0D1410] border border-[#F5F5F0]/14 text-[#F5F5F0] rounded-lg focus:outline-none focus:border-[#4D7C3E]"
            />
          </div>

          <div>
            <label className="block text-[11px] font-medium text-[#9CA3AF] mb-1">
              Branch Filter
            </label>
            <select
              value={branchFilter}
              onChange={(e) => setBranchFilter(e.target.value)}
              className="px-3 py-1.5 text-xs bg-[#0D1410] border border-[#F5F5F0]/14 text-[#F5F5F0] rounded-lg focus:outline-none focus:border-[#4D7C3E]"
            >
              <option value="all" className="bg-[#171717] text-[#F5F5F0]">All Branches</option>
              {branches.map((b) => (
                <option key={b.id} value={b.id} className="bg-[#171717] text-[#F5F5F0]">
                  {b.name}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="flex items-center gap-6 text-right">
          <div>
            <p className="text-xs text-[#9CA3AF]">Employees Included</p>
            <p className="text-base font-bold font-mono tabular-nums text-[#F5F5F0]">
              {computedRows.length}
            </p>
          </div>
          <div className="pl-6 border-l border-white/[0.08]">
            <p className="text-xs text-[#9CA3AF]">Total Net Payout ({formatMonthLabel(monthYear)})</p>
            <p className="text-lg font-bold font-mono tabular-nums text-[#86EFAC]">
              {formatCurrency(totalNetPayroll)}
            </p>
          </div>
        </div>
      </div>

      {/* Payroll Table */}
      <div className="bg-[#171717] border border-white/[0.08] shadow-[0_10px_28px_rgba(0,0,0,0.4)] rounded-xl overflow-hidden">
        {loading ? (
          <div className="p-6 space-y-3">
            {[1, 2, 3, 4].map((r) => (
              <div key={r} className="h-12 bg-white/[0.05] rounded-lg animate-pulse" />
            ))}
          </div>
        ) : computedRows.length === 0 ? (
          <div className="p-10 text-center">
            <p className="text-sm font-medium text-[#D1D5DB]">No active employees to calculate</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-[#0D1410] border-b border-white/[0.08] text-xs text-[#9CA3AF]">
                <tr>
                  <th className="text-left font-semibold px-4 py-3">Employee</th>
                  <th className="text-right font-semibold px-4 py-3">Base Rate</th>
                  <th className="text-right font-semibold px-4 py-3">Present / Half / Late</th>
                  <th className="text-right font-semibold px-4 py-3">Overtime</th>
                  <th className="text-right font-semibold px-4 py-3">Deductions</th>
                  <th className="text-right font-semibold px-4 py-3">Net Salary</th>
                  <th className="text-left font-semibold px-4 py-3">Payout Status</th>
                  <th className="text-right font-semibold px-4 py-3">Slip</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.06]">
                {computedRows.map(({ user, summary, existing, userAdvances, totalMonthAdvance }) => (
                  <tr key={user.id} className="hover:bg-white/[0.03] transition-colors">
                    <td className="px-4 py-3">
                      <button
                        type="button"
                        onClick={() => setCalendarStaff(user)}
                        title="Open monthly attendance calendar"
                        className="group text-left"
                      >
                        <p className="font-semibold text-[#F5F5F0] group-hover:text-[#86EFAC] inline-flex items-center gap-1.5 transition-colors">
                          <span>{user.full_name}</span>
                          <CalendarDays className="w-3.5 h-3.5 text-[#9CA3AF] group-hover:text-[#86EFAC] shrink-0" />
                        </p>
                        <p className="text-xs text-[#9CA3AF]">
                          {user.branches?.name || 'Unassigned'} · {user.salary_type}
                        </p>
                      </button>
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums text-xs text-[#D1D5DB]">
                      {formatCurrency(Number(user.base_salary || 0))}
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums text-xs text-[#D1D5DB]">
                      <span className="font-semibold text-[#F5F5F0]">
                        {summary.effectivePresentDays}
                      </span>
                      <span className="text-[#9CA3AF]">
                        /{summary.totalDaysInMonth}d
                      </span>
                      <div className="text-[11px] text-[#9CA3AF]">
                        H:{summary.halfDayCount} · L:{summary.lateCount}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums text-xs text-[#D1D5DB]">
                      <div>{summary.overtimeHours}h</div>
                      <div className="text-[11px] text-[#6EE7B7]">
                        +{formatCurrency(summary.overtimePay)}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <input
                        type="number"
                        min="0"
                        step="50"
                        disabled={!canGenerate}
                        value={summary.deductions}
                        onChange={(e) =>
                          setDeductionOverrides((prev) => ({
                            ...prev,
                            [user.id]: Math.max(0, Number(e.target.value || 0)),
                          }))
                        }
                        className="w-24 text-right px-2 py-1 text-xs font-mono tabular-nums bg-[#0D1410] border border-[#F5F5F0]/14 text-[#F5F5F0] rounded-md disabled:opacity-50 focus:outline-none focus:border-[#4D7C3E]"
                      />
                      {totalMonthAdvance > 0 && (
                        <div className="text-[11px] font-mono tabular-nums text-[#86EFAC] mt-1">
                          Advance: {formatCurrency(totalMonthAdvance)} ({userAdvances.length})
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums text-sm font-bold text-[#F5F5F0]">
                      {formatCurrency(summary.netSalary)}
                    </td>
                    <td className="px-4 py-3 text-xs">
                      {existing ? (
                        canGenerate ? (
                          <button
                            type="button"
                            onClick={() => handleTogglePaymentStatus(existing)}
                            className={`inline-flex items-center gap-1 font-medium hover:underline ${
                              existing.payment_status === 'paid'
                                ? 'text-[#6EE7B7]'
                                : 'text-amber-300'
                            }`}
                          >
                            {existing.payment_status === 'paid' ? (
                              <CheckCircle2 className="w-3.5 h-3.5" />
                            ) : (
                              <Clock className="w-3.5 h-3.5" />
                            )}
                            <span className="capitalize">{existing.payment_status}</span>
                          </button>
                        ) : (
                          <span
                            className={`font-medium capitalize ${
                              existing.payment_status === 'paid'
                                ? 'text-[#6EE7B7]'
                                : 'text-amber-300'
                            }`}
                          >
                            {existing.payment_status}
                          </span>
                        )
                      ) : (
                        <span className="text-[#6B7280]">Draft</span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <button
                        type="button"
                        onClick={() =>
                          setActiveSlip({
                            employee: user,
                            monthYear,
                            totalDays: summary.totalDaysInMonth,
                            presentDays: summary.effectivePresentDays,
                            halfDays: summary.halfDayCount,
                            lateMarks: summary.lateCount,
                            overtimeHours: summary.overtimeHours,
                            overtimePay: summary.overtimePay,
                            baseEarnedPay: summary.baseEarnedPay,
                            deductions: summary.deductions,
                            netSalary: summary.netSalary,
                            paymentStatus: existing?.payment_status ?? 'pending',
                            payrollRecord: existing,
                            advanceItems: userAdvances,
                          })
                        }
                        className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-white/[0.08] bg-white/[0.05] hover:bg-white/[0.1] text-[#D1D5DB] text-xs font-medium transition-colors whitespace-nowrap"
                      >
                        <FileText className="w-3.5 h-3.5" />
                        <span>Salary Slip</span>
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <SalarySlipModal slip={activeSlip} onClose={() => setActiveSlip(null)} />

      <AdminStaffCalendarModal
        open={Boolean(calendarStaff)}
        staff={calendarStaff}
        initialMonth={monthYear}
        canEdit={allowCalendarEdit}
        onClose={() => setCalendarStaff(null)}
        onAttendanceSaved={() => void loadPayrollData()}
      />
    </div>
  );
}
