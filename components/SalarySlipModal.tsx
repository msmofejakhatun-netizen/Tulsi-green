'use client';

import React, { useEffect, useState } from 'react';
import { X, Printer, CheckCircle2, Clock } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { formatCurrency, formatMonthLabel } from '@/lib/payroll';
import {
  DEFAULT_COMPANY_SETTINGS,
  getDisplayEmpCode,
  isSafeHttpUrl,
} from '@/lib/hr-letters';
import { formatAdvanceDate } from '@/lib/advances';
import type {
  CompanySettings,
  PayrollRecord,
  StaffAdvance,
  UserProfile,
} from '@/types/database';

export interface SalarySlipData {
  employee: UserProfile;
  monthYear: string;
  totalDays: number;
  presentDays: number;
  halfDays?: number;
  lateMarks?: number;
  overtimeHours: number;
  overtimePay?: number;
  baseEarnedPay?: number;
  deductions: number;
  netSalary: number;
  paymentStatus: 'paid' | 'pending';
  payrollRecord?: PayrollRecord | null;
  advanceItems?: StaffAdvance[];
}

interface SalarySlipModalProps {
  slip: SalarySlipData | null;
  companySettings?: CompanySettings | null;
  onClose: () => void;
  theme?: 'dark' | 'light';
}

export default function SalarySlipModal({
  slip,
  companySettings,
  onClose,
  theme = 'dark',
}: SalarySlipModalProps) {
  const isLight = theme === 'light';
  const [fetchedSettings, setFetchedSettings] = useState<CompanySettings | null>(null);
  const [fetchedAdvancesState, setFetchedAdvancesState] = useState<{
    key: string;
    items: StaffAdvance[];
  }>({ key: '', items: [] });

  useEffect(() => {
    if (!slip || companySettings) return;
    let active = true;
    void supabase
      .from('company_settings')
      .select('*')
      .eq('id', 1)
      .maybeSingle()
      .then(({ data }) => {
        if (active && data) {
          setFetchedSettings(data as CompanySettings);
        }
      });
    return () => {
      active = false;
    };
  }, [slip, companySettings]);

  useEffect(() => {
    if (!slip || slip.advanceItems !== undefined) return;
    let active = true;
    const targetKey = `${slip.employee.id}:${slip.monthYear}`;
    void supabase
      .from('staff_advances')
      .select('*')
      .eq('user_id', slip.employee.id)
      .eq('deduct_month', slip.monthYear)
      .in('status', ['approved', 'deducted'])
      .order('advance_date', { ascending: true })
      .then(({ data, error }) => {
        if (!active) return;
        setFetchedAdvancesState({
          key: targetKey,
          items: !error && data ? (data as StaffAdvance[]) : [],
        });
      });
    return () => {
      active = false;
    };
  }, [slip]);

  if (!slip) return null;

  const slipKey = `${slip.employee.id}:${slip.monthYear}`;
  const resolvedAdvances =
    slip.advanceItems ??
    (fetchedAdvancesState.key === slipKey ? fetchedAdvancesState.items : []);
  const advanceTotal = resolvedAdvances.reduce(
    (sum, adv) => sum + Number(adv.amount || 0),
    0
  );
  const otherDeductions = Math.max(
    0,
    Math.round((slip.deductions - advanceTotal) * 100) / 100
  );

  const company = companySettings || fetchedSettings || DEFAULT_COMPANY_SETTINGS;
  const hasLogo = isSafeHttpUrl(company.logo_url);
  const hasSignature = isSafeHttpUrl(company.signature_url);

  const basePayDisplay =
    slip.baseEarnedPay !== undefined
      ? slip.baseEarnedPay
      : Math.max(0, slip.netSalary + slip.deductions - (slip.overtimePay ?? 0));

  const overtimePayDisplay = slip.overtimePay ?? 0;

  return (
    <div
      className={`fixed inset-0 z-50 flex items-center justify-center p-4 overflow-y-auto ${
        isLight
          ? 'bg-slate-900/50 backdrop-blur-xs'
          : 'bg-[#06110C]/85 backdrop-blur-sm'
      }`}
      role="dialog"
      aria-modal="true"
      aria-labelledby="salary-slip-title"
    >
      <div
        className={`bg-white rounded-2xl w-full max-w-2xl overflow-hidden print-only-slip ${
          isLight
            ? 'border border-slate-200 shadow-2xl'
            : 'border border-white/[0.12] shadow-[0_16px_44px_rgba(0,0,0,0.65)]'
        }`}
      >
        {/* Modal Top Toolbar (hidden on print) */}
        <div
          className={`flex items-center justify-between px-6 py-4 border-b no-print ${
            isLight
              ? 'border-slate-200 bg-white'
              : 'border-white/[0.08] bg-[#171717]'
          }`}
        >
          <h2
            id="salary-slip-title"
            className={`font-serif text-base font-semibold ${
              isLight ? 'text-slate-900' : 'text-[#F5F5F0]'
            }`}
          >
            Employee Salary Slip
          </h2>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg bg-[#A31C1B] hover:bg-[#B92423] text-white text-xs font-semibold transition-colors whitespace-nowrap shrink-0"
            >
              <Printer className="w-4 h-4" />
              <span>Print / Save PDF</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className={`p-2 rounded-lg transition-colors ${
                isLight
                  ? 'text-slate-500 hover:text-slate-900 hover:bg-slate-100'
                  : 'text-[#9CA3AF] hover:text-[#F5F5F0] hover:bg-white/[0.08]'
              }`}
              aria-label="Close salary slip"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Printable Slip Body */}
        <div className="p-6 sm:p-8 space-y-6">
          {/* Header */}
          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 pb-5 border-b border-slate-200">
            <div>
              <div className="flex items-start gap-2.5">
                {hasLogo && company.logo_url ? (
                  /* eslint-disable-next-line @next/next/no-img-element */
                  <img
                    src={company.logo_url}
                    alt={company.company_name}
                    className="w-10 h-10 object-contain rounded-lg border border-slate-200 bg-white p-0.5 shrink-0"
                  />
                ) : (
                  <div className="w-9 h-9 rounded-lg bg-[#F7FAF3] border border-[#D9E5CC] flex items-center justify-center shrink-0 p-1">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src="/tulsi-leaf-mark.png"
                      alt="Tulsi Greens"
                      className="w-full h-full object-contain"
                    />
                  </div>
                )}
                <div>
                  <p className="text-base font-bold text-slate-900">{company.company_name}</p>
                  <p className="text-xs text-slate-500 max-w-xs">{company.address}</p>
                  {company.gst_cin && (
                    <p className="text-[11px] font-mono text-slate-400">
                      GSTIN/CIN: {company.gst_cin}
                    </p>
                  )}
                </div>
              </div>
            </div>

            <div className="sm:text-right">
              <p className="text-sm font-semibold text-slate-900">
                {formatMonthLabel(slip.monthYear)}
              </p>
              <div className="inline-flex items-center gap-1.5 text-xs font-medium mt-1">
                {slip.paymentStatus === 'paid' ? (
                  <span className="inline-flex items-center gap-1 text-emerald-700">
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    Paid
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 text-amber-700">
                    <Clock className="w-3.5 h-3.5" />
                    Pending Payout
                  </span>
                )}
              </div>
            </div>
          </div>

          {/* Employee Information Grid */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 text-xs">
            <div>
              <p className="text-slate-500">Employee Name</p>
              <p className="font-semibold text-slate-900 mt-0.5">{slip.employee.full_name}</p>
              <p className="text-[11px] font-mono text-slate-500">
                {getDisplayEmpCode(slip.employee)}
              </p>
            </div>
            <div>
              <p className="text-slate-500">Designation &amp; Pay Type</p>
              <p className="font-semibold text-slate-900 mt-0.5 capitalize">
                {slip.employee.designation || slip.employee.role} · {slip.employee.salary_type}
              </p>
            </div>
            <div>
              <p className="text-slate-500">Branch / Outlet</p>
              <p className="font-semibold text-slate-900 mt-0.5">
                {slip.employee.branches?.name || 'Unassigned'}
              </p>
            </div>
            <div>
              <p className="text-slate-500">Email</p>
              <p className="font-semibold text-slate-900 mt-0.5 truncate">
                {slip.employee.email}
              </p>
            </div>
          </div>

          {/* Attendance Breakdown */}
          <div className="border border-slate-200 rounded-lg overflow-hidden">
            <div className="bg-slate-50 px-4 py-2.5 border-b border-slate-200">
              <h3 className="text-xs font-semibold text-slate-700">Attendance Summary</h3>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-slate-200">
              <div className="p-3.5">
                <p className="text-xs text-slate-500">Days in Month</p>
                <p className="text-base font-semibold font-mono tabular-nums text-slate-900 mt-0.5">
                  {slip.totalDays}
                </p>
              </div>
              <div className="p-3.5">
                <p className="text-xs text-slate-500">Effective Present</p>
                <p className="text-base font-semibold font-mono tabular-nums text-slate-900 mt-0.5">
                  {slip.presentDays} days
                </p>
              </div>
              <div className="p-3.5">
                <p className="text-xs text-slate-500">Late / Half-Days</p>
                <p className="text-base font-semibold font-mono tabular-nums text-slate-900 mt-0.5">
                  {slip.lateMarks ?? 0} / {slip.halfDays ?? 0}
                </p>
              </div>
              <div className="p-3.5">
                <p className="text-xs text-slate-500">Overtime Hours</p>
                <p className="text-base font-semibold font-mono tabular-nums text-slate-900 mt-0.5">
                  {slip.overtimeHours} hrs
                </p>
              </div>
            </div>
          </div>

          {/* Earnings & Deductions Table */}
          <div className="border border-slate-200 rounded-lg overflow-hidden">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-600">
                <tr>
                  <th className="text-left font-semibold px-4 py-2.5">Component</th>
                  <th className="text-right font-semibold px-4 py-2.5">Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                <tr>
                  <td className="px-4 py-3 text-slate-700">
                    Configured Base Rate ({slip.employee.salary_type})
                  </td>
                  <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-700">
                    {formatCurrency(Number(slip.employee.base_salary || 0))}
                  </td>
                </tr>
                <tr>
                  <td className="px-4 py-3 text-slate-900 font-medium">
                    Pro-Rated Earned Base Pay
                  </td>
                  <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-900 font-medium">
                    {formatCurrency(basePayDisplay)}
                  </td>
                </tr>
                <tr>
                  <td className="px-4 py-3 text-slate-700">
                    Overtime Pay ({slip.overtimeHours} hrs)
                  </td>
                  <td className="px-4 py-3 text-right font-mono tabular-nums text-emerald-700">
                    + {formatCurrency(overtimePayDisplay)}
                  </td>
                </tr>
                {resolvedAdvances.length > 0 ? (
                  <>
                    {resolvedAdvances.map((adv) => (
                      <tr key={adv.id}>
                        <td className="px-4 py-3 text-slate-700">
                          <span className="font-medium text-slate-900">Advance Deduction</span>
                          <span className="text-xs text-slate-500">
                            {' '}
                            ({formatAdvanceDate(adv.advance_date)} · {adv.payment_mode}
                            {adv.reason ? ` — ${adv.reason}` : ''})
                          </span>
                        </td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums text-red-600 whitespace-nowrap">
                          - {formatCurrency(Number(adv.amount || 0))}
                        </td>
                      </tr>
                    ))}
                    {otherDeductions > 0 && (
                      <tr>
                        <td className="px-4 py-3 text-slate-700">Other Deductions</td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums text-red-600 whitespace-nowrap">
                          - {formatCurrency(otherDeductions)}
                        </td>
                      </tr>
                    )}
                  </>
                ) : (
                  <tr>
                    <td className="px-4 py-3 text-slate-700">Deductions</td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums text-red-600">
                      - {formatCurrency(slip.deductions)}
                    </td>
                  </tr>
                )}
              </tbody>
              <tfoot>
                <tr className="bg-slate-50 border-t border-slate-200">
                  <td className="px-4 py-3.5 text-sm font-bold text-slate-900">
                    Net Payable Salary
                  </td>
                  <td className="px-4 py-3.5 text-right text-lg font-bold font-mono tabular-nums text-slate-900">
                    {formatCurrency(slip.netSalary)}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pt-2 border-t border-slate-100">
            <p className="text-xs text-slate-400">
              System-generated salary statement from {company.company_name} · Verified against daily
              attendance records.
            </p>
            <div className="sm:text-right shrink-0">
              {hasSignature && company.signature_url && (
                /* eslint-disable-next-line @next/next/no-img-element */
                <img
                  src={company.signature_url}
                  alt="Authorized Signatory"
                  className="max-h-10 max-w-[120px] object-contain sm:ml-auto mb-1"
                />
              )}
              <p className="text-xs font-semibold text-slate-700">{company.hr_name}</p>
              <p className="text-[11px] text-slate-400">{company.hr_designation}</p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
