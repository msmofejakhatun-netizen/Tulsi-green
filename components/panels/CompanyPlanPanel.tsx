'use client';

import React, { useEffect, useState, useCallback } from 'react';
import {
  Building2,
  Users,
  Copy,
  Check,
  Share2,
  Save,
  Loader2,
  AlertCircle,
  CheckCircle2,
  ShieldCheck,
  Smartphone,
  Upload,
  FileBadge,
  PenTool,
  Image as ImageIcon,
} from 'lucide-react';
import { supabase } from '@/lib/supabase';
import {
  DEFAULT_COMPANY_SETTINGS,
  isSafeHttpUrl,
  validateUploadFile,
} from '@/lib/hr-letters';
import AttendanceSettingsCard from '@/components/panels/AttendanceSettingsCard';
import type { CompanySettings, Organization, UserProfile } from '@/types/database';

interface CompanyPlanPanelProps {
  profile: UserProfile;
}

const PLAN_LABELS: Record<Organization['subscription_plan'], string> = {
  trial: 'Free Trial',
  starter: 'Starter SaaS',
  pro: 'Pro Enterprise',
};

const IMAGE_MIME_TYPES = ['image/jpeg', 'image/png', 'image/webp'];

export default function CompanyPlanPanel({ profile }: CompanyPlanPanelProps) {
  const [org, setOrg] = useState<Organization | null>(null);
  const [activeStaffCount, setActiveStaffCount] = useState(0);
  const [totalUsersCount, setTotalUsersCount] = useState(0);
  const [branchCount, setBranchCount] = useState(0);

  // Organization & Letterhead Settings state
  const [companyName, setCompanyName] = useState(DEFAULT_COMPANY_SETTINGS.company_name);
  const [address, setAddress] = useState(DEFAULT_COMPANY_SETTINGS.address);
  const [phone, setPhone] = useState(DEFAULT_COMPANY_SETTINGS.phone);
  const [email, setEmail] = useState(DEFAULT_COMPANY_SETTINGS.email);
  const [gstCin, setGstCin] = useState('');
  const [hrName, setHrName] = useState(DEFAULT_COMPANY_SETTINGS.hr_name);
  const [hrDesignation, setHrDesignation] = useState(DEFAULT_COMPANY_SETTINGS.hr_designation);
  const [logoUrl, setLogoUrl] = useState('');
  const [signatureUrl, setSignatureUrl] = useState('');

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [uploadingAsset, setUploadingAsset] = useState<'logo' | 'signature' | null>(null);
  const [copiedLink, setCopiedLink] = useState(false);
  const [copiedSignupLink, setCopiedSignupLink] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [inviteUrl, setInviteUrl] = useState('');

  useEffect(() => {
    const frame = window.requestAnimationFrame(() => {
      setInviteUrl(window.location.origin);
    });
    return () => window.cancelAnimationFrame(frame);
  }, []);

  const loadWorkspace = useCallback(async () => {
    await Promise.resolve();
    setLoading(true);
    setError(null);
    try {
      const [orgRes, settingsRes, usersRes, branchesRes] = await Promise.all([
        profile.organization_id
          ? supabase
              .from('organizations')
              .select('*')
              .eq('id', profile.organization_id)
              .maybeSingle()
          : supabase.from('organizations').select('*').limit(1).maybeSingle(),
        supabase.from('company_settings').select('*').eq('id', 1).maybeSingle(),
        supabase.from('users').select('id, is_active, role'),
        supabase.from('branches').select('id', { count: 'exact', head: true }),
      ]);

      if (orgRes.error) {
        throw new Error(
          `Unable to load organizations table (${orgRes.error.message}). Run the latest supabase/migration.sql.`
        );
      }
      if (usersRes.error) throw usersRes.error;
      if (branchesRes.error) throw branchesRes.error;

      const orgRow = orgRes.data as Organization | null;
      setOrg(orgRow);

      const settingsRow = settingsRes.data as CompanySettings | null;
      if (settingsRow) {
        setCompanyName(settingsRow.company_name || orgRow?.name || DEFAULT_COMPANY_SETTINGS.company_name);
        setAddress(settingsRow.address || '');
        setPhone(settingsRow.phone || '');
        setEmail(settingsRow.email || '');
        setGstCin(settingsRow.gst_cin || '');
        setHrName(settingsRow.hr_name || DEFAULT_COMPANY_SETTINGS.hr_name);
        setHrDesignation(settingsRow.hr_designation || DEFAULT_COMPANY_SETTINGS.hr_designation);
        setLogoUrl(settingsRow.logo_url || orgRow?.logo_url || '');
        setSignatureUrl(settingsRow.signature_url || '');
      } else if (orgRow) {
        setCompanyName(orgRow.name);
        setLogoUrl(orgRow.logo_url || '');
      }

      const allUsers =
        (usersRes.data as Array<{ id: string; is_active: boolean; role: string }>) ?? [];
      setTotalUsersCount(allUsers.length);
      setActiveStaffCount(allUsers.filter((u) => u.is_active).length);
      setBranchCount(branchesRes.count ?? 0);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load workspace settings.');
    } finally {
      setLoading(false);
    }
  }, [profile.organization_id]);

  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => {
      if (active) return loadWorkspace();
    });
    return () => {
      active = false;
    };
  }, [loadWorkspace]);

  const handleAssetUpload = async (kind: 'logo' | 'signature', file: File | null) => {
    if (!file) return;
    setError(null);
    setFeedback(null);

    const check = validateUploadFile(file, IMAGE_MIME_TYPES, 5);
    if (!check.valid || !check.safeExt) {
      setError(check.error || 'Please choose a valid PNG, JPG, or WEBP image (max 5 MB).');
      return;
    }

    setUploadingAsset(kind);
    try {
      const path = `${kind}/${kind}-${Date.now()}.${check.safeExt}`;
      const { error: uploadErr } = await supabase.storage
        .from('company-assets')
        .upload(path, file, {
          contentType: file.type,
          upsert: true,
        });

      if (uploadErr) {
        throw new Error(
          `Asset upload failed (${uploadErr.message}). Ensure the "company-assets" bucket exists in Supabase Storage.`
        );
      }

      const { data: pub } = supabase.storage.from('company-assets').getPublicUrl(path);
      if (kind === 'logo') {
        setLogoUrl(pub.publicUrl);
        setFeedback('Company logo uploaded. Click "Save Letterhead & Company Settings" to persist.');
      } else {
        setSignatureUrl(pub.publicUrl);
        setFeedback('Digital signature & stamp uploaded. Click "Save Letterhead & Company Settings" to persist.');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to upload asset.');
    } finally {
      setUploadingAsset(null);
    }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setFeedback(null);

    const trimmedName = companyName.trim();
    if (!trimmedName) {
      setError('Company name cannot be empty.');
      return;
    }

    const trimmedLogo = logoUrl.trim();
    if (trimmedLogo && !isSafeHttpUrl(trimmedLogo)) {
      setError('Company Logo URL must be a valid https:// or http:// URL.');
      return;
    }

    const trimmedSig = signatureUrl.trim();
    if (trimmedSig && !isSafeHttpUrl(trimmedSig)) {
      setError('Digital Signature URL must be a valid https:// or http:// URL.');
      return;
    }

    setSaving(true);
    try {
      // 1. Upsert company_settings row (id = 1)
      const { error: settingsErr } = await supabase.from('company_settings').upsert(
        {
          id: 1,
          organization_id: org?.id || profile.organization_id || null,
          company_name: trimmedName,
          address: address.trim(),
          phone: phone.trim(),
          email: email.trim(),
          gst_cin: gstCin.trim().toUpperCase(),
          logo_url: trimmedLogo || null,
          signature_url: trimmedSig || null,
          hr_name: hrName.trim() || 'HR Manager',
          hr_designation: hrDesignation.trim() || 'Authorized Signatory',
        },
        { onConflict: 'id' }
      );

      if (settingsErr) {
        throw new Error(
          `Failed to save company_settings (${settingsErr.message}). Run the latest supabase/migration.sql.`
        );
      }

      // 2. Keep multi-tenant organizations table synced
      if (org) {
        const { error: orgErr } = await supabase
          .from('organizations')
          .update({
            name: trimmedName,
            logo_url: trimmedLogo || null,
          })
          .eq('id', org.id);
        if (orgErr) throw orgErr;
      }

      setFeedback(
        'Company & Letterhead settings saved. Official HR Letters, Salary Slips, and Digital ID Cards will now reflect these details.'
      );
      await loadWorkspace();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save settings.');
    } finally {
      setSaving(false);
    }
  };

  const handleCopyLink = async (url: string, isSignup = false) => {
    if (!url) return;
    try {
      await navigator.clipboard.writeText(url);
      if (isSignup) {
        setCopiedSignupLink(true);
        setTimeout(() => setCopiedSignupLink(false), 2000);
      } else {
        setCopiedLink(true);
        setTimeout(() => setCopiedLink(false), 2000);
      }
    } catch {
      // Clipboard fallback ignored
    }
  };

  const signupUrl = inviteUrl ? `${inviteUrl}/signup` : '';

  const whatsappShareHref = inviteUrl
    ? `https://wa.me/?text=${encodeURIComponent(
        `Welcome to ${companyName || 'Tulsi Greens'}! Register and upload your KYC documents here: ${signupUrl}\nOr install the attendance app: ${inviteUrl}`
      )}`
    : '#';

  const staffLimit = org?.staff_limit ?? 25;
  const capacityPct = Math.min(100, Math.round((activeStaffCount / Math.max(1, staffLimit)) * 100));
  const nearLimit = capacityPct >= 85;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-serif text-xl font-bold text-slate-900">Admin Settings &amp; Company</h1>
        <p className="text-xs text-slate-600 mt-0.5">
          Configure global attendance duty-hour rules, official HR letterhead branding, authorized digital signature, and onboarding links
        </p>
      </div>

      {/* Global Attendance & Duty Hours Settings */}
      <AttendanceSettingsCard canEdit />

      {feedback && (
        <div className="flex items-center gap-2 p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-[#15803D]">
          <CheckCircle2 className="w-4 h-4 text-[#15803D] shrink-0" />
          <span>{feedback}</span>
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="flex items-start gap-2 p-3.5 rounded-xl bg-red-50 border border-red-200 text-xs text-[#A31C1B]"
        >
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}

      {loading ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-7 h-96 bg-white border border-slate-200 rounded-xl animate-pulse" />
          <div className="lg:col-span-5 h-96 bg-white border border-slate-200 rounded-xl animate-pulse" />
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left Column: Company & Letterhead Settings Form */}
          <form
            onSubmit={handleSaveSettings}
            className="lg:col-span-7 bg-white border border-slate-200 shadow-xs rounded-xl p-6 space-y-5"
          >
            <div className="flex items-center gap-3 pb-4 border-b border-slate-200">
              <div className="w-10 h-10 rounded-xl bg-emerald-50 border border-emerald-200 text-[#15803D] flex items-center justify-center shrink-0">
                <FileBadge className="w-5 h-5" />
              </div>
              <div>
                <h2 className="font-serif text-sm font-bold text-slate-900">
                  Official Company &amp; HR Letterhead
                </h2>
                <p className="text-xs text-slate-500">
                  Applied automatically to Offer, Appointment, Joining, Experience Letters, Salary Slips &amp; ID Cards
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Registered Company / Organization Name <span className="text-[#A31C1B]">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={companyName}
                  onChange={(e) => setCompanyName(e.target.value)}
                  placeholder="Tulsi Greens Pvt. Ltd."
                  className="w-full px-3.5 py-2.5 text-sm bg-white border border-slate-300 text-slate-900 placeholder:text-slate-400 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#0E68B3]/20 focus:border-[#0E68B3]"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Corporate / Registered Office Address
                </label>
                <input
                  type="text"
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  placeholder="123 Business Park, MG Road, Bengaluru 560001"
                  className="w-full px-3.5 py-2.5 text-sm bg-white border border-slate-300 text-slate-900 placeholder:text-slate-400 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#0E68B3]/20 focus:border-[#0E68B3]"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Official Contact Phone
                </label>
                <input
                  type="text"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="+91 98765 43210"
                  className="w-full px-3.5 py-2.5 text-sm font-mono bg-white border border-slate-300 text-slate-900 placeholder:text-slate-400 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#0E68B3]/20 focus:border-[#0E68B3]"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Official HR Email
                </label>
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="hr@tulsigreen.com"
                  className="w-full px-3.5 py-2.5 text-sm bg-white border border-slate-300 text-slate-900 placeholder:text-slate-400 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#0E68B3]/20 focus:border-[#0E68B3]"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  GSTIN / CIN Registration Number (Optional)
                </label>
                <input
                  type="text"
                  value={gstCin}
                  onChange={(e) => setGstCin(e.target.value.toUpperCase())}
                  placeholder="e.g. 29AABCT1234F1Z5"
                  className="w-full px-3.5 py-2.5 text-sm font-mono uppercase bg-white border border-slate-300 text-slate-900 placeholder:text-slate-400 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#0E68B3]/20 focus:border-[#0E68B3]"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  HR Signatory Name
                </label>
                <input
                  type="text"
                  value={hrName}
                  onChange={(e) => setHrName(e.target.value)}
                  placeholder="e.g. Ananya Deshmukh"
                  className="w-full px-3.5 py-2.5 text-sm bg-white border border-slate-300 text-slate-900 placeholder:text-slate-400 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#0E68B3]/20 focus:border-[#0E68B3]"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Signatory Designation
                </label>
                <input
                  type="text"
                  value={hrDesignation}
                  onChange={(e) => setHrDesignation(e.target.value)}
                  placeholder="e.g. Head of HR / Director"
                  className="w-full px-3.5 py-2.5 text-sm bg-white border border-slate-300 text-slate-900 placeholder:text-slate-400 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#0E68B3]/20 focus:border-[#0E68B3]"
                />
              </div>
            </div>

            {/* Company Logo Upload */}
            <div className="p-4 rounded-xl border border-slate-200 bg-slate-50 space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  {isSafeHttpUrl(logoUrl) ? (
                    /* eslint-disable-next-line @next/next/no-img-element */
                    <img
                      src={logoUrl}
                      alt="Company logo preview"
                      className="w-12 h-12 rounded-lg object-contain bg-white border border-slate-200 p-1 shrink-0"
                    />
                  ) : (
                    <div className="w-12 h-12 rounded-lg bg-white border border-slate-200 text-slate-400 flex items-center justify-center shrink-0">
                      <ImageIcon className="w-5 h-5" />
                    </div>
                  )}
                  <div>
                    <p className="text-xs font-bold text-slate-900">Company Logo</p>
                    <p className="text-[11px] text-slate-500">
                      PNG, JPG, or WEBP (uploaded to Supabase Storage)
                    </p>
                  </div>
                </div>
                <label className="min-h-[38px] px-3.5 py-2 rounded-lg bg-white border border-slate-200 hover:bg-slate-100 text-xs font-semibold text-slate-700 inline-flex items-center gap-1.5 cursor-pointer shrink-0 shadow-xs">
                  {uploadingAsset === 'logo' ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Upload className="w-3.5 h-3.5" />
                  )}
                  <span>Upload Logo</span>
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    disabled={uploadingAsset !== null}
                    onChange={(e) => handleAssetUpload('logo', e.target.files?.[0] || null)}
                    className="hidden"
                  />
                </label>
              </div>
              <input
                type="url"
                value={logoUrl}
                onChange={(e) => setLogoUrl(e.target.value)}
                placeholder="Or paste https:// logo URL"
                className="w-full px-3 py-2 text-xs font-mono border border-slate-300 rounded-lg bg-white text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#0E68B3]/20 focus:border-[#0E68B3]"
              />
            </div>

            {/* Digital Signature & Stamp Upload */}
            <div className="p-4 rounded-xl border border-slate-200 bg-slate-50 space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  {isSafeHttpUrl(signatureUrl) ? (
                    /* eslint-disable-next-line @next/next/no-img-element */
                    <img
                      src={signatureUrl}
                      alt="Digital signature preview"
                      className="h-12 max-w-[120px] rounded-lg object-contain bg-white border border-slate-200 p-1 shrink-0"
                    />
                  ) : (
                    <div className="w-12 h-12 rounded-lg bg-white border border-slate-200 text-slate-400 flex items-center justify-center shrink-0">
                      <PenTool className="w-5 h-5" />
                    </div>
                  )}
                  <div>
                    <p className="text-xs font-bold text-slate-900">
                      Authorized Signatory Digital Signature &amp; Stamp
                    </p>
                    <p className="text-[11px] text-slate-500">
                      Transparent PNG recommended for HR Letters &amp; Salary Slips
                    </p>
                  </div>
                </div>
                <label className="min-h-[38px] px-3.5 py-2 rounded-lg bg-white border border-slate-200 hover:bg-slate-100 text-xs font-semibold text-slate-700 inline-flex items-center gap-1.5 cursor-pointer shrink-0 shadow-xs">
                  {uploadingAsset === 'signature' ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Upload className="w-3.5 h-3.5" />
                  )}
                  <span>Upload Signature</span>
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    disabled={uploadingAsset !== null}
                    onChange={(e) => handleAssetUpload('signature', e.target.files?.[0] || null)}
                    className="hidden"
                  />
                </label>
              </div>
              <input
                type="url"
                value={signatureUrl}
                onChange={(e) => setSignatureUrl(e.target.value)}
                placeholder="Or paste https:// signature image URL"
                className="w-full px-3 py-2 text-xs font-mono border border-slate-300 rounded-lg bg-white text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#0E68B3]/20 focus:border-[#0E68B3]"
              />
            </div>

            <div className="pt-2 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-xs text-slate-500">
                <ShieldCheck className="w-4 h-4 text-[#15803D] shrink-0" />
                <span>
                  Tenant:{' '}
                  <span className="font-mono text-slate-700">
                    {org ? org.id.slice(0, 12) : 'Default'}
                  </span>
                </span>
              </div>
              <button
                type="submit"
                disabled={saving}
                className="min-h-[42px] px-4 py-2 rounded-xl bg-[#A31C1B] hover:bg-[#B92423] disabled:opacity-40 text-white text-xs font-semibold inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap shrink-0 shadow-xs"
              >
                {saving ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Save className="w-4 h-4" />
                )}
                <span>Save Letterhead &amp; Company Settings</span>
              </button>
            </div>
          </form>

          {/* Right Column: Plan Capacity + Employee Onboarding & PWA Invite Links */}
          <div className="lg:col-span-5 space-y-6">
            {/* Subscription Plan & Capacity */}
            <section className="bg-white border border-slate-200 shadow-xs rounded-xl p-6 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <div className="w-9 h-9 rounded-xl bg-emerald-50 border border-emerald-200 text-[#15803D] flex items-center justify-center">
                    <Users className="w-4 h-4" />
                  </div>
                  <div>
                    <h2 className="font-serif text-sm font-bold text-slate-900">Subscription Plan</h2>
                    <p className="text-xs text-[#15803D] font-semibold">
                      {org ? PLAN_LABELS[org.subscription_plan] : 'Active Workspace'}
                    </p>
                  </div>
                </div>
                <span className="text-xs font-mono tabular-nums font-semibold text-slate-500">
                  {branchCount} {branchCount === 1 ? 'branch' : 'branches'}
                </span>
              </div>

              <div className="space-y-2 pt-2 border-t border-slate-100">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-slate-600 font-medium">Active Staff Capacity</span>
                  <span className="font-mono tabular-nums font-bold text-slate-900">
                    {activeStaffCount} / {staffLimit} active
                  </span>
                </div>

                <div className="w-full h-2 bg-slate-100 rounded-full overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all ${
                      nearLimit ? 'bg-amber-500' : 'bg-[#15803D]'
                    }`}
                    style={{ width: `${capacityPct}%` }}
                  />
                </div>

                <div className="flex items-center justify-between text-[11px] text-slate-500 font-mono tabular-nums">
                  <span>{totalUsersCount} total accounts</span>
                  <span>{Math.max(0, staffLimit - activeStaffCount)} seats remaining</span>
                </div>
              </div>
            </section>

            {/* Employee Onboarding & PWA Invite Links */}
            <section className="bg-white border border-slate-200 shadow-xs rounded-xl p-6 space-y-4">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-emerald-50 border border-emerald-200 text-[#15803D] flex items-center justify-center">
                  <Smartphone className="w-4 h-4" />
                </div>
                <div>
                  <h2 className="font-serif text-sm font-bold text-slate-900">
                    Onboarding &amp; App Invite Links
                  </h2>
                  <p className="text-xs text-slate-500">
                    Share direct KYC self-signup or PWA install links with new hires
                  </p>
                </div>
              </div>

              <div className="space-y-2">
                <p className="text-[11px] font-semibold text-slate-700">
                  Employee Self-Signup &amp; KYC Portal
                </p>
                <div className="flex items-center gap-2 p-2.5 rounded-xl bg-slate-50 border border-slate-200">
                  <span className="text-xs font-mono text-slate-700 truncate flex-1 px-1">
                    {signupUrl || 'Loading URL...'}
                  </span>
                  <button
                    type="button"
                    onClick={() => handleCopyLink(signupUrl, true)}
                    className="min-h-[36px] px-3 py-1.5 rounded-lg bg-white border border-slate-200 hover:bg-slate-100 text-xs font-semibold text-slate-700 inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
                  >
                    {copiedSignupLink ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-[#15803D]" />
                        <span>Copied</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" />
                        <span>Copy</span>
                      </>
                    )}
                  </button>
                </div>
              </div>

              <div className="space-y-2">
                <p className="text-[11px] font-semibold text-slate-700">
                  PWA App Install Gateway
                </p>
                <div className="flex items-center gap-2 p-2.5 rounded-xl bg-slate-50 border border-slate-200">
                  <span className="text-xs font-mono text-slate-700 truncate flex-1 px-1">
                    {inviteUrl || 'Loading workspace URL...'}
                  </span>
                  <button
                    type="button"
                    onClick={() => handleCopyLink(inviteUrl, false)}
                    className="min-h-[36px] px-3 py-1.5 rounded-lg bg-white border border-slate-200 hover:bg-slate-100 text-xs font-semibold text-slate-700 inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
                  >
                    {copiedLink ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-[#15803D]" />
                        <span>Copied</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" />
                        <span>Copy</span>
                      </>
                    )}
                  </button>
                </div>
              </div>

              <a
                href={whatsappShareHref}
                target="_blank"
                rel="noreferrer"
                className="w-full min-h-[42px] px-4 py-2 rounded-xl bg-[#15803D] hover:bg-[#166534] text-white text-xs font-semibold inline-flex items-center justify-center gap-2 transition-colors shadow-xs"
              >
                <Share2 className="w-4 h-4" />
                <span>Share Onboarding &amp; App Link via WhatsApp</span>
              </a>
            </section>

            {/* Quick Summary Note */}
            <div className="p-4 rounded-xl bg-emerald-50/80 border border-emerald-200 flex items-start gap-2.5 text-xs text-slate-700">
              <Building2 className="w-4 h-4 text-[#15803D] shrink-0 mt-0.5" />
              <p className="leading-relaxed">
                Need to issue official Offer, Appointment, Joining, or Experience letters? Open the{' '}
                <strong className="text-slate-900">HR Letters</strong> tab or approve pending employees in{' '}
                <strong className="text-slate-900">Staff &amp; Onboarding</strong> to auto-generate their full letter suite.
              </p>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
