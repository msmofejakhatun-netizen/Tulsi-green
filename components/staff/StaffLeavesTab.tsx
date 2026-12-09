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
      {/* Header */}
      <header className="px-4 md:px-6 pt-5 pb-1 space-y-3">
        <div className="flex items-center justify-between">
          <div>
            <h1 className="font-serif text-2xl font-bold text-[#F5F5F0] tracking-tight">Leaves</h1>
            <p className="text-xs text-[#9CA3AF] mt-0.5">Track balances and leave requests</p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onRefresh}
              disabled={refreshing}
              aria-label="Refresh leaves"
              className="w-10 h-10 flex items-center justify-center rounded-full bg-[#171717] border border-white/[0.08] text-[#F5F5F0] hover:bg-white/[0.08] transition-colors"
            >
              <RefreshCw className={`w-4 h-4 ${refreshing ? 'animate-spin' : ''}`} />
            </button>
            <button
              type="button"
              onClick={onOpenApplyModal}
              aria-label="Apply for leave"
              className="w-10 h-10 flex items-center justify-center rounded-full bg-[#A31C1B] text-[#F5F5F0] hover:bg-[#B92423] transition-colors shadow-md shadow-[#A31C1B]/30"
            >
              <Plus className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Sub-tab Switcher */}
        <div className="grid grid-cols-2 gap-1 p-1 bg-[#171717] border border-white/[0.08] rounded-xl md:max-w-sm">
          <button
            type="button"
            onClick={() => setSubTab('requests')}
            className={`min-h-[38px] rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
              subTab === 'requests'
                ? 'bg-[#A31C1B] text-[#F5F5F0] shadow-sm'
                : 'text-[#9CA3AF] hover:text-[#F5F5F0]'
            }`}
          >
            My Requests ({leaveRequests.length})
          </button>
          <button
            type="button"
            onClick={() => setSubTab('balance')}
            className={`min-h-[38px] rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
              subTab === 'balance'
                ? 'bg-[#A31C1B] text-[#F5F5F0] shadow-sm'
                : 'text-[#9CA3AF] hover:text-[#F5F5F0]'
            }`}
          >
            Balance
          </button>
        </div>
      </header>

      <div className="px-4 md:px-6 space-y-3">
        {loading ? (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {[1, 2, 3].map((i) => (
              <div
                key={i}
                className="h-24 bg-[#171717] border border-white/[0.08] rounded-2xl animate-pulse"
              />
            ))}
          </div>
        ) : subTab === 'balance' ? (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {categories.map((cat) => (
              <article
                key={cat.type}
                className="bg-[#171717] border border-white/[0.08] shadow-[0_10px_28px_rgba(0,0,0,0.4)] rounded-2xl p-4 space-y-3"
              >
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-sm font-bold text-[#F5F5F0]">{cat.label}</h2>
                  <p className="text-sm font-bold font-mono tabular-nums text-[#86EFAC]">
                    {cat.available !== null
                      ? `${cat.available} ${cat.available === 1 ? 'day' : 'days'} left`
                      : `${cat.used} ${cat.used === 1 ? 'day' : 'days'} taken`}
                  </p>
                </div>

                {cat.total !== null && cat.total > 0 && (
                  <div className="w-full h-1.5 bg-white/[0.08] rounded-full overflow-hidden">
                    <div
                      className="h-full bg-[#4D7C3E] rounded-full transition-all"
                      style={{
                        width: `${Math.min(100, Math.round(((cat.available ?? 0) / cat.total) * 100))}%`,
                      }}
                    />
                  </div>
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
        ) : leaveRequests.length === 0 ? (
          <div className="bg-[#171717] border border-white/[0.08] shadow-[0_10px_28px_rgba(0,0,0,0.4)] rounded-2xl p-8 text-center space-y-2">
            <CalendarOff className="w-8 h-8 text-[#6B7280] mx-auto" />
            <p className="text-sm font-semibold text-[#F5F5F0]">No leave requests yet</p>
            <p className="text-xs text-[#9CA3AF]">
              Tap &ldquo;Apply for Leave&rdquo; below to submit a request to your manager.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {leaveRequests.map((req) => {
              const statusColor =
                req.status === 'approved'
                  ? 'text-[#86EFAC]'
                  : req.status === 'rejected'
                    ? 'text-[#FCA5A5]'
                    : 'text-amber-300';

              return (
                <article
                  key={req.id}
                  className="bg-[#171717] border border-white/[0.08] shadow-[0_10px_28px_rgba(0,0,0,0.4)] rounded-2xl p-4 space-y-2.5"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="text-sm font-bold text-[#F5F5F0] capitalize">
                        {req.leave_type} Leave
                      </p>
                      <p className="text-xs font-mono tabular-nums text-[#9CA3AF] mt-0.5 flex items-center gap-1.5">
                        <CalendarDays className="w-3.5 h-3.5 text-[#86EFAC]" />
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
                    <p className="text-xs text-[#D1D5DB] leading-relaxed">{req.reason}</p>
                  )}

                  {req.status === 'pending' && (
                    <div className="pt-2 border-t border-white/[0.08] flex justify-end">
                      <button
                        type="button"
                        disabled={cancellingId === req.id}
                        onClick={() => handleCancelPending(req.id)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold text-[#FCA5A5] hover:bg-[#A31C1B]/20 transition-colors"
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
      <div className="fixed bottom-24 left-1/2 -translate-x-1/2 w-full max-w-md md:max-w-3xl lg:max-w-4xl px-4 md:px-6 pointer-events-none z-30 flex justify-end">
        <button
          type="button"
          onClick={onOpenApplyModal}
          className="pointer-events-auto min-h-[46px] px-5 py-2.5 rounded-full bg-[#A31C1B] hover:bg-[#B92423] active:scale-[0.98] text-[#F5F5F0] text-xs font-bold inline-flex items-center gap-2 shadow-lg shadow-[#A31C1B]/35 transition-all whitespace-nowrap"
        >
          <Plus className="w-4 h-4" />
          <span>Apply for Leave</span>
        </button>
      </div>
    </div>
  );
}
