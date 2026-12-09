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
    <div className="px-4 md:px-6 pt-5 pb-6 space-y-4">
      <header className="flex items-center justify-between gap-3">
        <div>
          <h1 className="font-serif text-2xl font-bold text-[#F5F5F0] tracking-tight">More</h1>
          <p className="text-xs text-[#9CA3AF] mt-0.5">
            Profile, payroll, KYC documents &amp; tools
          </p>
        </div>
        <span className="text-xs font-mono tabular-nums font-semibold text-[#86EFAC]">
          {empCode}
        </span>
      </header>

      {/* Admin Tools Shortcut (Only visible when role === 'admin') */}
      {isAdmin && (
        <Link
          href="/admin"
          className="w-full bg-gradient-to-r from-[#A31C1B] to-[#7F1413] border border-[#A31C1B]/50 text-[#F5F5F0] rounded-2xl p-4 flex items-center justify-between gap-3 shadow-lg shadow-[#A31C1B]/25 hover:brightness-110 transition-all"
        >
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-white/15 flex items-center justify-center shrink-0">
              <Shield className="w-5 h-5 text-[#F5F5F0]" />
            </div>
            <div className="min-w-0">
              <p className="text-sm font-bold leading-tight">Admin Console</p>
              <p className="text-xs text-[#F5F5F0]/80 truncate mt-0.5">
                Manage staff, payroll, KYC approvals &amp; device locks
              </p>
            </div>
          </div>
          <ChevronRight className="w-5 h-5 text-[#F5F5F0]/90 shrink-0" />
        </Link>
      )}

      <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-start">
      {/* Employee Profile & Digital ID Card */}
      <section className="md:col-span-6 bg-[#171717] border border-white/[0.08] rounded-2xl overflow-hidden shadow-[0_12px_32px_rgba(0,0,0,0.45)]">
        <div className="bg-gradient-to-br from-[#0D261B] via-[#06110C] to-[#171717] border-b border-white/[0.08] px-5 py-4 text-[#F5F5F0] flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <EmployeeAvatar
              photoUrlOrPath={profile.profile_photo_url}
              fullName={profile.full_name}
              fallbackText={getInitials(profile.full_name)}
              className="w-12 h-12 rounded-2xl object-cover border border-[#4D7C3E]/50 shrink-0"
              fallbackClassName="w-12 h-12 rounded-2xl bg-[#0D261B] border border-[#4D7C3E]/40 text-[#86EFAC] flex items-center justify-center text-base font-bold shrink-0"
            />
            <div className="min-w-0">
              <h2 className="font-serif text-base font-bold tracking-tight text-[#F5F5F0] truncate">
                {profile.full_name}
              </h2>
              <p className="text-xs text-[#86EFAC] truncate">
                {profile.designation || profile.role}
                {profile.department ? ` · ${profile.department}` : ''}
              </p>
              <p className="text-[11px] text-[#9CA3AF] truncate">{company.company_name}</p>
            </div>
          </div>

          <button
            type="button"
            onClick={onOpenIdCard}
            className="min-h-[38px] px-3 py-1.5 rounded-xl bg-white/[0.08] hover:bg-white/[0.14] border border-white/[0.12] text-[#F5F5F0] text-xs font-semibold inline-flex items-center gap-1.5 shrink-0 transition-colors"
          >
            <IdCard className="w-3.5 h-3.5 text-[#86EFAC]" />
            <span>ID Card</span>
          </button>
        </div>

        <div className="p-4 divide-y divide-white/[0.08] text-xs">
          <div className="py-2.5 first:pt-0 flex items-center justify-between gap-3">
            <span className="text-[#9CA3AF] flex items-center gap-2 shrink-0">
              <Mail className="w-3.5 h-3.5 text-[#6B7280]" />
              Email
            </span>
            <span className="font-medium text-[#F5F5F0] truncate">{profile.email}</span>
          </div>
          <div className="py-2.5 flex items-center justify-between gap-3">
            <span className="text-[#9CA3AF] flex items-center gap-2 shrink-0">
              <Phone className="w-3.5 h-3.5 text-[#6B7280]" />
              Phone
            </span>
            <span className="font-mono tabular-nums font-medium text-[#F5F5F0]">
              {profile.phone || 'Not Set'}
            </span>
          </div>
          <div className="py-2.5 flex items-center justify-between gap-3">
            <span className="text-[#9CA3AF] flex items-center gap-2 shrink-0">
              <Droplets className="w-3.5 h-3.5 text-[#6B7280]" />
              Blood &amp; Emergency
            </span>
            <span className="font-mono tabular-nums font-medium text-[#F5F5F0] truncate">
              {profile.blood_group || '—'} · {profile.emergency_contact || 'Not Set'}
            </span>
          </div>
          <div className="py-2.5 flex items-center justify-between gap-3">
            <span className="text-[#9CA3AF] flex items-center gap-2 shrink-0">
              <MapPin className="w-3.5 h-3.5 text-[#6B7280]" />
              Branch
            </span>
            <span className="font-semibold text-[#F5F5F0] text-right truncate">
              {profile.branches
                ? `${profile.branches.name} (${profile.branches.radius_meters}m)`
                : 'Not Assigned'}
            </span>
          </div>
          <div className="py-2.5 flex items-center justify-between gap-3">
            <span className="text-[#9CA3AF] flex items-center gap-2 shrink-0">
              <ShieldCheck className="w-3.5 h-3.5 text-[#6B7280]" />
              Attendance Mode
            </span>
            <span className="font-semibold text-[#F5F5F0] capitalize">
              {profile.attendance_mode === 'both'
                ? 'Selfie + Live GPS'
                : profile.attendance_mode.replace('_', ' ')}
            </span>
          </div>
          <div className="py-2.5 last:pb-0 flex items-center justify-between gap-3">
            <span className="text-[#9CA3AF] flex items-center gap-2 shrink-0">
              <Wallet className="w-3.5 h-3.5 text-[#6B7280]" />
              Account Status
            </span>
            <span className="inline-flex items-center gap-1 font-semibold text-[#86EFAC] capitalize">
              <CheckCircle2 className="w-3.5 h-3.5" />
              {profile.is_active ? `Active · ${profile.salary_type}` : 'Inactive'}
            </span>
          </div>
        </div>
      </section>

      {/* Workforce Tools & Records */}
      <section className="md:col-span-6 bg-[#171717] border border-white/[0.08] rounded-2xl shadow-[0_12px_32px_rgba(0,0,0,0.45)] divide-y divide-white/[0.08] overflow-hidden">
        <button
          type="button"
          onClick={onOpenShifts}
          className="w-full px-4 py-3.5 min-h-[56px] flex items-center justify-between gap-3 hover:bg-white/[0.04] transition-colors"
        >
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-[#0D261B] border border-[#4D7C3E]/35 text-[#86EFAC] flex items-center justify-center">
              <CalendarClock className="w-4 h-4" />
            </div>
            <div className="text-left">
              <p className="text-sm font-semibold text-[#F5F5F0]">Shift Schedule</p>
              <p className="text-xs text-[#9CA3AF] font-mono tabular-nums">
                {shiftsCount} assigned shifts
              </p>
            </div>
          </div>
          <ChevronRight className="w-4 h-4 text-[#9CA3AF]" />
        </button>

        <button
          type="button"
          onClick={onOpenPayslips}
          className="w-full px-4 py-3.5 min-h-[56px] flex items-center justify-between gap-3 hover:bg-white/[0.04] transition-colors"
        >
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-amber-950/75 border border-amber-500/30 text-amber-300 flex items-center justify-center">
              <FileText className="w-4 h-4" />
            </div>
            <div className="text-left">
              <p className="text-sm font-semibold text-[#F5F5F0]">My Salary Slips</p>
              <p className="text-xs text-[#9CA3AF] font-mono tabular-nums">
                {payrollsCount} processed statements
              </p>
            </div>
          </div>
          <ChevronRight className="w-4 h-4 text-[#9CA3AF]" />
        </button>

        <button
          type="button"
          onClick={onOpenAdvances}
          className="w-full px-4 py-3.5 min-h-[56px] flex items-center justify-between gap-3 hover:bg-white/[0.04] transition-colors"
        >
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-[#0F3322] border border-[#4D7C3E]/35 text-[#6EE7B7] flex items-center justify-center">
              <Banknote className="w-4 h-4" />
            </div>
            <div className="text-left">
              <p className="text-sm font-semibold text-[#F5F5F0]">Salary Advances</p>
              <p className="text-xs text-[#9CA3AF] font-mono tabular-nums">
                {advancesCount} advance records &amp; requests
              </p>
            </div>
          </div>
          <ChevronRight className="w-4 h-4 text-[#9CA3AF]" />
        </button>

        <button
          type="button"
          onClick={onOpenDocuments}
          className="w-full px-4 py-3.5 min-h-[56px] flex items-center justify-between gap-3 hover:bg-white/[0.04] transition-colors"
        >
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-sky-950/75 border border-sky-500/30 text-sky-300 flex items-center justify-center">
              <FolderOpen className="w-4 h-4" />
            </div>
            <div className="text-left">
              <p className="text-sm font-semibold text-[#F5F5F0]">KYC &amp; Document Vault</p>
              <p className="text-xs text-[#9CA3AF] font-mono tabular-nums">
                {documentsCount} uploaded records
              </p>
            </div>
          </div>
          <ChevronRight className="w-4 h-4 text-[#9CA3AF]" />
        </button>

        <button
          type="button"
          onClick={onOpenLetters}
          className="w-full px-4 py-3.5 min-h-[56px] flex items-center justify-between gap-3 hover:bg-white/[0.04] transition-colors"
        >
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-purple-950/75 border border-purple-500/30 text-purple-300 flex items-center justify-center">
              <FileBadge className="w-4 h-4" />
            </div>
            <div className="text-left">
              <p className="text-sm font-semibold text-[#F5F5F0]">HR Letters</p>
              <p className="text-xs text-[#9CA3AF] font-mono tabular-nums">
                {lettersCount} official letters
              </p>
            </div>
          </div>
          <ChevronRight className="w-4 h-4 text-[#9CA3AF]" />
        </button>
      </section>
      </div>

      {/* In-App PWA Install CTA */}
      <PWAInstallButton variant="full" />

      {/* Sign Out Action */}
      <button
        type="button"
        onClick={onSignOut}
        className="w-full min-h-[48px] px-4 py-3 rounded-2xl bg-[#171717] border border-[#A31C1B]/45 text-[#FCA5A5] hover:bg-[#A31C1B]/15 text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors"
      >
        <LogOut className="w-4 h-4" />
        <span>Sign Out of Tulsi Greens</span>
      </button>

      {/* Legal Links */}
      <div className="pt-1 pb-2 flex items-center justify-center gap-3 text-xs text-[#9CA3AF]">
        <Link href="/privacy-policy" className="hover:text-[#F5F5F0] hover:underline">
          Privacy Policy
        </Link>
        <span>·</span>
        <Link href="/terms-and-conditions" className="hover:text-[#F5F5F0] hover:underline">
          Terms &amp; Conditions
        </Link>
      </div>
    </div>
  );
}
