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
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-900/55 backdrop-blur-sm sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="announcements-modal-title"
    >
      <div className="bg-white w-full max-w-md max-h-[85vh] rounded-t-3xl sm:rounded-2xl border border-slate-200 shadow-xl flex flex-col overflow-hidden">
        <div className="w-10 h-1 bg-slate-200 rounded-full mx-auto mt-3 sm:hidden" />

        <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between shrink-0">
          <div>
            <h2 id="announcements-modal-title" className="text-base font-bold text-slate-900">
              Holidays &amp; Notices
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Company announcements and upcoming holidays
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close notices"
            className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 hover:text-slate-900 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="overflow-y-auto flex-1">
          {announcements.length === 0 ? (
            <div className="p-10 text-center space-y-2">
              <Megaphone className="w-8 h-8 text-slate-300 mx-auto" />
              <p className="text-sm font-semibold text-slate-700">No announcements yet</p>
              <p className="text-xs text-slate-500 leading-relaxed">
                Holidays and company notices published by your administrator will appear here.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {announcements.map((item) => {
                const isHoliday = item.category === 'holiday';
                return (
                  <div key={item.id} className="px-5 py-4 space-y-1.5">
                    <div className="flex items-start justify-between gap-3">
                      <h3 className="text-sm font-semibold text-slate-900">{item.title}</h3>
                      <span
                        className={`text-[11px] font-semibold capitalize shrink-0 ${
                          isHoliday ? 'text-[#15803D]' : 'text-slate-500'
                        }`}
                      >
                        {isHoliday ? 'Holiday' : 'Notice'}
                      </span>
                    </div>
                    {item.message && (
                      <p className="text-xs text-slate-600 leading-relaxed">{item.message}</p>
                    )}
                    <div className="flex items-center gap-2 text-[11px] text-slate-400 pt-0.5">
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
