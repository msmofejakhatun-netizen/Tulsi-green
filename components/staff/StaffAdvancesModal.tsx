'use client';

import React, { useMemo, useState } from 'react';
import {
  X,
  Plus,
  Banknote,
  Eye,
  Loader2,
  CheckCircle2,
  AlertCircle,
  ChevronLeft,
} from 'lucide-react';
import { supabase } from '@/lib/supabase';
import {
  formatCurrency,
  formatMonthLabel,
  getCurrentMonthYear,
  getTodayLocalDate,
} from '@/lib/payroll';
import { isSafeHttpUrl } from '@/lib/hr-letters';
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
  StaffAdvance,
  UserProfile,
} from '@/types/database';

interface StaffAdvancesModalProps {
  open: boolean;
  profile: UserProfile;
  advances: StaffAdvance[];
  onClose: () => void;
  onRefresh: () => Promise<void> | void;
}

export default function StaffAdvancesModal({
  open,
  profile,
  advances,
  onClose,
  onRefresh,
}: StaffAdvancesModalProps) {
  const [viewMode, setViewMode] = useState<'list' | 'request'>('list');
  const [amountInput, setAmountInput] = useState('');
  const [deductMonth, setDeductMonth] = useState(getCurrentMonthYear());
  const [paymentMode, setPaymentMode] = useState<AdvancePaymentMode>('UPI');
  const [reason, setReason] = useState('');
  const [proofFile, setProofFile] = useState<File | Blob | null>(null);
  const [proofPreviewUrl, setProofPreviewUrl] = useState<string | null>(null);

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [viewingAdvance, setViewingAdvance] = useState<StaffAdvance | null>(null);

  const currentMonth = getCurrentMonthYear();
  const summary = useMemo(
    () => summarizeAdvances(advances, currentMonth),
    [advances, currentMonth]
  );

  if (!open) return null;

  const resetForm = () => {
    if (proofPreviewUrl && proofPreviewUrl.startsWith('blob:')) {
      URL.revokeObjectURL(proofPreviewUrl);
    }
    setAmountInput('');
    setDeductMonth(getCurrentMonthYear());
    setPaymentMode('UPI');
    setReason('');
    setProofFile(null);
    setProofPreviewUrl(null);
  };

  const handleSubmitRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    const numericAmount = Number(amountInput);
    if (!Number.isFinite(numericAmount) || numericAmount <= 0) {
      setError('Please enter a valid advance amount greater than ₹0.');
      return;
    }
    if (!/^\d{4}-\d{2}$/.test(deductMonth)) {
      setError('Please select a valid deduction month.');
      return;
    }

    setSubmitting(true);
    setError(null);
    setSuccessMessage(null);

    try {
      let uploadedPhotoUrl: string | null = null;
      if (proofFile) {
        uploadedPhotoUrl = await uploadAdvanceProof(proofFile, {
          organizationId: profile.organization_id,
          userId: profile.id,
        });
      }

      const insertPayload: Record<string, unknown> = {
        user_id: profile.id,
        branch_id: profile.branch_id ?? null,
        amount: Math.round(numericAmount * 100) / 100,
        advance_date: getTodayLocalDate(),
        deduct_month: deductMonth,
        payment_mode: paymentMode,
        reason: reason.trim(),
        photo_url: uploadedPhotoUrl,
        status: 'pending',
        created_by: profile.id,
        ...(profile.organization_id ? { organization_id: profile.organization_id } : {}),
      };

      let { error: insertErr } = await supabase
        .from('staff_advances')
        .insert(insertPayload);

      if (insertErr && insertErr.code === 'PGRST204') {
        const cleanedPayload = { ...insertPayload };
        let retried = false;
        for (const optionalCol of ['organization_id', 'branch_id']) {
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

      resetForm();
      setViewMode('list');
      setSuccessMessage('Advance request submitted to Admin/Manager for approval.');
      await onRefresh();
    } catch (err) {
      setError(formatSupabaseError(err, 'Unable to submit advance request.'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <>
      <div
        className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-[#06110C]/80 backdrop-blur-sm sm:p-4"
        role="dialog"
        aria-modal="true"
        aria-labelledby="staff-advances-title"
      >
        <div className="bg-[#171717] w-full max-w-md max-h-[88vh] rounded-t-3xl sm:rounded-2xl border border-white/[0.08] shadow-[0_12px_36px_rgba(0,0,0,0.6)] flex flex-col overflow-hidden">
          <div className="w-10 h-1 bg-white/15 rounded-full mx-auto mt-3 sm:hidden" />

          {/* Modal Header */}
          <div className="px-5 py-4 border-b border-white/[0.08] flex items-center justify-between gap-3 shrink-0">
            <div className="flex items-center gap-2 min-w-0">
              {viewMode === 'request' && (
                <button
                  type="button"
                  onClick={() => {
                    setError(null);
                    setViewMode('list');
                  }}
                  aria-label="Back to advances list"
                  className="p-1.5 rounded-lg text-[#9CA3AF] hover:bg-white/[0.06] hover:text-[#F5F5F0]"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
              )}
              <div className="min-w-0">
                <h2 id="staff-advances-title" className="font-serif text-base font-bold text-[#F5F5F0] truncate">
                  {viewMode === 'request' ? 'Request Salary Advance' : 'My Salary Advances'}
                </h2>
                <p className="text-xs text-[#9CA3AF] mt-0.5 truncate">
                  {viewMode === 'request'
                    ? 'Submit an advance request for Admin approval'
                    : 'Current month total, proof photos & payroll deduction status'}
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={onClose}
              aria-label="Close advances modal"
              className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl text-[#9CA3AF] hover:bg-white/[0.06] hover:text-[#F5F5F0] transition-colors shrink-0"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          <div className="overflow-y-auto flex-1 p-5 space-y-4">
            {successMessage && (
              <div className="flex items-center gap-2 p-3 rounded-xl bg-[#0F3322] border border-[#4D7C3E]/40 text-xs text-[#6EE7B7]">
                <CheckCircle2 className="w-4 h-4 shrink-0 text-[#86EFAC]" />
                <span>{successMessage}</span>
              </div>
            )}

            {error && (
              <div className="flex items-center gap-2 p-3 rounded-xl bg-[#A31C1B]/15 border border-[#A31C1B]/45 text-xs text-[#FCA5A5]">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{error}</span>
              </div>
            )}

            {viewMode === 'list' ? (
              <>
                {/* Monthly Summary Cards */}
                <div className="grid grid-cols-2 gap-3">
                  <div className="rounded-2xl bg-[#0F3322]/70 border border-[#4D7C3E]/35 p-3.5">
                    <p className="text-[11px] font-medium text-[#86EFAC]">
                      Taken ({formatMonthLabel(currentMonth)})
                    </p>
                    <p className="text-lg font-bold font-mono tabular-nums text-[#F5F5F0] mt-1">
                      {formatCurrency(summary.totalGivenThisMonth)}
                    </p>
                  </div>
                  <div className="rounded-2xl bg-[#0D1410] border border-white/[0.08] p-3.5">
                    <p className="text-[11px] font-medium text-[#9CA3AF]">
                      Pending Deduction
                    </p>
                    <p className="text-lg font-bold font-mono tabular-nums text-[#F5F5F0] mt-1">
                      {formatCurrency(summary.pendingDeduction)}
                    </p>
                  </div>
                </div>

                {/* Request Advance CTA */}
                <button
                  type="button"
                  onClick={() => {
                    setError(null);
                    setSuccessMessage(null);
                    setViewMode('request');
                  }}
                  className="w-full min-h-[44px] px-4 py-2.5 rounded-xl bg-[#A31C1B] hover:bg-[#B92423] text-[#F5F5F0] text-xs font-semibold inline-flex items-center justify-center gap-2 transition-colors"
                >
                  <Plus className="w-4 h-4" />
                  <span>Request Advance</span>
                </button>

                {/* Past Advances List */}
                {advances.length === 0 ? (
                  <div className="py-10 text-center space-y-2 border border-dashed border-white/[0.12] rounded-2xl bg-[#0D1410]/60">
                    <Banknote className="w-8 h-8 text-[#6B7280] mx-auto" />
                    <p className="text-sm font-semibold text-[#F5F5F0]">No advance history yet</p>
                    <p className="text-xs text-[#9CA3AF] px-6 leading-relaxed">
                      Advances given by your manager or requested here will show up with photo
                      proof and payroll deduction tracking.
                    </p>
                  </div>
                ) : (
                  <div className="space-y-3">
                    {advances.map((adv) => {
                      const statusMeta = getAdvanceStatusStyle(adv.status);
                      const modeClass = getPaymentModeStyle(adv.payment_mode);
                      const hasPhoto = isSafeHttpUrl(adv.photo_url);

                      return (
                        <div
                          key={adv.id}
                          className="rounded-2xl border border-white/[0.08] bg-[#0D1410] p-3.5 space-y-2.5"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div>
                              <p className="text-base font-bold font-mono tabular-nums text-[#F5F5F0]">
                                {formatCurrency(Number(adv.amount || 0))}
                              </p>
                              <p className="text-[11px] font-mono text-[#9CA3AF] mt-0.5">
                                {formatAdvanceDate(adv.advance_date)} · Deduct:{' '}
                                {formatMonthLabel(adv.deduct_month)}
                              </p>
                            </div>
                            <span
                              className={`text-[11px] font-semibold px-2.5 py-0.5 rounded-full border ${statusMeta.badgeClass}`}
                            >
                              {statusMeta.label}
                            </span>
                          </div>

                          {adv.reason && (
                            <p className="text-xs text-[#D1D5DB] leading-relaxed">{adv.reason}</p>
                          )}

                          <div className="flex items-center justify-between gap-2 pt-2 border-t border-white/[0.06]">
                            <span
                              className={`text-[11px] font-semibold px-2.5 py-0.5 rounded-full border ${modeClass}`}
                            >
                              {adv.payment_mode}
                            </span>

                            {hasPhoto && adv.photo_url ? (
                              <button
                                type="button"
                                onClick={() => setViewingAdvance(adv)}
                                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#0F3322] hover:bg-[#1F5E3B] border border-[#4D7C3E]/35 text-[#86EFAC] text-xs font-semibold transition-colors"
                              >
                                <Eye className="w-3.5 h-3.5" />
                                <span>View Photo Proof</span>
                              </button>
                            ) : (
                              <span className="text-[11px] text-[#6B7280]">No photo attached</span>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </>
            ) : (
              <form onSubmit={handleSubmitRequest} className="space-y-4">
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-[#D1D5DB] mb-1">
                      Amount Needed (₹)
                    </label>
                    <input
                      type="number"
                      required
                      min="1"
                      step="1"
                      value={amountInput}
                      onChange={(e) => setAmountInput(e.target.value)}
                      placeholder="e.g. 2000"
                      className="w-full px-3 py-2 text-sm font-mono bg-[#0D1410] text-[#F5F5F0] placeholder:text-[#6B7280] border border-[#F5F5F0]/14 rounded-xl focus:outline-none focus:border-[#4D7C3E]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#D1D5DB] mb-1">
                      Preferred Mode
                    </label>
                    <select
                      value={paymentMode}
                      onChange={(e) => setPaymentMode(e.target.value as AdvancePaymentMode)}
                      className="w-full px-3 py-2 text-sm border border-[#F5F5F0]/14 rounded-xl bg-[#0D1410] text-[#F5F5F0] focus:outline-none focus:border-[#4D7C3E]"
                    >
                      {ADVANCE_PAYMENT_MODES.map((m) => (
                        <option key={m} value={m} className="bg-[#171717] text-[#F5F5F0]">
                          {m}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#D1D5DB] mb-1">
                    Salary Deduction Month
                  </label>
                  <input
                    type="month"
                    required
                    value={deductMonth}
                    onChange={(e) => setDeductMonth(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono bg-[#0D1410] text-[#F5F5F0] border border-[#F5F5F0]/14 rounded-xl focus:outline-none focus:border-[#4D7C3E]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#D1D5DB] mb-1">
                    Reason / Note
                  </label>
                  <textarea
                    rows={2}
                    required
                    value={reason}
                    onChange={(e) => setReason(e.target.value)}
                    placeholder="Briefly explain why you need this salary advance..."
                    className="w-full px-3 py-2 text-sm bg-[#0D1410] text-[#F5F5F0] placeholder:text-[#6B7280] border border-[#F5F5F0]/14 rounded-xl resize-none focus:outline-none focus:border-[#4D7C3E]"
                  />
                </div>

                <AdvanceProofCaptureField
                  file={proofFile}
                  previewUrl={proofPreviewUrl}
                  label="Supporting Photo / Voucher (Optional)"
                  onChange={(f, url) => {
                    setProofFile(f);
                    setProofPreviewUrl(url);
                  }}
                />

                <div className="flex items-center gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setViewMode('list')}
                    className="flex-1 min-h-[44px] px-4 py-2 rounded-xl border border-white/[0.08] bg-white/[0.04] text-[#D1D5DB] text-xs font-semibold hover:bg-white/[0.08]"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={submitting}
                    className="flex-1 min-h-[44px] px-4 py-2 rounded-xl bg-[#A31C1B] hover:bg-[#B92423] disabled:bg-white/10 disabled:text-[#6B7280] text-[#F5F5F0] text-xs font-semibold inline-flex items-center justify-center gap-2"
                  >
                    {submitting ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        <span>Submitting...</span>
                      </>
                    ) : (
                      <span>Submit Request</span>
                    )}
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      </div>

      <AdvancePhotoViewerModal
        advance={viewingAdvance}
        onClose={() => setViewingAdvance(null)}
      />
    </>
  );
}
