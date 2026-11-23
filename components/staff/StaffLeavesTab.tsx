'use client';

import React, { useState } from 'react';
import {
  Plus,
  RefreshCw,
  CalendarOff,
  Trash2,
  Loader2,
  CalendarDays,
} from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { computeLeaveSummary, formatShortDate } from '@/lib/staff-helpers';
import type { LeaveBalance, LeaveRequest } from '@/types/database';

interface StaffLeavesTabProps {
  leaveBalance: LeaveBalance | null;
  leaveRequests: LeaveRequest[];
  loading: boolean;
  refreshing: boolean;
  onRefresh: () => void;
  onOpenApplyModal: () => void;
}

export default function StaffLeavesTab({
  leaveBalance,
  leaveRequests,
  loading,
  refreshing,
  onRefresh,
  onOpenApplyModal,
}: StaffLeavesTabProps) {
  const [subTab, setSubTab] = useState<'requests' | 'balance'>('balance');
  const [cancellingId, setCancellingId] = useState<string | null>(null);

  const categories = computeLeaveSummary(leaveBalance, leaveRequests);

  const handleCancelPending = async (requestId: string) => {
    setCancellingId(requestId);
    try {
      const { error } = await supabase.from('leave_requests').delete().eq('id', requestId);
      if (error) throw error;
      onRefresh();
    } catch {
      // Handled via refresh if needed
    } finally {
      setCancellingId(null);
    }
  };

  return (
    <div className="space-y-4 pb-16">
      {/* Sticky Header */}
      <header className="sticky top-0 z-20 bg-white/95 backdrop-blur-md border-b border-slate-200 px-4 pt-3 pb-3 space-y-3">
        <div className="flex items-center justify-between">
          <h1 className="text-base font-bold text-slate-900">Leaves</h1>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={onRefresh}
              disabled={refreshing}
              aria-label="Refresh leaves"
              className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl text-slate-600 hover:bg-slate-100 transition-colors"
            >
              <RefreshCw className={`w-4 h-4 ${refreshing ? 'animate-spin' : ''}`} />
            </button>
            <button
              type="button"
              onClick={onOpenApplyModal}
              aria-label="Apply for leave"
              className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl bg-[#0F5132] text-white hover:bg-[#15803D] transition-colors"
            >
              <Plus className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Sub-tab Switcher */}
        <div className="grid grid-cols-2 gap-1 p-1 bg-slate-100 rounded-xl">
          <button
            type="button"
            onClick={() => setSubTab('requests')}
            className={`min-h-[38px] rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
              subTab === 'requests'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            My Requests ({leaveRequests.length})
          </button>
          <button
            type="button"
            onClick={() => setSubTab('balance')}
            className={`min-h-[38px] rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
              subTab === 'balance'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Balance
          </button>
        </div>
      </header>

      <div className="px-4 space-y-3">
        {loading ? (
          <div className="space-y-3">
            {[1, 2, 3].map((i) => (
              <div
                key={i}
                className="h-24 bg-white border border-slate-200 rounded-2xl animate-pulse"
              />
            ))}
          </div>
        ) : subTab === 'balance' ? (
          <div className="space-y-3">
            {categories.map((cat) => (
              <article
                key={cat.type}
                className="bg-white border border-slate-200/90 rounded-2xl p-4 space-y-3"
              >
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-sm font-bold text-slate-900">{cat.label}</h2>
                  <p className="text-sm font-bold font-mono tabular-nums text-[#0F5132]">
                    {cat.available !== null
                      ? `${cat.available} ${cat.available === 1 ? 'day' : 'days'} left`
                      : `${cat.used} ${cat.used === 1 ? 'day' : 'days'} taken`}
                  </p>
                </div>

                {cat.total !== null && cat.total > 0 && (
                  <div className="w-full h-1.5 bg-slate-100 rounded-full overflow-hidden">
                    <div
                      className="h-full bg-[#15803D] rounded-full transition-all"
                      style={{
                        width: `${Math.min(100, Math.round(((cat.available ?? 0) / cat.total) * 100))}%`,
                      }}
                    />
                  </div>
                )}

                <div className="grid grid-cols-3 gap-2 pt-1 text-xs">
                  <div>
                    <p className="text-[11px] text-slate-400">Total</p>
                    <p className="font-mono tabular-nums font-semibold text-slate-900 mt-0.5">
                      {cat.total !== null ? `${cat.total}d` : 'As needed'}
                    </p>
                  </div>
                  <div>
                    <p className="text-[11px] text-slate-400">Used</p>
                    <p className="font-mono tabular-nums font-semibold text-slate-900 mt-0.5">
                      {cat.used}d
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="text-[11px] text-slate-400">Pending</p>
                    <p className="font-mono tabular-nums font-semibold text-amber-700 mt-0.5">
                      {cat.pending}d
                    </p>
                  </div>
                </div>
              </article>
            ))}
          </div>
        ) : leaveRequests.length === 0 ? (
          <div className="bg-white border border-slate-200/90 rounded-2xl p-8 text-center space-y-2">
            <CalendarOff className="w-8 h-8 text-slate-300 mx-auto" />
            <p className="text-sm font-semibold text-slate-800">No leave requests yet</p>
            <p className="text-xs text-slate-500">
              Tap &ldquo;Apply for Leave&rdquo; below to submit a request to your manager.
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {leaveRequests.map((req) => {
              const statusColor =
                req.status === 'approved'
                  ? 'text-emerald-700'
                  : req.status === 'rejected'
                    ? 'text-red-600'
                    : 'text-amber-700';

              return (
                <article
                  key={req.id}
                  className="bg-white border border-slate-200/90 rounded-2xl p-4 space-y-2.5"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="text-sm font-bold text-slate-900 capitalize">
                        {req.leave_type} Leave
                      </p>
                      <p className="text-xs font-mono tabular-nums text-slate-500 mt-0.5 flex items-center gap-1.5">
                        <CalendarDays className="w-3.5 h-3.5 text-slate-400" />
                        <span>
                          {formatShortDate(req.start_date)}
                          {req.end_date !== req.start_date
                            ? ` – ${formatShortDate(req.end_date)}`
                            : ''}
                          {' · '}
                          {req.days_count}d
                        </span>
                      </p>
                    </div>
                    <span className={`text-xs font-bold capitalize shrink-0 ${statusColor}`}>
                      {req.status}
                    </span>
                  </div>

                  {req.reason && (
                    <p className="text-xs text-slate-600 leading-relaxed">{req.reason}</p>
                  )}

                  {req.status === 'pending' && (
                    <div className="pt-2 border-t border-slate-100 flex justify-end">
                      <button
                        type="button"
                        disabled={cancellingId === req.id}
                        onClick={() => handleCancelPending(req.id)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold text-red-600 hover:bg-red-50 transition-colors"
                      >
                        {cancellingId === req.id ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Trash2 className="w-3.5 h-3.5" />
                        )}
                        <span>Cancel Request</span>
                      </button>
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        )}
      </div>

      {/* Floating "+ Apply for Leave" Button */}
      <div className="fixed bottom-20 left-1/2 -translate-x-1/2 w-full max-w-md px-4 pointer-events-none z-30 flex justify-end">
        <button
          type="button"
          onClick={onOpenApplyModal}
          className="pointer-events-auto min-h-[48px] px-5 py-3 rounded-full bg-[#0F5132] hover:bg-[#15803D] active:scale-[0.98] text-white text-xs font-bold inline-flex items-center gap-2 shadow-lg transition-all whitespace-nowrap"
        >
          <Plus className="w-4 h-4" />
          <span>Apply for Leave</span>
        </button>
      </div>
    </div>
  );
}
