'use client';

import React, { useState } from 'react';
import { X, Loader2, AlertCircle, CalendarDays } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { getTodayLocalDate } from '@/lib/payroll';
import { calculateInclusiveDays } from '@/lib/staff-helpers';
import type { LeaveType } from '@/types/database';

interface ApplyLeaveModalProps {
  open: boolean;
  userId: string;
  onClose: () => void;
  onSubmitted: () => Promise<void>;
}

const LEAVE_TYPES: Array<{ value: LeaveType; label: string }> = [
  { value: 'casual', label: 'Casual Leave' },
  { value: 'paid', label: 'Paid Leave' },
  { value: 'sick', label: 'Sick Leave' },
  { value: 'unpaid', label: 'Unpaid Leave' },
];

export default function ApplyLeaveModal({
  open,
  userId,
  onClose,
  onSubmitted,
}: ApplyLeaveModalProps) {
  const today = getTodayLocalDate();
  const [leaveType, setLeaveType] = useState<LeaveType>('casual');
  const [startDate, setStartDate] = useState(today);
  const [endDate, setEndDate] = useState(today);
  const [reason, setReason] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!open) return null;

  const daysCount = calculateInclusiveDays(startDate, endDate);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!startDate || !endDate) {
      setError('Please choose both a start date and an end date.');
      return;
    }

    if (endDate < startDate || daysCount <= 0) {
      setError('End date must be on or after the start date.');
      return;
    }

    if (!reason.trim()) {
      setError('Please enter a brief reason for your leave request.');
      return;
    }

    setSubmitting(true);
    try {
      const { error: insertErr } = await supabase.from('leave_requests').insert({
        user_id: userId,
        leave_type: leaveType,
        start_date: startDate,
        end_date: endDate,
        days_count: daysCount,
        reason: reason.trim(),
        status: 'pending',
      });

      if (insertErr) throw insertErr;

      setReason('');
      setStartDate(today);
      setEndDate(today);
      setLeaveType('casual');
      await onSubmitted();
      onClose();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Unable to submit leave request. Please ensure the latest SQL migration has been run.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-900/55 backdrop-blur-sm sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="apply-leave-title"
    >
      <div className="bg-white w-full max-w-md rounded-t-3xl sm:rounded-2xl border border-slate-200 shadow-xl overflow-hidden">
        <div className="w-10 h-1 bg-slate-200 rounded-full mx-auto mt-3 sm:hidden" />

        <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
          <div>
            <h2 id="apply-leave-title" className="text-base font-bold text-slate-900">
              Apply for Leave
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Sent directly to your Admin / Manager for approval
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close leave form"
            className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 hover:text-slate-900 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          {error && (
            <div
              role="alert"
              className="flex items-start gap-2.5 p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700"
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          <div>
            <label
              htmlFor="leave-type-select"
              className="block text-xs font-semibold text-slate-700 mb-1.5"
            >
              Leave Type
            </label>
            <select
              id="leave-type-select"
              value={leaveType}
              onChange={(e) => setLeaveType(e.target.value as LeaveType)}
              className="w-full min-h-[44px] px-3.5 py-2.5 text-sm border border-slate-200 rounded-xl bg-white text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-[#15803D]"
            >
              {LEAVE_TYPES.map((lt) => (
                <option key={lt.value} value={lt.value}>
                  {lt.label}
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label
                htmlFor="leave-start-date"
                className="block text-xs font-semibold text-slate-700 mb-1.5"
              >
                Start Date
              </label>
              <input
                id="leave-start-date"
                type="date"
                required
                value={startDate}
                onChange={(e) => {
                  setStartDate(e.target.value);
                  if (e.target.value > endDate) {
                    setEndDate(e.target.value);
                  }
                }}
                className="w-full min-h-[44px] px-3 py-2 text-sm font-mono tabular-nums border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-[#15803D]"
              />
            </div>

            <div>
              <label
                htmlFor="leave-end-date"
                className="block text-xs font-semibold text-slate-700 mb-1.5"
              >
                End Date
              </label>
              <input
                id="leave-end-date"
                type="date"
                required
                min={startDate}
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
                className="w-full min-h-[44px] px-3 py-2 text-sm font-mono tabular-nums border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-[#15803D]"
              />
            </div>
          </div>

          <div className="flex items-center justify-between px-3.5 py-2.5 rounded-xl bg-emerald-50/80 border border-emerald-200/70 text-xs">
            <span className="text-emerald-900 font-medium flex items-center gap-1.5">
              <CalendarDays className="w-3.5 h-3.5 text-[#15803D]" />
              Requested Duration
            </span>
            <span className="font-mono tabular-nums font-bold text-[#0F5132]">
              {daysCount > 0 ? `${daysCount} ${daysCount === 1 ? 'day' : 'days'}` : 'Invalid range'}
            </span>
          </div>

          <div>
            <label
              htmlFor="leave-reason"
              className="block text-xs font-semibold text-slate-700 mb-1.5"
            >
              Reason
            </label>
            <textarea
              id="leave-reason"
              rows={3}
              required
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Briefly describe the reason for leave..."
              className="w-full px-3.5 py-2.5 text-sm border border-slate-200 rounded-xl resize-none focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-[#15803D]"
            />
          </div>

          <div className="flex items-center gap-2.5 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="flex-1 min-h-[46px] px-4 py-2.5 rounded-xl border border-slate-200 text-sm font-semibold text-slate-700 hover:bg-slate-50 transition-colors"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting || daysCount <= 0}
              className="flex-1 min-h-[46px] inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-[#0F5132] hover:bg-[#15803D] disabled:bg-slate-400 text-white text-sm font-semibold transition-colors"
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
      </div>
    </div>
  );
}
