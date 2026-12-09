'use client';

import React, { useMemo, useState } from 'react';
import { Megaphone, CalendarDays, RefreshCw } from 'lucide-react';
import { formatShortDate } from '@/lib/staff-helpers';
import type { Announcement } from '@/types/database';

interface StaffAnnouncementsTabProps {
  announcements: Announcement[];
  loading: boolean;
  refreshing: boolean;
  onRefresh: () => void;
}

export default function StaffAnnouncementsTab({
  announcements,
  loading,
  refreshing,
  onRefresh,
}: StaffAnnouncementsTabProps) {
  const [filter, setFilter] = useState<'all' | 'notice' | 'holiday'>('all');

  const filtered = useMemo(() => {
    if (filter === 'all') return announcements;
    return announcements.filter((a) => a.category === filter);
  }, [announcements, filter]);

  return (
    <div className="px-4 md:px-6 pt-5 pb-6 space-y-4">
      <header className="flex items-center justify-between gap-3">
        <div>
          <h1 className="font-serif text-2xl font-bold text-[#F5F5F0] tracking-tight">
            Announcements
          </h1>
          <p className="text-xs text-[#9CA3AF] mt-0.5">
            Tulsi Greens notices and holiday schedule
          </p>
        </div>

        <button
          type="button"
          onClick={onRefresh}
          disabled={refreshing}
          aria-label="Refresh announcements"
          className="w-10 h-10 rounded-full bg-[#171717] border border-white/[0.08] text-[#F5F5F0] hover:bg-white/[0.08] flex items-center justify-center transition-colors shrink-0"
        >
          <RefreshCw className={`w-4 h-4 ${refreshing ? 'animate-spin' : ''}`} />
        </button>
      </header>

      {/* Filter Segmented Control */}
      <div className="grid grid-cols-3 gap-1 p-1 bg-[#171717] border border-white/[0.08] rounded-xl md:max-w-sm">
        {(
          [
            { id: 'all', label: 'All' },
            { id: 'notice', label: 'Notices' },
            { id: 'holiday', label: 'Holidays' },
          ] as const
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setFilter(tab.id)}
            className={`min-h-[38px] rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
              filter === tab.id
                ? 'bg-[#A31C1B] text-[#F5F5F0] shadow-sm'
                : 'text-[#9CA3AF] hover:text-[#F5F5F0]'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {[1, 2, 3].map((i) => (
            <div
              key={i}
              className="h-24 bg-[#171717] border border-white/[0.08] rounded-2xl animate-pulse"
            />
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <div className="bg-[#171717] rounded-2xl border border-white/[0.08] shadow-[0_10px_28px_rgba(0,0,0,0.4)] p-8 text-center space-y-2.5">
          <div className="w-12 h-12 rounded-2xl bg-[#0D261B] border border-[#4D7C3E]/35 text-[#86EFAC] flex items-center justify-center mx-auto">
            <Megaphone className="w-6 h-6" />
          </div>
          <p className="text-sm font-semibold text-[#F5F5F0]">No updates in this category</p>
          <p className="text-xs text-[#9CA3AF] leading-relaxed">
            Company announcements and holiday notices published by your administrator will appear
            here automatically.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {filtered.map((item) => {
            const isHoliday = item.category === 'holiday';
            return (
              <article
                key={item.id}
                className="bg-[#171717] rounded-2xl border border-white/[0.08] shadow-[0_10px_28px_rgba(0,0,0,0.4)] p-4 space-y-2"
              >
                <div className="flex items-start justify-between gap-3">
                  <h2 className="text-sm font-bold text-[#F5F5F0] leading-snug">
                    {item.title}
                  </h2>
                  <span
                    className={`text-[11px] font-semibold shrink-0 ${
                      isHoliday ? 'text-purple-300' : 'text-[#86EFAC]'
                    }`}
                  >
                    {isHoliday ? 'Holiday' : 'Notice'}
                  </span>
                </div>

                {item.message && (
                  <p className="text-xs text-[#D1D5DB] leading-relaxed">{item.message}</p>
                )}

                <div className="flex items-center gap-1.5 text-[11px] text-[#9CA3AF] pt-1">
                  <CalendarDays className="w-3.5 h-3.5 text-[#86EFAC]" />
                  <span className="font-mono tabular-nums">
                    {item.event_date
                      ? formatShortDate(item.event_date)
                      : new Date(item.created_at).toLocaleDateString('en-IN', {
                          day: 'numeric',
                          month: 'short',
                          year: 'numeric',
                        })}
                  </span>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
