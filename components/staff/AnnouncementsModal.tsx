'use client';

import React from 'react';
import { X, Megaphone, CalendarDays } from 'lucide-react';
import { formatShortDate } from '@/lib/staff-helpers';
import type { Announcement } from '@/types/database';

interface AnnouncementsModalProps {
  open: boolean;
  announcements: Announcement[];
  onClose: () => void;
}

export default function AnnouncementsModal({
  open,
  announcements,
  onClose,
}: AnnouncementsModalProps) {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-[#06110C]/80 backdrop-blur-sm sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="announcements-modal-title"
    >
      <div className="bg-[#171717] w-full max-w-md max-h-[85vh] rounded-t-3xl sm:rounded-2xl border border-white/[0.08] shadow-[0_12px_36px_rgba(0,0,0,0.6)] flex flex-col overflow-hidden">
        <div className="w-10 h-1 bg-white/15 rounded-full mx-auto mt-3 sm:hidden" />

        <div className="px-5 py-4 border-b border-white/[0.08] flex items-center justify-between shrink-0">
          <div>
            <h2 id="announcements-modal-title" className="font-serif text-base font-bold text-[#F5F5F0]">
              Holidays &amp; Notices
            </h2>
            <p className="text-xs text-[#9CA3AF] mt-0.5">
              Company announcements and upcoming holidays
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close notices"
            className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl text-[#9CA3AF] hover:bg-white/[0.06] hover:text-[#F5F5F0] transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="overflow-y-auto flex-1">
          {announcements.length === 0 ? (
            <div className="p-10 text-center space-y-2">
              <Megaphone className="w-8 h-8 text-[#6B7280] mx-auto" />
              <p className="text-sm font-semibold text-[#F5F5F0]">No announcements yet</p>
              <p className="text-xs text-[#9CA3AF] leading-relaxed">
                Holidays and company notices published by your administrator will appear here.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-white/[0.06]">
              {announcements.map((item) => {
                const isHoliday = item.category === 'holiday';
                return (
                  <div key={item.id} className="px-5 py-4 space-y-1.5">
                    <div className="flex items-start justify-between gap-3">
                      <h3 className="text-sm font-semibold text-[#F5F5F0]">{item.title}</h3>
                      <span
                        className={`text-[11px] font-semibold capitalize shrink-0 ${
                          isHoliday ? 'text-[#86EFAC]' : 'text-[#9CA3AF]'
                        }`}
                      >
                        {isHoliday ? 'Holiday' : 'Notice'}
                      </span>
                    </div>
                    {item.message && (
                      <p className="text-xs text-[#D1D5DB] leading-relaxed">{item.message}</p>
                    )}
                    <div className="flex items-center gap-2 text-[11px] text-[#9CA3AF] pt-0.5">
                      <CalendarDays className="w-3.5 h-3.5" />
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
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
