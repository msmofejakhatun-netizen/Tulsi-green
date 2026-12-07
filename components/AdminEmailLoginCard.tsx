'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  Mail,
  Lock,
  Eye,
  EyeOff,
  Loader2,
  AlertCircle,
  CheckCircle2,
  ShieldCheck,
  Database,
} from 'lucide-react';
import { supabase, isSupabaseConfigured } from '@/lib/supabase';
import {
  bindFirstTimeDevice,
  getOrCreateDeviceId,
  getReadableDeviceLabel,
  normalizeStoredDeviceId,
  submitDeviceChangeRequest,
  syncRegisteredDeviceLabel,
} from '@/lib/device';
import DeviceLockCard, { type DeviceLockState } from '@/components/DeviceLockCard';
import SetupGuideModal from '@/components/SetupGuideModal';
import type { UserRole } from '@/types/database';

interface AdminEmailLoginCardProps {
  initialReason?: string | null;
  onSuccess?: () => void;
}

export default function AdminEmailLoginCard({
  initialReason,
  onSuccess,
}: AdminEmailLoginCardProps) {
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [sendingDeviceReq, setSendingDeviceReq] = useState(false);
  const [setupOpen, setSetupOpen] = useState(false);

  const [error, setError] = useState<string | null>(() => {
    if (initialReason === 'inactive') return 'Account Inactive — Contact Admin.';
    if (initialReason === 'device_mismatch') {
      return 'Your session ended because this account was authorized on a different device.';
    }
    return null;
  });
  const [infoMessage, setInfoMessage] = useState<string | null>(null);
  const [deviceLock, setDeviceLock] = useState<DeviceLockState | null>(null);

  const handleSendDeviceChangeRequest = async () => {
    if (!deviceLock || deviceLock.pendingRequestId || sendingDeviceReq) return;
    setSendingDeviceReq(true);
    setError(null);
    setInfoMessage(null);
    try {
      const res = await submitDeviceChangeRequest({
        email: deviceLock.email || email.trim().toLowerCase() || null,
        phone: deviceLock.phone || null,
        deviceId: getOrCreateDeviceId(),
        deviceLabel: getReadableDeviceLabel(),
      });
      if (!res.ok) {
        throw new Error(res.message || 'Unable to submit device change request.');
      }
      setDeviceLock((prev) =>
        prev ? { ...prev, pendingRequestId: res.requestId || 'submitted' } : prev
      );
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Unable to submit device change request.'
      );
    } finally {
      setSendingDeviceReq(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setInfoMessage(null);
    setDeviceLock(null);

    if (!isSupabaseConfigured) {
      setError(
        'Supabase environment variables (VITE_SUPABASE_URL & VITE_SUPABASE_ANON_KEY) are not configured.'
      );
      return;
    }

    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail || !password) {
      setError('Please enter both your admin email address and password.');
      return;
    }

    setSubmitting(true);

    try {
      const { data: authData, error: signInError } = await supabase.auth.signInWithPassword({
        email: cleanEmail,
        password,
      });

      if (signInError) {
        throw new Error(signInError.message);
      }

      if (!authData.user) {
        throw new Error('Authentication succeeded, but user details were not returned.');
      }

      const { data: profileRow, error: profileError } = await supabase
        .from('users')
        .select(
          'id, full_name, email, phone, role, is_active, onboarding_status, registered_device_id, registered_device_label'
        )
        .eq('id', authData.user.id)
        .single();

      if (profileError || !profileRow) {
        await supabase.auth.signOut();
        throw new Error(
          'Your account exists in Auth, but no matching profile was found in public.users.'
        );
      }

      if (profileRow.onboarding_status === 'pending') {
        await supabase.auth.signOut();
        throw new Error('Your onboarding application is pending Admin verification & approval.');
      }

      if (profileRow.onboarding_status === 'rejected') {
        await supabase.auth.signOut();
        throw new Error('Your onboarding application was declined. Please contact HR.');
      }

      if (!profileRow.is_active) {
        await supabase.auth.signOut();
        throw new Error('Account Inactive — Contact Admin.');
      }

      // Read role from session user_metadata?.role & public.users (admin always bypasses device lock)
      const metaRole = String(authData.user.user_metadata?.role || '').trim().toLowerCase();
      const dbRole = String(profileRow.role || '').trim().toLowerCase();
      const normalizedRole: UserRole =
        metaRole === 'admin' || dbRole === 'admin'
          ? 'admin'
          : metaRole === 'manager' || dbRole === 'manager'
            ? 'manager'
            : 'staff';

      if (normalizedRole === 'staff') {
        const deviceId = getOrCreateDeviceId();
        const deviceLabel = getReadableDeviceLabel();
        const savedDeviceId = normalizeStoredDeviceId(profileRow.registered_device_id);

        if (!savedDeviceId) {
          await bindFirstTimeDevice({
            email: profileRow.email,
            phone: profileRow.phone,
            deviceId,
            deviceLabel,
          });
        } else if (savedDeviceId !== deviceId) {
          let pendingReqId: string | null = null;
          try {
            const reqRes = await submitDeviceChangeRequest({
              email: profileRow.email || cleanEmail,
              phone: profileRow.phone || null,
              deviceId,
              deviceLabel,
            });
            pendingReqId = reqRes.requestId || null;
          } catch {
            // Non-blocking
          }

          await supabase.auth.signOut();
          setDeviceLock({
            userId: profileRow.id,
            fullName: profileRow.full_name || 'Employee',
            email: profileRow.email || cleanEmail,
            phone: profileRow.phone || null,
            currentDeviceLabel:
              profileRow.registered_device_label?.trim() || 'Registered Device',
            pendingRequestId: pendingReqId,
            message:
              'Your device has changed. Admin approval is required to log in on this new device.',
          });
          setSubmitting(false);
          return;
        } else {
          await syncRegisteredDeviceLabel(
            profileRow.id,
            profileRow.registered_device_label
          );
        }
      }

      if (normalizedRole === 'admin') {
        if (onSuccess) {
          onSuccess();
        } else {
          router.replace('/admin');
        }
        return;
      }

      if (normalizedRole === 'manager') {
        router.replace('/manager');
        return;
      }

      // Staff accounts should use standard SMS OTP login
      await supabase.auth.signOut();
      throw new Error(
        'This portal is for Administrators. Please sign in using SMS OTP on the main login page.'
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to sign in. Please try again.');
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col items-center justify-center p-4 sm:p-6">
      <div className="w-full max-w-md bg-white border border-slate-200 rounded-2xl shadow-sm p-6 sm:p-8 space-y-6">
        {/* Admin Brand Header */}
        <div className="text-center space-y-2.5">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src="/assets/aistudio/1000392896-removebg-preview_e41dcb37.png"
            alt="Tulsi Greens"
            className="h-12 w-auto mx-auto object-contain"
          />
          <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-50 border border-emerald-200 text-[11px] font-semibold text-[#0F5132]">
            <ShieldCheck className="w-3.5 h-3.5" />
            <span>Administrator Portal</span>
          </div>
          <h1 className="text-lg font-bold text-slate-900 tracking-tight">
            Tulsi Greens Admin
          </h1>
          <p className="text-xs text-slate-500">
            Sign in with your administrator email and password
          </p>
        </div>

        {/* Missing Env Configuration Notice */}
        {!isSupabaseConfigured && (
          <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900 space-y-2">
            <p className="font-semibold">Supabase Connection Required</p>
            <p className="text-amber-800 leading-relaxed">
              Set <code className="font-mono">VITE_SUPABASE_URL</code> and{' '}
              <code className="font-mono">VITE_SUPABASE_ANON_KEY</code> in your environment
              secrets, then run the SQL migration.
            </p>
            <button
              type="button"
              onClick={() => setSetupOpen(true)}
              className="inline-flex items-center gap-1.5 font-semibold text-[#0F5132] hover:underline"
            >
              <Database className="w-3.5 h-3.5" />
              <span>View SQL, OTP &amp; Storage Setup</span>
            </button>
          </div>
        )}

        {/* Error, Info & Device Lock Alerts */}
        {error && (
          <div
            role="alert"
            className="flex items-start gap-2.5 p-3.5 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700"
          >
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        {infoMessage && (
          <div className="flex items-start gap-2.5 p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-800">
            <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-600" />
            <span>{infoMessage}</span>
          </div>
        )}

        {deviceLock && (
          <DeviceLockCard
            deviceLock={deviceLock}
            sending={sendingDeviceReq}
            onSendRequest={() => void handleSendDeviceChangeRequest()}
          />
        )}

        {/* Email & Password Form */}
        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label
              htmlFor="admin-login-email"
              className="block text-xs font-semibold text-slate-700 mb-1.5"
            >
              Admin Email
            </label>
            <div className="relative">
              <Mail className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                id="admin-login-email"
                type="email"
                autoComplete="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="admin@company.com"
                className="w-full pl-10 pr-3.5 py-2.5 text-sm border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-[#15803D] transition-colors"
              />
            </div>
          </div>

          <div>
            <label
              htmlFor="admin-login-password"
              className="block text-xs font-semibold text-slate-700 mb-1.5"
            >
              Password
            </label>
            <div className="relative">
              <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                id="admin-login-password"
                type={showPassword ? 'text' : 'password'}
                autoComplete="current-password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Enter your password"
                className="w-full pl-10 pr-10 py-2.5 text-sm border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-[#15803D] transition-colors"
              />
              <button
                type="button"
                onClick={() => setShowPassword((prev) => !prev)}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 p-1"
                aria-label={showPassword ? 'Hide password' : 'Show password'}
              >
                {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl bg-[#0F5132] hover:bg-[#15803D] disabled:bg-slate-400 text-white text-sm font-semibold transition-colors shadow-xs"
          >
            {submitting ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Signing In...</span>
              </>
            ) : (
              <span>Sign In to Admin Console</span>
            )}
          </button>
        </form>

        <div className="pt-3 border-t border-slate-100 text-center">
          <Link
            href="/login"
            className="text-xs font-semibold text-[#0F5132] hover:underline"
          >
            Employee? Sign in with SMS OTP &rarr;
          </Link>
        </div>
      </div>

      <SetupGuideModal open={setupOpen} onClose={() => setSetupOpen(false)} />
    </div>
  );
}
