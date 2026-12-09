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
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-[#06110C]/80 backdrop-blur-sm sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="staff-letters-title"
    >
      <div className="bg-[#171717] w-full max-w-md rounded-t-3xl sm:rounded-2xl border border-white/[0.08] shadow-[0_12px_36px_rgba(0,0,0,0.6)] overflow-hidden max-h-[85vh] flex flex-col">
        {/* Header */}
        <div className="px-5 py-4 border-b border-white/[0.08] flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-[#0F3322] border border-[#4D7C3E]/35 text-[#86EFAC] flex items-center justify-center">
              <FileBadge className="w-4 h-4" />
            </div>
            <div>
              <h2 id="staff-letters-title" className="font-serif text-sm font-bold text-[#F5F5F0]">
                My Official HR Letters
              </h2>
              <p className="text-[11px] text-[#9CA3AF]">
                Offer, Appointment, Joining &amp; Experience Letters
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close HR letters"
            className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl text-[#9CA3AF] hover:bg-white/[0.06] hover:text-[#F5F5F0]"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* List */}
        <div className="p-4 space-y-2.5 overflow-y-auto">
          {letters.length === 0 ? (
            <div className="p-8 text-center space-y-2 border border-dashed border-white/[0.12] rounded-2xl bg-[#0D1410]/60">
              <FileBadge className="w-8 h-8 text-[#6B7280] mx-auto" />
              <p className="text-sm font-semibold text-[#F5F5F0]">No HR letters issued yet</p>
              <p className="text-xs text-[#9CA3AF]">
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
                className="w-full text-left p-4 rounded-2xl border border-white/[0.08] hover:border-[#4D7C3E]/50 bg-[#0D1410] hover:bg-white/[0.03] flex items-center justify-between gap-3 transition-colors"
              >
                <div className="min-w-0 space-y-1">
                  <p className="text-sm font-bold text-[#F5F5F0] truncate">
                    {LETTER_TYPE_LABELS[letter.letter_type]}
                  </p>
                  <p className="text-[11px] font-mono text-[#9CA3AF] truncate">
                    Ref: {letter.content_json?.reference_no || '—'}
                  </p>
                  <p className="text-[11px] text-[#9CA3AF] inline-flex items-center gap-1 font-mono tabular-nums">
                    <CalendarDays className="w-3 h-3 text-[#6B7280]" />
                    <span>Issued {letter.issue_date}</span>
                  </p>
                </div>

                <span className="min-h-[38px] px-3 py-1.5 rounded-xl bg-[#A31C1B]/20 border border-[#A31C1B]/45 text-[#FCA5A5] text-xs font-semibold inline-flex items-center gap-1.5 shrink-0">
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
