'use client';

import React from 'react';
import { X, FileText, ChevronRight } from 'lucide-react';
import { formatCurrency, formatMonthLabel } from '@/lib/payroll';
import type { PayrollRecord, UserProfile } from '@/types/database';
import type { SalarySlipData } from '@/components/SalarySlipModal';

interface StaffPayslipsModalProps {
  open: boolean;
  profile: UserProfile;
  payrolls: PayrollRecord[];
  onClose: () => void;
  onSelectSlip: (slip: SalarySlipData) => void;
}

export default function StaffPayslipsModal({
  open,
  profile,
  payrolls,
  onClose,
  onSelectSlip,
}: StaffPayslipsModalProps) {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-900/55 backdrop-blur-sm sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="staff-payslips-title"
    >
      <div className="bg-white w-full max-w-md max-h-[85vh] rounded-t-3xl sm:rounded-2xl border border-slate-200 shadow-xl flex flex-col overflow-hidden">
        <div className="w-10 h-1 bg-slate-200 rounded-full mx-auto mt-3 sm:hidden" />

        <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between shrink-0">
          <div>
            <h2 id="staff-payslips-title" className="text-base font-bold text-slate-900">
              My Salary Slips
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Processed monthly payroll records
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close salary slips"
            className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 hover:text-slate-900 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="overflow-y-auto flex-1">
          {payrolls.length === 0 ? (
            <div className="p-10 text-center space-y-2">
              <FileText className="w-8 h-8 text-slate-300 mx-auto" />
              <p className="text-sm font-semibold text-slate-700">No payslips available yet</p>
              <p className="text-xs text-slate-500 leading-relaxed">
                Once payroll is processed for your account in Supabase, monthly salary slips will
                appear here.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {payrolls.map((slip) => (
                <button
                  key={slip.id}
                  type="button"
                  onClick={() => {
                    onClose();
                    onSelectSlip({
                      employee: profile,
                      monthYear: slip.month_year,
                      totalDays: slip.total_days,
                      presentDays: Number(slip.present_days),
                      overtimeHours: Number(slip.overtime_hours),
                      deductions: Number(slip.deductions),
                      netSalary: Number(slip.net_salary),
                      paymentStatus: slip.payment_status,
                      payrollRecord: slip,
                    });
                  }}
                  className="w-full text-left px-5 py-4 hover:bg-slate-50 active:bg-slate-100 transition-colors flex items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-slate-900">
                      {formatMonthLabel(slip.month_year)}
                    </p>
                    <p className="text-xs text-slate-500 font-mono tabular-nums mt-0.5">
                      {slip.present_days}/{slip.total_days}d · OT {slip.overtime_hours}h
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <div className="text-right">
                      <p className="text-sm font-bold font-mono tabular-nums text-slate-900">
                        {formatCurrency(Number(slip.net_salary))}
                      </p>
                      <p
                        className={`text-[11px] font-semibold capitalize ${
                          slip.payment_status === 'paid' ? 'text-emerald-700' : 'text-amber-700'
                        }`}
                      >
                        {slip.payment_status}
                      </p>
                    </div>
                    <ChevronRight className="w-4 h-4 text-slate-400" />
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
