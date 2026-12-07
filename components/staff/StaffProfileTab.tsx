'use client';

import React from 'react';
import Link from 'next/link';
import {
  MapPin,
  Phone,
  Mail,
  ShieldCheck,
  FileText,
  LogOut,
  ChevronRight,
  CheckCircle2,
  Wallet,
  FolderOpen,
  FileBadge,
  IdCard,
  Droplets,
  Banknote,
  CalendarClock,
  Shield,
} from 'lucide-react';
import PWAInstallButton from '@/components/PWAInstallButton';
import EmployeeAvatar from '@/components/EmployeeAvatar';
import { getInitials } from '@/lib/staff-helpers';
import { DEFAULT_COMPANY_SETTINGS, getDisplayEmpCode } from '@/lib/hr-letters';
import type { CompanySettings, UserProfile } from '@/types/database';

interface StaffProfileTabProps {
  profile: UserProfile;
  companySettings?: CompanySettings | null;
  payrollsCount: number;
  shiftsCount: number;
  documentsCount: number;
  lettersCount: number;
  advancesCount?: number;
  onOpenShifts: () => void;
  onOpenIdCard: () => void;
  onOpenDocuments: () => void;
  onOpenLetters: () => void;
  onOpenPayslips: () => void;
  onOpenAdvances: () => void;
  onSignOut: () => Promise<void>;
}

export default function StaffProfileTab({
  profile,
  companySettings,
  payrollsCount,
  shiftsCount,
  documentsCount,
  lettersCount,
  advancesCount = 0,
  onOpenShifts,
  onOpenIdCard,
  onOpenDocuments,
  onOpenLetters,
  onOpenPayslips,
  onOpenAdvances,
  onSignOut,
}: StaffProfileTabProps) {
  const empCode = getDisplayEmpCode(profile);
  const company = companySettings || DEFAULT_COMPANY_SETTINGS;
  const isAdmin = String(profile.role || '').trim().toLowerCase() === 'admin';

  return (
    <div className="px-4 pt-5 pb-6 space-y-4">
      <header className="flex items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900 tracking-tight">More</h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Profile, payroll, KYC documents &amp; tools
          </p>
        </div>
        <span className="text-xs font-mono tabular-nums font-semibold text-slate-500">
          {empCode}
        </span>
      </header>

      {/* Admin Tools Shortcut (Only visible when role === 'admin') */}
      {isAdmin && (
        <Link
          href="/admin"
          className="w-full bg-gradient-to-r from-[#1989D8] to-[#0E68B3] text-white rounded-2xl p-4 flex items-center justify-between gap-3 shadow-sm hover:opacity-95 transition-opacity"
        >
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-white/15 flex items-center justify-center shrink-0">
              <Shield className="w-5 h-5 text-white" />
            </div>
            <div className="min-w-0">
              <p className="text-sm font-bold leading-tight">Admin Console</p>
              <p className="text-xs text-white/85 truncate mt-0.5">
                Manage staff, payroll, KYC approvals &amp; device locks
              </p>
            </div>
          </div>
          <ChevronRight className="w-5 h-5 text-white/90 shrink-0" />
        </Link>
      )}

      {/* Employee Profile & Digital ID Card */}
      <section className="bg-white border border-slate-200/70 rounded-2xl overflow-hidden shadow-[0_2px_10px_rgba(15,23,42,0.04)]">
        <div className="bg-gradient-to-br from-[#1989D8] to-[#0E68B3] px-5 py-4 text-white flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <EmployeeAvatar
              photoUrlOrPath={profile.profile_photo_url}
              fullName={profile.full_name}
              fallbackText={getInitials(profile.full_name)}
              className="w-12 h-12 rounded-2xl object-cover border border-white/30 shrink-0"
              fallbackClassName="w-12 h-12 rounded-2xl bg-white/15 border border-white/25 text-white flex items-center justify-center text-base font-bold shrink-0"
            />
            <div className="min-w-0">
              <h2 className="text-sm font-bold uppercase tracking-wide truncate">
                {profile.full_name}
              </h2>
              <p className="text-xs text-sky-100 truncate">
                {profile.designation || profile.role}
                {profile.department ? ` · ${profile.department}` : ''}
              </p>
              <p className="text-[11px] text-white/80 truncate">{company.company_name}</p>
            </div>
          </div>

          <button
            type="button"
            onClick={onOpenIdCard}
            className="min-h-[38px] px-3 py-1.5 rounded-xl bg-white/15 hover:bg-white/25 text-white text-xs font-semibold inline-flex items-center gap-1.5 shrink-0 transition-colors"
          >
            <IdCard className="w-3.5 h-3.5" />
            <span>ID Card</span>
          </button>
        </div>

        <div className="p-4 divide-y divide-slate-100 text-xs">
          <div className="py-2.5 first:pt-0 flex items-center justify-between gap-3">
            <span className="text-slate-500 flex items-center gap-2 shrink-0">
              <Mail className="w-3.5 h-3.5 text-slate-400" />
              Email
            </span>
            <span className="font-medium text-slate-900 truncate">{profile.email}</span>
          </div>
          <div className="py-2.5 flex items-center justify-between gap-3">
            <span className="text-slate-500 flex items-center gap-2 shrink-0">
              <Phone className="w-3.5 h-3.5 text-slate-400" />
              Phone
            </span>
            <span className="font-mono tabular-nums font-medium text-slate-900">
              {profile.phone || 'Not Set'}
            </span>
          </div>
          <div className="py-2.5 flex items-center justify-between gap-3">
            <span className="text-slate-500 flex items-center gap-2 shrink-0">
              <Droplets className="w-3.5 h-3.5 text-slate-400" />
              Blood &amp; Emergency
            </span>
            <span className="font-mono tabular-nums font-medium text-slate-900 truncate">
              {profile.blood_group || '—'} · {profile.emergency_contact || 'Not Set'}
            </span>
          </div>
          <div className="py-2.5 flex items-center justify-between gap-3">
            <span className="text-slate-500 flex items-center gap-2 shrink-0">
              <MapPin className="w-3.5 h-3.5 text-slate-400" />
              Branch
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
              Attendance Mode
            </span>
            <span className="font-semibold text-slate-900 capitalize">
              {profile.attendance_mode === 'both'
                ? 'Selfie + Live GPS'
                : profile.attendance_mode.replace('_', ' ')}
            </span>
          </div>
          <div className="py-2.5 last:pb-0 flex items-center justify-between gap-3">
            <span className="text-slate-500 flex items-center gap-2 shrink-0">
              <Wallet className="w-3.5 h-3.5 text-slate-400" />
              Account Status
            </span>
            <span className="inline-flex items-center gap-1 font-semibold text-[#15803D] capitalize">
              <CheckCircle2 className="w-3.5 h-3.5" />
              {profile.is_active ? `Active · ${profile.salary_type}` : 'Inactive'}
            </span>
          </div>
        </div>
      </section>

      {/* Workforce Tools & Records */}
      <section className="bg-white border border-slate-200/70 rounded-2xl shadow-[0_2px_10px_rgba(15,23,42,0.04)] divide-y divide-slate-100 overflow-hidden">
        <button
          type="button"
          onClick={onOpenShifts}
          className="w-full px-4 py-3.5 min-h-[56px] flex items-center justify-between gap-3 hover:bg-slate-50 transition-colors"
        >
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-[#EBF4FC] text-[#1577C7] flex items-center justify-center">
              <CalendarClock className="w-4 h-4" />
            </div>
            <div className="text-left">
              <p className="text-sm font-semibold text-slate-900">Shift Schedule</p>
              <p className="text-xs text-slate-500 font-mono tabular-nums">
                {shiftsCount} assigned shifts
              </p>
            </div>
          </div>
          <ChevronRight className="w-4 h-4 text-slate-400" />
        </button>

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
          onClick={onOpenAdvances}
          className="w-full px-4 py-3.5 min-h-[56px] flex items-center justify-between gap-3 hover:bg-slate-50 transition-colors"
        >
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-emerald-50 text-[#15803D] flex items-center justify-center">
              <Banknote className="w-4 h-4" />
            </div>
            <div className="text-left">
              <p className="text-sm font-semibold text-slate-900">Salary Advances</p>
              <p className="text-xs text-slate-500 font-mono tabular-nums">
                {advancesCount} advance records &amp; requests
              </p>
            </div>
          </div>
          <ChevronRight className="w-4 h-4 text-slate-400" />
        </button>

        <button
          type="button"
          onClick={onOpenDocuments}
          className="w-full px-4 py-3.5 min-h-[56px] flex items-center justify-between gap-3 hover:bg-slate-50 transition-colors"
        >
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-indigo-50 text-indigo-700 flex items-center justify-center">
              <FolderOpen className="w-4 h-4" />
            </div>
            <div className="text-left">
              <p className="text-sm font-semibold text-slate-900">KYC &amp; Document Vault</p>
              <p className="text-xs text-slate-500 font-mono tabular-nums">
                {documentsCount} uploaded records
              </p>
            </div>
          </div>
          <ChevronRight className="w-4 h-4 text-slate-400" />
        </button>

        <button
          type="button"
          onClick={onOpenLetters}
          className="w-full px-4 py-3.5 min-h-[56px] flex items-center justify-between gap-3 hover:bg-slate-50 transition-colors"
        >
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-teal-50 text-teal-700 flex items-center justify-center">
              <FileBadge className="w-4 h-4" />
            </div>
            <div className="text-left">
              <p className="text-sm font-semibold text-slate-900">HR Letters</p>
              <p className="text-xs text-slate-500 font-mono tabular-nums">
                {lettersCount} official letters
              </p>
            </div>
          </div>
          <ChevronRight className="w-4 h-4 text-slate-400" />
        </button>
      </section>

      {/* In-App PWA Install CTA */}
      <PWAInstallButton variant="full" />

      {/* Sign Out Action */}
      <button
        type="button"
        onClick={onSignOut}
        className="w-full min-h-[48px] px-4 py-3 rounded-2xl bg-white border border-red-200 text-red-600 hover:bg-red-50 text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors"
      >
        <LogOut className="w-4 h-4" />
        <span>Sign Out of Tulsi Greens</span>
      </button>

      {/* Legal Links */}
      <div className="pt-1 pb-2 flex items-center justify-center gap-3 text-xs text-slate-400">
        <Link href="/privacy-policy" className="hover:text-slate-700 hover:underline">
          Privacy Policy
        </Link>
        <span>·</span>
        <Link href="/terms-and-conditions" className="hover:text-slate-700 hover:underline">
          Terms &amp; Conditions
        </Link>
      </div>
    </div>
  );
}
