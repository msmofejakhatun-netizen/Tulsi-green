'use client';

import React from 'react';
import {
  Leaf,
  MapPin,
  Phone,
  Mail,
  ShieldCheck,
  FileText,
  Megaphone,
  LogOut,
  ChevronRight,
  CheckCircle2,
  Wallet,
} from 'lucide-react';
import PWAInstallButton from '@/components/PWAInstallButton';
import { getInitials } from '@/lib/staff-helpers';
import type { UserProfile } from '@/types/database';

interface StaffProfileTabProps {
  profile: UserProfile;
  payrollsCount: number;
  announcementsCount: number;
  onOpenPayslips: () => void;
  onOpenAnnouncements: () => void;
  onSignOut: () => Promise<void>;
}

export default function StaffProfileTab({
  profile,
  payrollsCount,
  announcementsCount,
  onOpenPayslips,
  onOpenAnnouncements,
  onSignOut,
}: StaffProfileTabProps) {
  const shortEmpId = profile.id.slice(0, 8).toUpperCase();

  return (
    <div className="space-y-4">
      <header className="sticky top-0 z-20 bg-white/95 backdrop-blur-md border-b border-slate-200 px-4 h-14 flex items-center justify-between">
        <h1 className="text-base font-bold text-slate-900">Profile &amp; ID Card</h1>
        <span className="text-xs font-mono tabular-nums text-slate-500">ID {shortEmpId}</span>
      </header>

      <div className="px-4 space-y-4 pb-4">
        {/* Employee Digital ID Card */}
        <section className="bg-white border border-slate-200/90 rounded-2xl overflow-hidden shadow-xs">
          <div className="bg-gradient-to-br from-[#0F5132] via-[#15803D] to-[#16A34A] px-5 py-4 text-white flex items-center justify-between">
            <div className="flex items-center gap-2">
              <div className="w-8 h-8 rounded-lg bg-white/15 flex items-center justify-center">
                <Leaf className="w-4 h-4 text-emerald-100" />
              </div>
              <div>
                <p className="text-sm font-bold leading-tight">Tulsi Green</p>
                <p className="text-[11px] text-emerald-100">Employee Identity Card</p>
              </div>
            </div>
            <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-100">
              <CheckCircle2 className="w-3.5 h-3.5" />
              {profile.is_active ? 'Active' : 'Inactive'}
            </span>
          </div>

          <div className="p-5 space-y-4">
            <div className="flex items-center gap-3.5">
              <div className="w-14 h-14 rounded-2xl bg-[#ECFDF5] border border-emerald-200 text-[#0F5132] flex items-center justify-center text-lg font-bold shrink-0">
                {getInitials(profile.full_name)}
              </div>
              <div className="min-w-0">
                <h2 className="text-base font-bold text-slate-900 truncate">
                  {profile.full_name}
                </h2>
                <p className="text-xs text-slate-500 capitalize">
                  {profile.role} · {profile.branches?.name || 'Unassigned Branch'}
                </p>
              </div>
            </div>

            <div className="divide-y divide-slate-100 border-t border-slate-100 text-xs">
              <div className="py-2.5 flex items-center justify-between gap-3">
                <span className="text-slate-500 flex items-center gap-2 shrink-0">
                  <Mail className="w-3.5 h-3.5 text-slate-400" />
                  Email
                </span>
                <span className="font-medium text-slate-900 truncate">{profile.email}</span>
              </div>
              <div className="py-2.5 flex items-center justify-between gap-3">
                <span className="text-slate-500 flex items-center gap-2 shrink-0">
                  <Phone className="w-3.5 h-3.5 text-slate-400" />
                  WhatsApp / Phone
                </span>
                <span className="font-mono tabular-nums font-medium text-slate-900">
                  {profile.phone || 'Not Set'}
                </span>
              </div>
              <div className="py-2.5 flex items-center justify-between gap-3">
                <span className="text-slate-500 flex items-center gap-2 shrink-0">
                  <MapPin className="w-3.5 h-3.5 text-slate-400" />
                  Branch Geofence
                </span>
                <span className="font-semibold text-slate-900 text-right truncate">
                  {profile.branches
                    ? `${profile.branches.name} (${profile.branches.radius_meters}m)`
                    : 'Not Assigned'}
                </span>
              </div>
              <div className="py-2.5 flex items-center justify-between gap-3">
                <span className="text-slate-500 flex items-center gap-2 shrink-0">
                  <ShieldCheck className="w-3.5 h-3.5 text-slate-400" />
                  Verification Mode
                </span>
                <span className="font-semibold text-slate-900 capitalize">
                  {profile.attendance_mode === 'both'
                    ? 'Selfie + Live GPS'
                    : profile.attendance_mode.replace('_', ' ')}
                </span>
              </div>
              <div className="py-2.5 flex items-center justify-between gap-3">
                <span className="text-slate-500 flex items-center gap-2 shrink-0">
                  <Wallet className="w-3.5 h-3.5 text-slate-400" />
                  Pay Structure
                </span>
                <span className="font-semibold text-slate-900 capitalize">
                  {profile.salary_type}
                </span>
              </div>
            </div>
          </div>
        </section>

        {/* Quick Links */}
        <section className="bg-white border border-slate-200/90 rounded-2xl divide-y divide-slate-100 overflow-hidden">
          <button
            type="button"
            onClick={onOpenPayslips}
            className="w-full px-4 py-3.5 min-h-[56px] flex items-center justify-between gap-3 hover:bg-slate-50 transition-colors"
          >
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-xl bg-amber-50 text-amber-700 flex items-center justify-center">
                <FileText className="w-4 h-4" />
              </div>
              <div className="text-left">
                <p className="text-sm font-semibold text-slate-900">My Salary Slips</p>
                <p className="text-xs text-slate-500 font-mono tabular-nums">
                  {payrollsCount} processed statements
                </p>
              </div>
            </div>
            <ChevronRight className="w-4 h-4 text-slate-400" />
          </button>

          <button
            type="button"
            onClick={onOpenAnnouncements}
            className="w-full px-4 py-3.5 min-h-[56px] flex items-center justify-between gap-3 hover:bg-slate-50 transition-colors"
          >
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-xl bg-rose-50 text-rose-700 flex items-center justify-center">
                <Megaphone className="w-4 h-4" />
              </div>
              <div className="text-left">
                <p className="text-sm font-semibold text-slate-900">Holidays &amp; Notices</p>
                <p className="text-xs text-slate-500 font-mono tabular-nums">
                  {announcementsCount} company updates
                </p>
              </div>
            </div>
            <ChevronRight className="w-4 h-4 text-slate-400" />
          </button>
        </section>

        {/* In-App PWA Install CTA (hidden automatically when standalone) */}
        <PWAInstallButton variant="full" />

        {/* Sign Out Action */}
        <button
          type="button"
          onClick={onSignOut}
          className="w-full min-h-[48px] px-4 py-3 rounded-2xl bg-white border border-red-200 text-red-600 hover:bg-red-50 text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors"
        >
          <LogOut className="w-4 h-4" />
          <span>Sign Out of Tulsi Green</span>
        </button>
      </div>
    </div>
  );
}
