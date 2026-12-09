'use client';

import React, { useMemo } from 'react';
import {
  X,
  MapPin,
  Phone,
  Mail,
  ShieldCheck,
  CheckCircle2,
  Printer,
  Droplets,
  AlertCircle,
} from 'lucide-react';
import { getInitials } from '@/lib/staff-helpers';
import EmployeeAvatar from '@/components/EmployeeAvatar';
import {
  DEFAULT_COMPANY_SETTINGS,
  generateBarcodeBars,
  generateDeterministicQrMatrix,
  getDisplayEmpCode,
  isSafeHttpUrl,
} from '@/lib/hr-letters';
import type { CompanySettings, UserProfile } from '@/types/database';

interface DigitalIdCardModalProps {
  open: boolean;
  profile: UserProfile;
  companySettings?: CompanySettings | null;
  onClose: () => void;
}

export default function DigitalIdCardModal({
  open,
  profile,
  companySettings,
  onClose,
}: DigitalIdCardModalProps) {
  const empCode = getDisplayEmpCode(profile);
  const company = companySettings || DEFAULT_COMPANY_SETTINGS;
  const hasCompanyLogo = isSafeHttpUrl(company.logo_url);

  const qrMatrix = useMemo(
    () => generateDeterministicQrMatrix(`${empCode}|${profile.id}|${profile.email}`),
    [empCode, profile.id, profile.email]
  );

  const barcodeBars = useMemo(() => generateBarcodeBars(empCode), [empCode]);

  const barcodeRects = useMemo(() => {
    const rects: Array<{ x: number; w: number }> = [];
    let x = 0;
    barcodeBars.forEach((width, idx) => {
      if (idx % 2 === 0) {
        rects.push({ x, w: width });
      }
      x += width;
    });
    return { rects, totalWidth: x };
  }, [barcodeBars]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-[#06110C]/85 backdrop-blur-sm sm:p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="digital-id-title"
    >
      <div className="bg-white w-full max-w-md rounded-t-3xl sm:rounded-2xl border border-white/[0.12] shadow-[0_16px_44px_rgba(0,0,0,0.65)] overflow-hidden print-only-id-card">
        {/* Top Modal Controls (hidden on print) */}
        <div className="px-4 py-3 border-b border-white/[0.08] flex items-center justify-between bg-[#171717] no-print">
          <span className="font-serif text-xs font-bold text-[#F5F5F0]">Employee Digital ID Card</span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#A31C1B] hover:bg-[#B92423] text-[#F5F5F0] text-xs font-semibold transition-colors"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>Print / Save ID</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close ID card"
              className="p-1.5 rounded-lg text-[#9CA3AF] hover:bg-white/[0.08] hover:text-[#F5F5F0] transition-colors"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Printable ID Card Header */}
        <div className="bg-gradient-to-br from-[#0D261B] via-[#06110C] to-[#171717] px-5 pt-5 pb-12 text-[#F5F5F0] relative border-b border-[#4D7C3E]/30">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              {hasCompanyLogo && company.logo_url ? (
                /* eslint-disable-next-line @next/next/no-img-element */
                <img
                  src={company.logo_url}
                  alt={company.company_name}
                  className="w-9 h-9 rounded-lg object-contain bg-[#F5F5F0] p-0.5 shrink-0"
                />
              ) : (
                <div className="w-9 h-9 rounded-lg bg-[#F5F5F0] flex items-center justify-center shrink-0 p-1">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src="/tulsi-leaf-mark.png"
                    alt="Tulsi Greens"
                    className="w-full h-full object-contain"
                  />
                </div>
              )}
              <div className="min-w-0">
                <p id="digital-id-title" className="font-serif text-sm font-bold leading-tight truncate text-[#F5F5F0]">
                  {company.company_name}
                </p>
                <p className="text-[11px] text-[#86EFAC]">Official Employee Identity Card</p>
              </div>
            </div>
            <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#86EFAC] shrink-0">
              <CheckCircle2 className="w-3.5 h-3.5" />
              {profile.is_active ? 'Verified' : 'Inactive'}
            </span>
          </div>
        </div>

        {/* Card Body */}
        <div className="px-5 pb-6 -mt-8 relative">
          <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs space-y-4">
            {/* Employee Photo + Core Identity + QR */}
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <EmployeeAvatar
                  photoUrlOrPath={profile.profile_photo_url}
                  fullName={profile.full_name}
                  fallbackText={getInitials(profile.full_name)}
                  className="w-16 h-16 rounded-2xl object-cover border-2 border-emerald-200 shrink-0"
                  fallbackClassName="w-16 h-16 rounded-2xl bg-[#ECFDF5] border border-emerald-200 text-[#0F5132] flex items-center justify-center text-lg font-bold shrink-0"
                />
                <div className="min-w-0">
                  <h3 className="text-base font-bold text-slate-900 truncate">
                    {profile.full_name}
                  </h3>
                  <p className="text-xs font-semibold text-[#0F5132] truncate">
                    {profile.designation || profile.role}
                  </p>
                  <p className="text-[11px] font-mono tabular-nums text-slate-500 mt-0.5">
                    {empCode}
                  </p>
                </div>
              </div>

              {/* Deterministic QR Verification Matrix */}
              <div className="p-1.5 rounded-xl border border-slate-200 bg-white shrink-0">
                <svg
                  viewBox="0 0 21 21"
                  className="w-14 h-14 text-slate-900"
                  role="img"
                  aria-label={`Verification QR code for ${empCode}`}
                >
                  {qrMatrix.map((row, r) =>
                    row.map((filled, c) =>
                      filled ? (
                        <rect key={`${r}-${c}`} x={c} y={r} width={1} height={1} fill="currentColor" />
                      ) : null
                    )
                  )}
                </svg>
              </div>
            </div>

            {/* Metadata Rows */}
            <div className="divide-y divide-slate-100 border-t border-slate-100 text-xs">
              <div className="py-2.5 flex items-center justify-between gap-3">
                <span className="text-slate-500 flex items-center gap-2 shrink-0">
                  <MapPin className="w-3.5 h-3.5 text-slate-400" />
                  Branch &amp; Dept
                </span>
                <span className="font-semibold text-slate-900 text-right truncate">
                  {profile.branches?.name || 'Head Office'}
                  {profile.department ? ` · ${profile.department}` : ''}
                </span>
              </div>

              <div className="py-2.5 flex items-center justify-between gap-3">
                <span className="text-slate-500 flex items-center gap-2 shrink-0">
                  <Droplets className="w-3.5 h-3.5 text-slate-400" />
                  Blood Group
                </span>
                <span className="font-bold text-red-700 font-mono">
                  {profile.blood_group || 'Not Set'}
                </span>
              </div>

              <div className="py-2.5 flex items-center justify-between gap-3">
                <span className="text-slate-500 flex items-center gap-2 shrink-0">
                  <AlertCircle className="w-3.5 h-3.5 text-slate-400" />
                  Emergency Contact
                </span>
                <span className="font-mono tabular-nums font-semibold text-slate-900">
                  {profile.emergency_contact || 'Not Set'}
                </span>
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
                  <Mail className="w-3.5 h-3.5 text-slate-400" />
                  Email
                </span>
                <span className="font-medium text-slate-900 truncate">{profile.email}</span>
              </div>

              <div className="py-2.5 flex items-center justify-between gap-3">
                <span className="text-slate-500 flex items-center gap-2 shrink-0">
                  <ShieldCheck className="w-3.5 h-3.5 text-slate-400" />
                  Verification
                </span>
                <span className="font-semibold text-slate-900 capitalize">
                  {profile.attendance_mode === 'both'
                    ? 'Selfie + Live GPS'
                    : profile.attendance_mode.replace('_', ' ')}
                </span>
              </div>
            </div>

            {/* Deterministic Employee Code Barcode */}
            <div className="pt-3 border-t border-slate-100 flex flex-col items-center gap-1">
              <svg
                viewBox={`0 0 ${Math.max(1, barcodeRects.totalWidth)} 28`}
                className="w-full max-w-[240px] h-8 text-slate-900"
                preserveAspectRatio="none"
                role="img"
                aria-label={`Employee barcode ${empCode}`}
              >
                {barcodeRects.rects.map((bar, idx) => (
                  <rect
                    key={idx}
                    x={bar.x}
                    y={0}
                    width={bar.w}
                    height={28}
                    fill="currentColor"
                  />
                ))}
              </svg>
              <span className="text-[11px] font-mono tracking-widest text-slate-600">
                {empCode}
              </span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
