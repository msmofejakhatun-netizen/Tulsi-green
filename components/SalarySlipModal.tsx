'use client';

import React from 'react';
import { X, Printer, CheckCircle2, Clock, Leaf } from 'lucide-react';
import { formatCurrency, formatMonthLabel } from '@/lib/payroll';
import type { PayrollRecord, UserProfile } from '@/types/database';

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
}

interface SalarySlipModalProps {
  slip: SalarySlipData | null;
  onClose: () => void;
}

export default function SalarySlipModal({ slip, onClose }: SalarySlipModalProps) {
  if (!slip) return null;

  const basePayDisplay =
    slip.baseEarnedPay !== undefined
      ? slip.baseEarnedPay
      : Math.max(0, slip.netSalary + slip.deductions - (slip.overtimePay ?? 0));

  const overtimePayDisplay = slip.overtimePay ?? 0;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-sm p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="salary-slip-title"
    >
      <div className="bg-white border border-slate-200 rounded-xl w-full max-w-2xl shadow-xl print-only-slip">
        {/* Modal Top Toolbar (hidden on print) */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 no-print">
          <h2 id="salary-slip-title" className="text-base font-semibold text-slate-900">
            Employee Salary Slip
          </h2>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg bg-[#0F5132] hover:bg-[#15803D] text-white text-xs font-medium transition-colors whitespace-nowrap shrink-0"
            >
              <Printer className="w-4 h-4" />
              <span>Print / Save PDF</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-2 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100 transition-colors"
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
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-lg bg-[#0F5132] text-emerald-100 flex items-center justify-center">
                  <Leaf className="w-4 h-4" />
                </div>
                <div>
                  <p className="text-base font-bold text-slate-900">Tulsi Green</p>
                  <p className="text-xs text-slate-500">Smart Attendance &amp; Payroll · Payslip Statement</p>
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
            </div>
            <div>
              <p className="text-slate-500">Role &amp; Pay Type</p>
              <p className="font-semibold text-slate-900 mt-0.5 capitalize">
                {slip.employee.role} · {slip.employee.salary_type}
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
                <tr>
                  <td className="px-4 py-3 text-slate-700">Deductions</td>
                  <td className="px-4 py-3 text-right font-mono tabular-nums text-red-600">
                    - {formatCurrency(slip.deductions)}
                  </td>
                </tr>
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

          <p className="text-xs text-slate-400 text-center">
            System-generated salary statement from Tulsi Green · Verified against daily
            attendance records.
          </p>
        </div>
      </div>
    </div>
  );
}
