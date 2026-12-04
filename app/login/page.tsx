'use client';

import React, { useEffect, useState, useRef } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  Loader2,
  AlertCircle,
  Database,
  MessageCircle,
  ArrowLeft,
  CheckCircle2,
  Leaf,
} from 'lucide-react';
import { supabase, isSupabaseConfigured } from '@/lib/supabase';
import {
  checkUserDeviceAccess,
  getOrCreateDeviceId,
  getReadableDeviceLabel,
  submitDeviceChangeRequest,
  syncRegisteredDeviceLabel,
} from '@/lib/device';
import { getRoleDashboardPath } from '@/components/AuthGuard';
import DeviceLockCard, { type DeviceLockState } from '@/components/DeviceLockCard';
import SetupGuideModal from '@/components/SetupGuideModal';
import TulsiGreenLoader from '@/components/TulsiGreenLoader';
import type { UserRole } from '@/types/database';

const COUNTRY_CODES = [
  { code: '+91', label: 'IN (+91)' },
  { code: '+1', label: 'US (+1)' },
  { code: '+44', label: 'UK (+44)' },
  { code: '+971', label: 'AE (+971)' },
  { code: '+65', label: 'SG (+65)' },
];

export default function LoginPage() {
  const router = useRouter();

  // WhatsApp OTP state (default login method for all staff/users)
  const [countryCode, setCountryCode] = useState('+91');
  const [phoneInput, setPhoneInput] = useState('');
  const [otpStep, setOtpStep] = useState<'phone' | 'verify'>('phone');
  const [otpDigits, setOtpDigits] = useState<string[]>(['', '', '', '', '', '']);
  const [resendSeconds, setResendSeconds] = useState(0);
  const [customWhatsappWebhook, setCustomWhatsappWebhook] = useState(false);
  const otpInputRefs = useRef<Array<HTMLInputElement | null>>([]);

  // Shared UI state
  const [submitting, setSubmitting] = useState(false);
  const [checkingSession, setCheckingSession] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [infoMessage, setInfoMessage] = useState<string | null>(null);
  const [setupOpen, setSetupOpen] = useState(false);
  const [deviceLock, setDeviceLock] = useState<DeviceLockState | null>(null);
  const [sendingDeviceReq, setSendingDeviceReq] = useState(false);

  useEffect(() => {
    let active = true;

    async function initializeLogin() {
      await Promise.resolve();
      if (!active) return;

      const params = new URLSearchParams(window.location.search);
      const reason = params.get('reason');
      if (reason === 'pending') {
        setError('Your onboarding application is pending Admin verification & approval.');
      } else if (reason === 'rejected') {
        setError('Your onboarding application was declined. Please contact HR.');
      } else if (reason === 'inactive') {
        setError('Account Inactive — Contact Admin.');
      } else if (reason === 'device_mismatch') {
        setError(
          'Your account is locked to another device. Enter your phone number below to send a device change request to Admin.'
        );
      }

      // Check whether server has VITE_WHATSAPP_OTP_WEBHOOK_URL configured
      try {
        const res = await fetch('/api/auth/whatsapp-otp');
        if (res.ok && active) {
          const data = (await res.json()) as { webhookConfigured?: boolean };
          setCustomWhatsappWebhook(Boolean(data.webhookConfigured));
        }
      } catch {
        // Fallback to native Supabase WhatsApp auth
      }

      if (!isSupabaseConfigured) {
        if (active) setCheckingSession(false);
        return;
      }

      try {
        const {
          data: { session },
        } = await supabase.auth.getSession();

        if (!active) return;

        if (session?.user) {
          const { data: userRow } = await supabase
            .from('users')
            .select(
              'id, full_name, email, phone, role, is_active, onboarding_status, registered_device_id, registered_device_label'
            )
            .eq('id', session.user.id)
            .single();

          if (!active) return;

          if (userRow) {
            if (userRow.onboarding_status === 'pending') {
              await supabase.auth.signOut();
              if (active) {
                setError('Your onboarding application is pending Admin verification & approval.');
              }
            } else if (userRow.onboarding_status === 'rejected') {
              await supabase.auth.signOut();
              if (active) {
                setError('Your onboarding application was declined. Please contact HR.');
              }
            } else if (!userRow.is_active) {
              await supabase.auth.signOut();
              if (active) setError('Account Inactive — Contact Admin.');
            } else {
              const normalizedRole = String(userRow.role || '').trim().toLowerCase();
              const isStaff = normalizedRole === 'staff';

              if (isStaff) {
                const currentDeviceId = getOrCreateDeviceId();
                const boundId = (userRow.registered_device_id || '').trim();
                if (boundId && currentDeviceId && boundId !== currentDeviceId) {
                  await supabase.auth.signOut();
                  if (active) {
                    setDeviceLock({
                      userId: userRow.id,
                      fullName: userRow.full_name || 'Employee',
                      phone: userRow.phone || null,
                      email: userRow.email || null,
                      currentDeviceLabel:
                        userRow.registered_device_label?.trim() || 'Registered Device',
                      pendingRequestId: null,
                      message:
                        'This account is locked to another device. Send a device change request to Admin.',
                    });
                  }
                  return;
                }

                await syncRegisteredDeviceLabel(userRow.id, userRow.registered_device_label);
              }

              router.replace(getRoleDashboardPath(normalizedRole as UserRole));
              return;
            }
          }
        }
      } catch {
        // Stay on login page
      } finally {
        if (active) setCheckingSession(false);
      }
    }

    initializeLogin();

    return () => {
      active = false;
    };
  }, [router]);

  // 30-second countdown timer for Resend OTP
  useEffect(() => {
    if (resendSeconds <= 0) return;
    const timer = setTimeout(() => {
      setResendSeconds((prev) => Math.max(0, prev - 1));
    }, 1000);
    return () => clearTimeout(timer);
  }, [resendSeconds]);

  const handleSendDeviceChangeRequest = async () => {
    if (!deviceLock || deviceLock.pendingRequestId || sendingDeviceReq) return;
    setSendingDeviceReq(true);
    setError(null);
    setInfoMessage(null);
    try {
      const res = await submitDeviceChangeRequest({
        phone: deviceLock.phone || getNormalizedE164Phone() || null,
        email: deviceLock.email || null,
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

  const completeRoleRedirect = async (userId: string) => {
    const { data: profileRow, error: profileError } = await supabase
      .from('users')
      .select('id, full_name, email, phone, role, is_active, onboarding_status, registered_device_label')
      .eq('id', userId)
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

    const normalizedRole = String(profileRow.role || '').trim().toLowerCase();
    const isStaff = normalizedRole === 'staff';

    // Enforce single-device lock ONLY for staff accounts (never for admin)
    if (isStaff) {
      const deviceId = getOrCreateDeviceId();
      const access = await checkUserDeviceAccess({
        email: profileRow.email,
        phone: profileRow.phone,
        deviceId,
      });

      if (!access.ok) {
        await supabase.auth.signOut();
        if (access.reason === 'device_mismatch' && access.user_id) {
          setDeviceLock({
            userId: access.user_id,
            fullName: access.full_name || profileRow.full_name || 'Employee',
            phone: profileRow.phone || getNormalizedE164Phone() || null,
            email: profileRow.email || null,
            currentDeviceLabel: access.current_device_label || 'Registered Device',
            pendingRequestId: access.pending_request_id || null,
            message:
              access.message ||
              'This account is locked to another device. Send a device change request to Admin.',
          });
          setSubmitting(false);
          return;
        }
        throw new Error(access.message || 'Device verification failed.');
      }

      await syncRegisteredDeviceLabel(
        profileRow.id,
        profileRow.registered_device_label
      );
    }

    router.replace(getRoleDashboardPath(normalizedRole as UserRole));
  };

  const getNormalizedE164Phone = (): string => {
    const digitsOnly = phoneInput.replace(/\D/g, '');
    if (phoneInput.trim().startsWith('+')) {
      return `+${digitsOnly}`;
    }
    return `${countryCode}${digitsOnly}`;
  };

  const handleSendWhatsAppOtp = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    setError(null);
    setInfoMessage(null);
    setDeviceLock(null);

    if (!isSupabaseConfigured) {
      setError(
        'Supabase environment variables (VITE_SUPABASE_URL & VITE_SUPABASE_ANON_KEY) are not configured.'
      );
      return;
    }

    const fullPhone = getNormalizedE164Phone();
    if (!/^\+[1-9]\d{7,14}$/.test(fullPhone)) {
      setError('Enter a valid mobile number with country code (e.g., 9876543210).');
      return;
    }

    setSubmitting(true);

    try {
      // Optional pre-check: block unregistered or inactive accounts before dispatching OTP
      const { data: eligibility, error: rpcError } = await supabase.rpc(
        'check_phone_login_eligible',
        { p_phone: fullPhone }
      );

      if (!rpcError && eligibility) {
        const status = eligibility as { registered?: boolean; is_active?: boolean };
        if (!status.registered) {
          throw new Error('This phone number is not registered. Contact your administrator.');
        }
        if (!status.is_active) {
          throw new Error('Account Inactive — Contact Admin.');
        }
      }

      // Primary flow: invoke Supabase Edge Function `send-whatsapp-otp`
      const { data: fnData, error: fnError } = await supabase.functions.invoke(
        'send-whatsapp-otp',
        {
          body: { phone: fullPhone },
        }
      );

      let sentMessage = `6-digit WhatsApp OTP sent to ${fullPhone}.`;

      if (fnError) {
        let edgeErrorMsg = fnError.message || 'Unable to send WhatsApp OTP.';
        const ctx = (fnError as { context?: unknown }).context;
        if (ctx && typeof (ctx as Response).json === 'function') {
          try {
            const errBody = (await (ctx as Response).clone().json()) as {
              error?: string;
              message?: string;
            };
            if (errBody?.error || errBody?.message) {
              edgeErrorMsg = errBody.error || errBody.message || edgeErrorMsg;
            }
          } catch {
            // Non-JSON error response from Edge Function
          }
        }

        if (customWhatsappWebhook) {
          const res = await fetch('/api/auth/whatsapp-otp', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ action: 'send', phone: fullPhone, channel: 'whatsapp' }),
          });
          const payload = (await res.json()) as {
            ok?: boolean;
            error?: string;
            message?: string;
          };
          if (!res.ok || !payload.ok) {
            throw new Error(payload.error || edgeErrorMsg);
          }
          if (payload.message) sentMessage = payload.message;
        } else {
          throw new Error(edgeErrorMsg);
        }
      } else if (fnData && typeof fnData === 'object') {
        const parsed = fnData as {
          ok?: boolean;
          reason?: string;
          error?: string;
          message?: string;
          user_id?: string;
          full_name?: string;
          current_device_label?: string;
          pending_request_id?: string | null;
        };

        if (parsed.reason === 'device_mismatch') {
          setDeviceLock({
            userId: parsed.user_id || '',
            fullName: parsed.full_name || 'Employee',
            phone: fullPhone,
            email: null,
            currentDeviceLabel: parsed.current_device_label || 'Registered Device',
            pendingRequestId: parsed.pending_request_id || null,
            message:
              parsed.message ||
              parsed.error ||
              'This account is locked to another device. Send a device change request to Admin.',
          });
          return;
        }

        if (parsed.ok === false || (parsed.error && parsed.ok !== true)) {
          throw new Error(parsed.error || parsed.message || 'Unable to send WhatsApp OTP.');
        }

        if (parsed.message) {
          sentMessage = parsed.message;
        }
      }

      setOtpStep('verify');
      setOtpDigits(['', '', '', '', '', '']);
      setResendSeconds(30);
      setInfoMessage(sentMessage);
      setTimeout(() => otpInputRefs.current[0]?.focus(), 50);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to send WhatsApp OTP.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleOtpDigitChange = (index: number, value: string) => {
    const cleaned = value.replace(/\D/g, '');
    if (!cleaned) {
      setOtpDigits((prev) => {
        const next = [...prev];
        next[index] = '';
        return next;
      });
      return;
    }

    if (cleaned.length > 1) {
      const chars = cleaned.slice(0, 6).split('');
      setOtpDigits((prev) => {
        const next = [...prev];
        chars.forEach((ch, idx) => {
          if (index + idx < 6) next[index + idx] = ch;
        });
        return next;
      });
      const focusIdx = Math.min(5, index + chars.length);
      otpInputRefs.current[focusIdx]?.focus();
      return;
    }

    setOtpDigits((prev) => {
      const next = [...prev];
      next[index] = cleaned;
      return next;
    });

    if (index < 5) {
      otpInputRefs.current[index + 1]?.focus();
    }
  };

  const handleOtpKeyDown = (index: number, e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Backspace' && !otpDigits[index] && index > 0) {
      otpInputRefs.current[index - 1]?.focus();
    }
  };

  const handleVerifyWhatsAppOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setInfoMessage(null);
    setDeviceLock(null);

    const token = otpDigits.join('');
    if (!/^\d{6}$/.test(token)) {
      setError('Enter the complete 6-digit OTP code.');
      return;
    }

    const fullPhone = getNormalizedE164Phone();
    const deviceId = getOrCreateDeviceId();
    const deviceLabel = getReadableDeviceLabel();
    setSubmitting(true);

    try {
      type VerifyResponse = {
        ok?: boolean;
        reason?: string;
        error?: string;
        message?: string;
        user_id?: string;
        role?: string;
        email?: string | null;
        full_name?: string | null;
        current_device_label?: string | null;
        pending_request_id?: string | null;
        token_hash?: string | null;
        hashed_token?: string | null;
        access_token?: string | null;
        refresh_token?: string | null;
      };

      let verifyResult: VerifyResponse | null = null;
      let shouldFallbackToRpc = false;

      // Primary flow: invoke Supabase Edge Function `verify_whatsapp_otp` (returns `token_hash` & `email`)
      const { data: fnData, error: fnError } = await supabase.functions.invoke(
        'verify_whatsapp_otp',
        {
          body: {
            phone: fullPhone,
            otp_code: token,
            p_phone: fullPhone,
            p_otp_code: token,
            device_id: deviceId,
            device_label: deviceLabel,
            p_device_id: deviceId,
            p_device_label: deviceLabel,
          },
        }
      );

      if (fnError) {
        let edgeBody: VerifyResponse | null = null;
        let statusCode: number | undefined;
        const ctx = (fnError as { context?: unknown }).context;
        if (ctx && typeof (ctx as Response).json === 'function') {
          statusCode = (ctx as Response).status;
          try {
            edgeBody = (await (ctx as Response).clone().json()) as VerifyResponse;
          } catch {
            // Non-JSON error response
          }
        }

        if (edgeBody && (edgeBody.reason === 'device_mismatch' || edgeBody.error || edgeBody.message)) {
          verifyResult = edgeBody;
        } else if (
          statusCode === 404 ||
          !statusCode ||
          fnError.name === 'FunctionsFetchError' ||
          fnError.name === 'FunctionsRelayError'
        ) {
          // Edge Function not deployed/reachable -> fall back to Postgres RPC `verify_whatsapp_otp`
          shouldFallbackToRpc = true;
        } else {
          throw new Error(fnError.message || 'WhatsApp OTP verification failed.');
        }
      } else if (fnData && typeof fnData === 'object') {
        verifyResult = fnData as VerifyResponse;
      }

      if (shouldFallbackToRpc) {
        const { data: rpcData, error: rpcError } = await supabase.rpc(
          'verify_whatsapp_otp',
          {
            p_phone: fullPhone,
            p_otp_code: token,
            p_device_id: deviceId,
            p_device_label: deviceLabel,
          }
        );

        if (rpcError) {
          const isMissingRpc =
            rpcError.code === 'PGRST202' ||
            rpcError.code === '42883' ||
            rpcError.message?.toLowerCase().includes('could not find the function');

          if (isMissingRpc && customWhatsappWebhook) {
            const res = await fetch('/api/auth/whatsapp-otp', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                action: 'verify',
                phone: fullPhone,
                otp: token,
                channel: 'whatsapp',
              }),
            });
            const payload = (await res.json()) as {
              ok?: boolean;
              token_hash?: string;
              error?: string;
            };
            if (!res.ok || !payload.ok || !payload.token_hash) {
              throw new Error(payload.error || 'Invalid or expired WhatsApp OTP.');
            }
            const { data: sessionData, error: verifyLinkErr } = await supabase.auth.verifyOtp({
              token_hash: payload.token_hash,
              type: 'magiclink',
            });
            if (verifyLinkErr || !sessionData.user) {
              throw new Error(verifyLinkErr?.message || 'Unable to establish Supabase session.');
            }
            await completeRoleRedirect(sessionData.user.id);
            return;
          }

          throw new Error(rpcError.message || 'WhatsApp OTP verification failed.');
        }

        verifyResult = (rpcData as VerifyResponse | null) ?? null;
      }

      if (!verifyResult || verifyResult.ok !== true) {
        const resultRole = String(verifyResult?.role || '').trim().toLowerCase();
        if (
          resultRole !== 'admin' &&
          (verifyResult?.reason === 'device_mismatch' ||
            Boolean(verifyResult?.pending_request_id))
        ) {
          setDeviceLock({
            userId: verifyResult?.user_id || '',
            fullName: verifyResult?.full_name || 'Employee',
            phone: fullPhone,
            email: verifyResult?.email || null,
            currentDeviceLabel:
              verifyResult?.current_device_label || 'Registered Device',
            pendingRequestId: verifyResult?.pending_request_id || null,
            message:
              verifyResult?.message ||
              verifyResult?.error ||
              'This account is locked to another device. Send a device change request to Admin.',
          });
          setSubmitting(false);
          return;
        }

        throw new Error(
          verifyResult?.error ||
            verifyResult?.message ||
            'Invalid or expired 6-digit WhatsApp OTP.'
        );
      }

      // Establish Supabase Auth session immediately when verify_whatsapp_otp returns token_hash
      let verifiedUserId: string | undefined;

      const tokenHash = verifyResult.token_hash || verifyResult.hashed_token;
      if (tokenHash) {
        const { data: sessionData, error: verifyLinkErr } =
          await supabase.auth.verifyOtp({
            token_hash: tokenHash,
            type: 'magiclink',
          });
        if (verifyLinkErr || !sessionData.user) {
          throw new Error(
            verifyLinkErr?.message || 'Unable to establish Supabase session.'
          );
        }
        verifiedUserId = sessionData.user.id;
      } else if (verifyResult.access_token && verifyResult.refresh_token) {
        const { data: sessionData, error: setSessionErr } =
          await supabase.auth.setSession({
            access_token: verifyResult.access_token,
            refresh_token: verifyResult.refresh_token,
          });
        if (setSessionErr || !sessionData.user) {
          throw new Error(
            setSessionErr?.message || 'Unable to establish Supabase session.'
          );
        }
        verifiedUserId = sessionData.user.id;
      } else {
        const {
          data: { session: existingSession },
        } = await supabase.auth.getSession();

        if (existingSession?.user) {
          verifiedUserId = existingSession.user.id;
        } else {
          // Server fallback only if Edge Function wasn't deployed and SQL RPC returned no token_hash
          const mintRes = await fetch('/api/auth/whatsapp-otp', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              action: 'mint_verified_session',
              phone: fullPhone,
              otp: token,
              device_id: deviceId,
            }),
          });
          const mintPayload = (await mintRes.json()) as {
            ok?: boolean;
            token_hash?: string;
            error?: string;
          };

          if (mintRes.ok && mintPayload.ok && mintPayload.token_hash) {
            const { data: sessionData, error: verifyLinkErr } =
              await supabase.auth.verifyOtp({
                token_hash: mintPayload.token_hash,
                type: 'magiclink',
              });
            if (verifyLinkErr || !sessionData.user) {
              throw new Error(
                verifyLinkErr?.message || 'Unable to establish Supabase session.'
              );
            }
            verifiedUserId = sessionData.user.id;
          } else {
            throw new Error(
              mintPayload?.error ||
                'OTP verified, but verify_whatsapp_otp did not return a session token_hash.'
            );
          }
        }
      }

      if (!verifiedUserId) {
        throw new Error('Unable to identify verified user session.');
      }

      await completeRoleRedirect(verifiedUserId);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'WhatsApp OTP verification failed.');
      setSubmitting(false);
    }
  };

  if (checkingSession) {
    return <TulsiGreenLoader message="Loading Tulsi Green..." />;
  }

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col items-center justify-center p-4 sm:p-6">
      <div className="w-full max-w-md bg-white border border-slate-200 rounded-2xl shadow-sm p-6 sm:p-8 space-y-6">
        {/* Brand Header */}
        <div className="text-center space-y-2">
          <div className="w-12 h-12 rounded-xl bg-[#0F5132] text-emerald-100 flex items-center justify-center mx-auto shadow-xs">
            <Leaf className="w-6 h-6" />
          </div>
          <h1 className="text-xl font-bold text-slate-900 tracking-tight">
            Tulsi Green
          </h1>
          <p className="text-xs text-slate-500">
            Sign in quickly with your registered WhatsApp number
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

        {otpStep === 'phone' ? (
          /* WHATSAPP OTP — STEP 1: PHONE INPUT */
          <form onSubmit={handleSendWhatsAppOtp} className="space-y-4">
            <div>
              <label
                htmlFor="otp-phone"
                className="block text-xs font-semibold text-slate-700 mb-1.5"
              >
                Registered WhatsApp Mobile Number
              </label>
              <div className="flex items-stretch gap-2">
                <select
                  aria-label="Country code"
                  value={countryCode}
                  onChange={(e) => setCountryCode(e.target.value)}
                  className="px-2.5 py-2.5 text-xs font-mono font-medium border border-slate-200 rounded-xl bg-white focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-[#15803D]"
                >
                  {COUNTRY_CODES.map((c) => (
                    <option key={c.code} value={c.code}>
                      {c.label}
                    </option>
                  ))}
                </select>
                <input
                  id="otp-phone"
                  type="tel"
                  inputMode="numeric"
                  required
                  value={phoneInput}
                  onChange={(e) => setPhoneInput(e.target.value)}
                  placeholder="9876543210"
                  className="flex-1 px-3.5 py-2.5 text-sm font-mono tabular-nums border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-[#15803D]"
                />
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
                  <span>Sending WhatsApp OTP...</span>
                </>
              ) : (
                <>
                  <MessageCircle className="w-4 h-4" />
                  <span>Send WhatsApp OTP</span>
                </>
              )}
            </button>
          </form>
        ) : (
          /* WHATSAPP OTP — STEP 2: ENTER 6-DIGIT CODE */
          <form onSubmit={handleVerifyWhatsAppOtp} className="space-y-5">
            <div className="flex items-center justify-between text-xs">
              <button
                type="button"
                onClick={() => {
                  setOtpStep('phone');
                  setError(null);
                  setInfoMessage(null);
                  setDeviceLock(null);
                }}
                className="inline-flex items-center gap-1 text-slate-600 hover:text-slate-900 font-medium"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Change number</span>
              </button>
              <span className="font-mono tabular-nums text-slate-500">
                {getNormalizedE164Phone()}
              </span>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-2 text-center">
                Enter 6-Digit WhatsApp Code
              </label>
              <div className="grid grid-cols-6 gap-2">
                {otpDigits.map((digit, index) => (
                  <input
                    key={index}
                    ref={(el) => {
                      otpInputRefs.current[index] = el;
                    }}
                    type="text"
                    inputMode="numeric"
                    maxLength={6}
                    aria-label={`OTP digit ${index + 1}`}
                    value={digit}
                    onChange={(e) => handleOtpDigitChange(index, e.target.value)}
                    onKeyDown={(e) => handleOtpKeyDown(index, e)}
                    className="h-12 text-center text-lg font-bold font-mono tabular-nums border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-emerald-600/25 focus:border-[#15803D]"
                  />
                ))}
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
                  <span>Verifying OTP...</span>
                </>
              ) : (
                <span>Verify &amp; Sign In</span>
              )}
            </button>

            <div className="text-center text-xs">
              {resendSeconds > 0 ? (
                <span className="text-slate-500 font-mono tabular-nums">
                  Resend WhatsApp OTP in {resendSeconds}s
                </span>
              ) : (
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => handleSendWhatsAppOtp()}
                  className="font-semibold text-[#0F5132] hover:underline"
                >
                  Resend WhatsApp OTP
                </button>
              )}
            </div>
          </form>
        )}

        <div className="pt-3 border-t border-slate-100 text-center space-y-2">
          <Link
            href="/signup"
            className="inline-flex items-center justify-center w-full min-h-[40px] px-4 py-2 rounded-xl border border-emerald-200 bg-emerald-50/70 hover:bg-emerald-100/70 text-xs font-semibold text-[#0F5132] transition-colors"
          >
            New Employee? Register &amp; Upload KYC
          </Link>
          <p className="text-[11px] text-slate-400">
            Self-registered accounts require Admin KYC approval before activation.
          </p>
        </div>
      </div>

      <SetupGuideModal open={setupOpen} onClose={() => setSetupOpen(false)} />
    </div>
  );
}
