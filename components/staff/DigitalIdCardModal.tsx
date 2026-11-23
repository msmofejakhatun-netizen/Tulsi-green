'use client';

import React from 'react';
import { X, Leaf, MapPin, Phone, Mail, ShieldCheck, CheckCircle2 } from 'lucide-react';
import { getInitials } from '@/lib/staff-helpers';
import type { UserProfile } from '@/types/database';

interface DigitalIdCardModalProps {
  open: boolean;
  profile: UserProfile;
  onClose: () => void;
}

export default function DigitalIdCardModal({
  open,
  profile,
  onClose,
}: DigitalIdCardModalProps) {
  if (!open) return null;

  const shortEmpId = profile.id.slice(0, 8).toUpperCase();

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-900/55 backdrop-blur-sm sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="digital-id-title"
    >
      <div className="bg-white w-full max-w-md rounded-t-3xl sm:rounded-2xl border border-slate-200 shadow-xl overflow-hidden">
        <div className="bg-gradient-to-br from-[#0F5132] via-[#15803D] to-[#16A34A] px-5 pt-5 pb-12 text-white relative">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <div className="w-8 h-8 rounded-lg bg-white/15 flex items-center justify-center">
                <Leaf className="w-4 h-4 text-emerald-100" />
              </div>
              <div>
                <p id="digital-id-title" className="text-sm font-bold leading-tight">
                  Tulsi Green
                </p>
                <p className="text-[11px] text-emerald-100">Employee Digital ID</p>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close ID card"
              className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl text-white/85 hover:bg-white/15 transition-colors"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        <div className="px-5 pb-6 -mt-8 relative">
          <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs space-y-5">
            <div className="flex items-center gap-3.5">
              <div className="w-14 h-14 rounded-2xl bg-[#ECFDF5] border border-emerald-200 text-[#0F5132] flex items-center justify-center text-lg font-bold shrink-0">
                {getInitials(profile.full_name)}
              </div>
              <div className="min-w-0">
                <h3 className="text-base font-bold text-slate-900 truncate">
                  {profile.full_name}
                </h3>
                <p className="text-xs text-slate-500 capitalize">
                  {profile.role} · ID <span className="font-mono tabular-nums">{shortEmpId}</span>
                </p>
                <p className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 mt-1">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>{profile.is_active ? 'Active Employee' : 'Inactive'}</span>
                </p>
              </div>
            </div>

            <div className="divide-y divide-slate-100 border-t border-slate-100 text-xs">
              <div className="py-3 flex items-center justify-between gap-3">
                <span className="text-slate-500 flex items-center gap-2 shrink-0">
                  <MapPin className="w-3.5 h-3.5 text-slate-400" />
                  Branch
                </span>
                <span className="font-semibold text-slate-900 text-right truncate">
                  {profile.branches?.name || 'Not Assigned'}
                </span>
              </div>
              <div className="py-3 flex items-center justify-between gap-3">
                <span className="text-slate-500 flex items-center gap-2 shrink-0">
                  <Phone className="w-3.5 h-3.5 text-slate-400" />
                  WhatsApp / Phone
                </span>
                <span className="font-mono tabular-nums font-medium text-slate-900">
                  {profile.phone || 'Not Set'}
                </span>
              </div>
              <div className="py-3 flex items-center justify-between gap-3">
                <span className="text-slate-500 flex items-center gap-2 shrink-0">
                  <Mail className="w-3.5 h-3.5 text-slate-400" />
                  Work Email
                </span>
                <span className="font-medium text-slate-900 truncate">{profile.email}</span>
              </div>
              <div className="py-3 flex items-center justify-between gap-3">
                <span className="text-slate-500 flex items-center gap-2 shrink-0">
                  <ShieldCheck className="w-3.5 h-3.5 text-slate-400" />
                  Attendance Mode
                </span>
                <span className="font-semibold text-slate-900 capitalize">
                  {profile.attendance_mode === 'both'
                    ? 'Selfie + Live GPS'
                    : profile.attendance_mode.replace('_', ' ')}
                </span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
