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
} from 'lucide-react';
import { supabase } from '@/lib/supabase';
import type { Organization, UserProfile } from '@/types/database';

interface CompanyPlanPanelProps {
  profile: UserProfile;
}

const PLAN_LABELS: Record<Organization['subscription_plan'], string> = {
  trial: 'Free Trial',
  starter: 'Starter SaaS',
  pro: 'Pro Enterprise',
};

export default function CompanyPlanPanel({ profile }: CompanyPlanPanelProps) {
  const [org, setOrg] = useState<Organization | null>(null);
  const [activeStaffCount, setActiveStaffCount] = useState(0);
  const [totalUsersCount, setTotalUsersCount] = useState(0);
  const [branchCount, setBranchCount] = useState(0);

  const [orgName, setOrgName] = useState('');
  const [logoUrl, setLogoUrl] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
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
      const [orgRes, usersRes, branchesRes] = await Promise.all([
        profile.organization_id
          ? supabase
              .from('organizations')
              .select('*')
              .eq('id', profile.organization_id)
              .maybeSingle()
          : supabase.from('organizations').select('*').limit(1).maybeSingle(),
        supabase.from('users').select('id, is_active, role'),
        supabase.from('branches').select('id', { count: 'exact', head: true }),
      ]);

      if (orgRes.error) {
        throw new Error(
          `Unable to load organizations table (${orgRes.error.message}). Run the latest supabase/migration.sql to enable multi-tenant SaaS settings.`
        );
      }
      if (usersRes.error) throw usersRes.error;
      if (branchesRes.error) throw branchesRes.error;

      const orgRow = orgRes.data as Organization | null;
      setOrg(orgRow);
      if (orgRow) {
        setOrgName(orgRow.name);
        setLogoUrl(orgRow.logo_url || '');
      }

      const allUsers = (usersRes.data as Array<{ id: string; is_active: boolean; role: string }>) ?? [];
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

  const handleSaveOrg = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!org) return;
    setError(null);
    setFeedback(null);

    const trimmedName = orgName.trim();
    if (!trimmedName) {
      setError('Organization name cannot be empty.');
      return;
    }

    const trimmedLogo = logoUrl.trim();
    if (trimmedLogo) {
      try {
        const parsed = new URL(trimmedLogo);
        if (parsed.protocol !== 'https:') {
          setError('Logo URL must use a valid https:// address.');
          return;
        }
      } catch {
        setError('Enter a valid https:// Logo URL or leave blank.');
        return;
      }
    }

    setSaving(true);
    try {
      const { error: updateErr } = await supabase
        .from('organizations')
        .update({
          name: trimmedName,
          logo_url: trimmedLogo || null,
        })
        .eq('id', org.id);

      if (updateErr) throw updateErr;
      setFeedback('Organization workspace settings updated.');
      await loadWorkspace();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update organization.');
    } finally {
      setSaving(false);
    }
  };

  const handleCopyInviteLink = async () => {
    if (!inviteUrl) return;
    try {
      await navigator.clipboard.writeText(inviteUrl);
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2000);
    } catch {
      // Clipboard fallback ignored
    }
  };

  const whatsappShareHref = inviteUrl
    ? `https://wa.me/?text=${encodeURIComponent(
        `Install the ${org?.name || 'Tulsi Green'} Attendance & Payroll App to mark attendance, check shifts, and view payslips: ${inviteUrl}`
      )}`
    : '#';

  const staffLimit = org?.staff_limit ?? 25;
  const capacityPct = Math.min(100, Math.round((activeStaffCount / Math.max(1, staffLimit)) * 100));
  const nearLimit = capacityPct >= 85;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-bold text-slate-900">Company &amp; Plan</h1>
        <p className="text-xs text-slate-500 mt-0.5">
          Manage your multi-tenant SaaS organization identity, active staff capacity, and employee PWA invite link
        </p>
      </div>

      {feedback && (
        <div className="flex items-center gap-2 p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-800">
          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
          <span>{feedback}</span>
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="flex items-start gap-2 p-3.5 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700"
        >
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}

      {loading ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-7 h-64 bg-white border border-slate-200 rounded-xl animate-pulse" />
          <div className="lg:col-span-5 h-64 bg-white border border-slate-200 rounded-xl animate-pulse" />
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left Column: Organization Profile Form */}
          <form
            onSubmit={handleSaveOrg}
            className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-6 space-y-5"
          >
            <div className="flex items-center gap-3 pb-4 border-b border-slate-100">
              <div className="w-10 h-10 rounded-xl bg-emerald-50 text-[#0F5132] flex items-center justify-center shrink-0">
                <Building2 className="w-5 h-5" />
              </div>
              <div>
                <h2 className="text-sm font-bold text-slate-900">Organization Profile</h2>
                <p className="text-xs text-slate-500">
                  Tenant ID:{' '}
                  <span className="font-mono tabular-nums text-slate-700">
                    {org ? org.id.slice(0, 12) : 'Pending Migration'}
                  </span>
                </p>
              </div>
            </div>

            <div className="space-y-4">
              <div>
                <label
                  htmlFor="org-name-input"
                  className="block text-xs font-semibold text-slate-700 mb-1.5"
                >
                  Organization / Company Name
                </label>
                <input
                  id="org-name-input"
                  type="text"
                  required
                  disabled={!org}
                  value={orgName}
                  onChange={(e) => setOrgName(e.target.value)}
                  placeholder="Tulsi Green Enterprises"
                  className="w-full px-3.5 py-2.5 text-sm border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-[#15803D] disabled:bg-slate-50"
                />
              </div>

              <div>
                <label
                  htmlFor="org-logo-input"
                  className="block text-xs font-semibold text-slate-700 mb-1.5"
                >
                  Company Logo URL (Optional, https://)
                </label>
                <input
                  id="org-logo-input"
                  type="url"
                  disabled={!org}
                  value={logoUrl}
                  onChange={(e) => setLogoUrl(e.target.value)}
                  placeholder="https://your-company.com/logo.png"
                  className="w-full px-3.5 py-2.5 text-sm border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-[#15803D] disabled:bg-slate-50"
                />
              </div>
            </div>

            <div className="pt-2 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-xs text-slate-500">
                <ShieldCheck className="w-4 h-4 text-[#15803D] shrink-0" />
                <span>All branches, logs, shifts, leaves &amp; payroll are isolated by organization.</span>
              </div>
              <button
                type="submit"
                disabled={saving || !org}
                className="min-h-[42px] px-4 py-2 rounded-xl bg-[#0F5132] hover:bg-[#15803D] disabled:bg-slate-400 text-white text-xs font-semibold inline-flex items-center gap-2 transition-colors whitespace-nowrap shrink-0"
              >
                {saving ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Save className="w-4 h-4" />
                )}
                <span>Save Changes</span>
              </button>
            </div>
          </form>

          {/* Right Column: Plan Capacity + Employee PWA Invite */}
          <div className="lg:col-span-5 space-y-6">
            {/* Subscription Plan & Capacity */}
            <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <div className="w-9 h-9 rounded-xl bg-emerald-50 text-[#0F5132] flex items-center justify-center">
                    <Users className="w-4 h-4" />
                  </div>
                  <div>
                    <h2 className="text-sm font-bold text-slate-900">Subscription Plan</h2>
                    <p className="text-xs text-[#15803D] font-semibold">
                      {org ? PLAN_LABELS[org.subscription_plan] : 'Not Configured'}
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

            {/* Employee PWA Invite Link */}
            <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-emerald-50 text-[#0F5132] flex items-center justify-center">
                  <Smartphone className="w-4 h-4" />
                </div>
                <div>
                  <h2 className="text-sm font-bold text-slate-900">Employee PWA Invite Link</h2>
                  <p className="text-xs text-slate-500">
                    Share this link with staff to install Tulsi Green on Android, iOS, or Desktop
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2 p-2.5 rounded-xl bg-slate-50 border border-slate-200">
                <span className="text-xs font-mono text-slate-700 truncate flex-1 px-1">
                  {inviteUrl || 'Loading workspace URL...'}
                </span>
                <button
                  type="button"
                  onClick={handleCopyInviteLink}
                  className="min-h-[36px] px-3 py-1.5 rounded-lg bg-white border border-slate-200 hover:bg-slate-100 text-xs font-semibold text-slate-700 inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
                >
                  {copiedLink ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-emerald-600" />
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

              <a
                href={whatsappShareHref}
                target="_blank"
                rel="noreferrer"
                className="w-full min-h-[42px] px-4 py-2 rounded-xl bg-[#0F5132] hover:bg-[#15803D] text-white text-xs font-semibold inline-flex items-center justify-center gap-2 transition-colors"
              >
                <Share2 className="w-4 h-4" />
                <span>Share App Link via WhatsApp</span>
              </a>
            </section>
          </div>
        </div>
      )}
    </div>
  );
}
