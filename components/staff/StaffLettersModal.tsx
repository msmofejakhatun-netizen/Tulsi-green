'use client';

import React from 'react';
import { X, FileBadge, Printer, CalendarDays } from 'lucide-react';
import { LETTER_TYPE_LABELS } from '@/lib/hr-letters';
import type { GeneratedLetter } from '@/types/database';

interface StaffLettersModalProps {
  open: boolean;
  letters: GeneratedLetter[];
  onClose: () => void;
  onSelectLetter: (letter: GeneratedLetter) => void;
}

export default function StaffLettersModal({
  open,
  letters,
  onClose,
  onSelectLetter,
}: StaffLettersModalProps) {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-900/55 backdrop-blur-sm sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="staff-letters-title"
    >
      <div className="bg-white w-full max-w-md rounded-t-3xl sm:rounded-2xl border border-slate-200 shadow-xl overflow-hidden max-h-[85vh] flex flex-col">
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-emerald-50 text-[#0F5132] flex items-center justify-center">
              <FileBadge className="w-4 h-4" />
            </div>
            <div>
              <h2 id="staff-letters-title" className="text-sm font-bold text-slate-900">
                My Official HR Letters
              </h2>
              <p className="text-[11px] text-slate-500">
                Offer, Appointment, Joining &amp; Experience Letters
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close HR letters"
            className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* List */}
        <div className="p-4 space-y-2.5 overflow-y-auto">
          {letters.length === 0 ? (
            <div className="p-8 text-center space-y-2 border border-dashed border-slate-200 rounded-2xl">
              <FileBadge className="w-8 h-8 text-slate-300 mx-auto" />
              <p className="text-sm font-semibold text-slate-700">No HR letters issued yet</p>
              <p className="text-xs text-slate-500">
                Once your HR administrator generates your Offer, Appointment, or Joining letters,
                they will appear here for instant PDF download.
              </p>
            </div>
          ) : (
            letters.map((letter) => (
              <button
                key={letter.id}
                type="button"
                onClick={() => {
                  onClose();
                  onSelectLetter(letter);
                }}
                className="w-full text-left p-4 rounded-2xl border border-slate-200 hover:border-emerald-300 bg-white flex items-center justify-between gap-3 transition-colors"
              >
                <div className="min-w-0 space-y-1">
                  <p className="text-sm font-bold text-slate-900 truncate">
                    {LETTER_TYPE_LABELS[letter.letter_type]}
                  </p>
                  <p className="text-[11px] font-mono text-slate-500 truncate">
                    Ref: {letter.content_json?.reference_no || '—'}
                  </p>
                  <p className="text-[11px] text-slate-500 inline-flex items-center gap-1 font-mono tabular-nums">
                    <CalendarDays className="w-3 h-3 text-slate-400" />
                    <span>Issued {letter.issue_date}</span>
                  </p>
                </div>

                <span className="min-h-[38px] px-3 py-1.5 rounded-xl bg-emerald-50 text-[#0F5132] text-xs font-semibold inline-flex items-center gap-1.5 shrink-0">
                  <Printer className="w-3.5 h-3.5" />
                  <span>PDF</span>
                </span>
              </button>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
