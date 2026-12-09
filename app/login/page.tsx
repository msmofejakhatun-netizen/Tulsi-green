'use client';

import React, { useEffect, useState, useRef, useCallback } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  RecaptchaVerifier,
  signInWithPhoneNumber,
  signOut as firebaseSignOut,
  type ConfirmationResult,
} from 'firebase/auth';
import {
  Loader2,
  AlertCircle,
  Database,
  Smartphone,
  ArrowLeft,
  CheckCircle2,
} from 'lucide-react';
import { supabase, isSupabaseConfigured } from '@/lib/supabase';
import { getFirebaseAuth, isFirebaseConfigured } from '@/lib/firebase';
import {
  bindFirstTimeDevice,
  getOrCreateDeviceId,
  getReadableDeviceLabel,
  normalizeStoredDeviceId,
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

function formatFirebaseAuthError(err: unknown, fallback: string): string {
  const code =
    err && typeof err === 'object' && 'code' in err
      ? String((err as { code?: unknown }).code || '')
      : '';

  switch (code) {
    case 'auth/invalid-phone-number':
      return 'Enter a valid mobile number with country code (e.g., +919876543210).';
    case 'auth/too-many-requests':
      return 'Too many OTP requests from this device. Please wait a few minutes and try again.';
    case 'auth/invalid-verification-code':
      return 'Invalid 6-digit SMS OTP code. Please check the code and try again.';
    case 'auth/code-expired':
      return 'SMS OTP has expired. Please request a new code.';
    case 'auth/captcha-check-failed':
      return 'reCAPTCHA verification failed. Please refresh and try again.';
    case 'auth/unauthorized-domain':
      return 'This domain is not authorized in Firebase Authentication settings. Add it under Firebase Console → Authorized domains.';
    case 'auth/quota-exceeded':
      return 'SMS OTP quota exceeded. Please try again later or contact your administrator.';
    case 'auth/billing-not-enabled':
      return 'Firebase Phone Auth billing is not enabled for this project.';
    default:
      return err instanceof Error && err.message ? err.message : fallback;
  }
}

function resolveEffectiveRole(
  metadataRole: unknown,
  profileRole?: string | null
): UserRole {
  const meta = String(metadataRole || '').trim().toLowerCase();
  const profile = String(profileRole || '').trim().toLowerCase();

  if (meta === 'admin' || profile === 'admin') return 'admin';
  if (meta === 'manager' || profile === 'manager') return 'manager';
  return 'staff';
}

export default function LoginPage() {
  const router = useRouter();

  // Firebase Phone Auth (SMS OTP) state
  const [countryCode, setCountryCode] = useState('+91');
  const [phoneInput, setPhoneInput] = useState('');
  const [otpStep, setOtpStep] = useState<'phone' | 'verify'>('phone');
  const [otpDigits, setOtpDigits] = useState<string[]>(['', '', '', '', '', '']);
  const [resendSeconds, setResendSeconds] = useState(0);
  const otpInputRefs = useRef<Array<HTMLInputElement | null>>([]);
  const recaptchaContainerRef = useRef<HTMLDivElement | null>(null);
  const recaptchaVerifierRef = useRef<RecaptchaVerifier | null>(null);
  const confirmationResultRef = useRef<ConfirmationResult | null>(null);

  // Shared UI state
  const [submitting, setSubmitting] = useState(false);
  const [checkingSession, setCheckingSession] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [infoMessage, setInfoMessage] = useState<string | null>(null);
  const [setupOpen, setSetupOpen] = useState(false);
  const [deviceLock, setDeviceLock] = useState<DeviceLockState | null>(null);
  const [sendingDeviceReq, setSendingDeviceReq] = useState(false);

  const resetRecaptcha = useCallback(() => {
    if (recaptchaVerifierRef.current) {
      try {
        recaptchaVerifierRef.current.clear();
      } catch {
        // Ignore clear errors if widget was already torn down
      }
      recaptchaVerifierRef.current = null;
    }
    if (recaptchaContainerRef.current) {
      recaptchaContainerRef.current.replaceChildren();
    }
  }, []);

  useEffect(() => {
    return () => {
      resetRecaptcha();
    };
  }, [resetRecaptcha]);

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
          'Your device has changed. Admin approval is required to log in on this new device. Sign in with your mobile number below to check status or submit a request to Admin.'
        );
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
          const metadataRole = String(session.user.user_metadata?.role || '')
            .trim()
            .toLowerCase();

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
              const effectiveRole = resolveEffectiveRole(metadataRole, userRow.role);
              const isStaff = effectiveRole === 'staff';

              // Admin bypasses single-device locking completely; staff enforces it
              if (isStaff) {
                const currentDeviceId = getOrCreateDeviceId();
                const boundId = normalizeStoredDeviceId(userRow.registered_device_id);

                if (!boundId && currentDeviceId) {
                  // First-time staff login: auto-bind current browser device immediately
                  await bindFirstTimeDevice({
                    email: userRow.email,
                    phone: userRow.phone,
                    deviceId: currentDeviceId,
                    deviceLabel: getReadableDeviceLabel(),
                  });
                } else if (boundId && currentDeviceId && boundId !== currentDeviceId) {
                  let pendingReqId: string | null = null;
                  try {
                    const reqRes = await submitDeviceChangeRequest({
                      phone: userRow.phone || null,
                      email: userRow.email || null,
                      deviceId: currentDeviceId,
                      deviceLabel: getReadableDeviceLabel(),
                    });
                    pendingReqId = reqRes.requestId || null;
                  } catch {
                    // Non-blocking: DeviceLockCard still lets user retry submit
                  }

                  await supabase.auth.signOut();
                  if (active) {
                    setDeviceLock({
                      userId: userRow.id,
                      fullName: userRow.full_name || 'Employee',
                      phone: userRow.phone || null,
                      email: userRow.email || null,
                      currentDeviceLabel:
                        userRow.registered_device_label?.trim() || 'Registered Device',
                      pendingRequestId: pendingReqId,
                      message:
                        'Your device has changed. Admin approval is required to log in on this new device.',
                    });
                  }
                  return;
                } else {
                  await syncRegisteredDeviceLabel(userRow.id, userRow.registered_device_label);
                }
              }

              router.replace(getRoleDashboardPath(effectiveRole));
              return;
            }
          } else if (metadataRole === 'admin') {
            router.replace('/admin');
            return;
          }
        }
      } catch {
        // Stay on login page
      } finally {
        if (active) setCheckingSession(false);
      }
    }

    void initializeLogin();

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

  const getNormalizedE164Phone = (): string => {
    const digitsOnly = phoneInput.replace(/\D/g, '');
    if (phoneInput.trim().startsWith('+')) {
      return `+${digitsOnly}`;
    }
    return `${countryCode}${digitsOnly}`;
  };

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

  const completeRoleRedirect = async (
    userId: string,
    metadataRole?: string | null
  ) => {
    const { data: profileRow, error: profileError } = await supabase
      .from('users')
      .select(
        'id, full_name, email, phone, role, is_active, onboarding_status, registered_device_id, registered_device_label'
      )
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

    const effectiveRole = resolveEffectiveRole(metadataRole, profileRow.role);
    const isStaff = effectiveRole === 'staff';

    // Enforce single-device lock ONLY for staff accounts (admin always bypasses)
    if (isStaff) {
      const deviceId = getOrCreateDeviceId();
      const deviceLabel = getReadableDeviceLabel();
      const savedDeviceId = normalizeStoredDeviceId(profileRow.registered_device_id);

      if (!savedDeviceId) {
        // First-time staff login: auto-bind current device & allow immediate dashboard access
        await bindFirstTimeDevice({
          email: profileRow.email,
          phone: profileRow.phone,
          deviceId,
          deviceLabel,
        });
      } else if (savedDeviceId !== deviceId) {
        // Different device login: auto-record pending request, sign out, and show approval block
        let pendingReqId: string | null = null;
        try {
          const reqRes = await submitDeviceChangeRequest({
            phone: profileRow.phone || getNormalizedE164Phone() || null,
            email: profileRow.email || null,
            deviceId,
            deviceLabel,
          });
          pendingReqId = reqRes.requestId || null;
        } catch {
          // Non-blocking: DeviceLockCard also provides manual resend
        }

        await supabase.auth.signOut();
        setDeviceLock({
          userId: profileRow.id,
          fullName: profileRow.full_name || 'Employee',
          phone: profileRow.phone || getNormalizedE164Phone() || null,
          email: profileRow.email || null,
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

    router.replace(getRoleDashboardPath(effectiveRole));
  };

  const handleSendSmsOtp = async (e?: React.FormEvent) => {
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

    if (!isFirebaseConfigured) {
      setError(
        'Firebase Phone Auth configuration is missing. Set NEXT_PUBLIC_FIREBASE_API_KEY, AUTH_DOMAIN, PROJECT_ID, and APP_ID.'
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
      // Pre-check: ensure mobile number belongs to a registered, active employee before sending SMS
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

      const firebaseAuth = getFirebaseAuth();
      resetRecaptcha();

      if (!recaptchaContainerRef.current) {
        throw new Error('Unable to initialize reCAPTCHA container. Please reload the page.');
      }

      const verifier = new RecaptchaVerifier(firebaseAuth, recaptchaContainerRef.current, {
        size: 'invisible',
        'expired-callback': () => {
          resetRecaptcha();
        },
      });
      recaptchaVerifierRef.current = verifier;

      const confirmation = await signInWithPhoneNumber(firebaseAuth, fullPhone, verifier);
      confirmationResultRef.current = confirmation;

      setOtpStep('verify');
      setOtpDigits(['', '', '', '', '', '']);
      setResendSeconds(30);
      setInfoMessage(`6-digit SMS OTP sent to ${fullPhone}.`);
      setTimeout(() => otpInputRefs.current[0]?.focus(), 50);
    } catch (err) {
      resetRecaptcha();
      setError(formatFirebaseAuthError(err, 'Unable to send SMS OTP.'));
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

  const handleVerifySmsOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setInfoMessage(null);
    setDeviceLock(null);

    const token = otpDigits.join('');
    if (!/^\d{6}$/.test(token)) {
      setError('Enter the complete 6-digit OTP code.');
      return;
    }

    const confirmationResult = confirmationResultRef.current;
    if (!confirmationResult) {
      setError('OTP session expired. Please request a new SMS OTP.');
      setOtpStep('phone');
      return;
    }

    const fullPhone = getNormalizedE164Phone();
    const deviceId = getOrCreateDeviceId();
    const deviceLabel = getReadableDeviceLabel();
    setSubmitting(true);

    try {
      // 1. Confirm SMS OTP via Firebase Phone Auth and obtain signed Firebase ID Token
      const credential = await confirmationResult.confirm(token);
      const firebaseIdToken = await credential.user.getIdToken();

      // Clean up transient Firebase client session after extracting token
      try {
        await firebaseSignOut(getFirebaseAuth());
      } catch {
        // Non-blocking cleanup
      }

      // 2. Exchange Firebase ID Token for a Supabase magiclink token_hash via Edge Function
      type VerifyFirebaseResponse = {
        ok?: boolean;
        reason?: string;
        error?: string;
        message?: string;
        token_hash?: string | null;
        hashed_token?: string | null;
        email?: string | null;
        role?: string | null;
        user_id?: string;
        full_name?: string | null;
        current_device_label?: string | null;
        pending_request_id?: string | null;
      };

      const { data: fnData, error: fnError } = await supabase.functions.invoke(
        'verify_firebase_otp',
        {
          body: {
            firebaseIdToken,
            device_id: deviceId,
            device_label: deviceLabel,
          },
        }
      );

      let verifyResult: VerifyFirebaseResponse | null = null;

      if (fnError) {
        let edgeBody: VerifyFirebaseResponse | null = null;
        const ctx = (fnError as { context?: unknown }).context;
        if (ctx && typeof (ctx as Response).json === 'function') {
          try {
            edgeBody = (await (ctx as Response).clone().json()) as VerifyFirebaseResponse;
          } catch {
            // Non-JSON error response
          }
        }

        if (
          edgeBody &&
          (edgeBody.reason === 'device_mismatch' || edgeBody.error || edgeBody.message)
        ) {
          verifyResult = edgeBody;
        } else {
          throw new Error(
            fnError.message || 'Unable to verify Firebase OTP with Supabase.'
          );
        }
      } else if (fnData && typeof fnData === 'object') {
        verifyResult = fnData as VerifyFirebaseResponse;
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
              'Your device has changed. Admin approval is required to log in on this new device.',
          });
          setSubmitting(false);
          return;
        }

        throw new Error(
          verifyResult?.error ||
            verifyResult?.message ||
            'Unable to verify your account after SMS OTP confirmation.'
        );
      }

      // 3. Establish Supabase Auth session immediately using the returned token_hash
      const tokenHash = verifyResult.token_hash || verifyResult.hashed_token;
      if (!tokenHash) {
        throw new Error(
          'Firebase OTP verified, but verify_firebase_otp did not return a session token_hash.'
        );
      }

      const { data: sessionData, error: verifyLinkErr } = await supabase.auth.verifyOtp({
        token_hash: tokenHash,
        type: 'magiclink',
      });

      if (verifyLinkErr || !sessionData.user) {
        throw new Error(
          verifyLinkErr?.message || 'Unable to establish Supabase Auth session.'
        );
      }

      const sessionRole =
        (sessionData.session?.user?.user_metadata?.role as string | undefined) ||
        (sessionData.user.user_metadata?.role as string | undefined) ||
        verifyResult.role ||
        null;

      await completeRoleRedirect(sessionData.user.id, sessionRole);
    } catch (err) {
      setError(formatFirebaseAuthError(err, 'SMS OTP verification failed.'));
      setSubmitting(false);
    }
  };

  if (checkingSession) {
    return <TulsiGreenLoader message="Loading Tulsi Greens..." />;
  }

  return (
    <div className="min-h-screen bg-[#06110C] flex flex-col items-center justify-center p-4 sm:p-6 relative overflow-hidden">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-28 -left-24 w-72 h-72 rounded-full bg-[#4D7C3E]/12 blur-3xl"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -bottom-28 -right-24 w-72 h-72 rounded-full bg-[#A31C1B]/12 blur-3xl"
      />

      <div className="relative w-full max-w-md bg-[#171717] border border-white/[0.08] rounded-2xl shadow-[0_16px_48px_rgba(0,0,0,0.55)] p-6 sm:p-8 space-y-6">
        {/* Brand Header */}
        <div className="text-center space-y-3">
          <div className="inline-flex items-center justify-center rounded-2xl bg-[#F5F5F0] px-4 py-2 shadow-md ring-1 ring-white/15">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/assets/aistudio/1000392896-removebg-preview_e41dcb37.png"
              alt="Tulsi Greens"
              className="h-12 w-auto object-contain"
            />
          </div>
          <h1 className="font-serif text-xl font-semibold text-[#F5F5F0] tracking-tight">
            Workforce Sign In
          </h1>
          <p className="text-xs text-[#9CA3AF]">
            Sign in quickly with a 6-digit SMS OTP on your registered mobile number
          </p>
        </div>

        {/* Missing Env Configuration Notice */}
        {!isSupabaseConfigured && (
          <div className="p-3.5 rounded-xl bg-amber-950/50 border border-amber-500/30 text-xs text-amber-200 space-y-2">
            <p className="font-semibold text-amber-100">Supabase Connection Required</p>
            <p className="text-amber-200/85 leading-relaxed">
              Set <code className="font-mono text-[#F5F5F0]">VITE_SUPABASE_URL</code> and{' '}
              <code className="font-mono text-[#F5F5F0]">VITE_SUPABASE_ANON_KEY</code> in your environment
              secrets, then run the SQL migration.
            </p>
            <button
              type="button"
              onClick={() => setSetupOpen(true)}
              className="inline-flex items-center gap-1.5 font-semibold text-[#86EFAC] hover:underline"
            >
              <Database className="w-3.5 h-3.5" />
              <span>View SQL, OTP &amp; Storage Setup</span>
            </button>
          </div>
        )}

        {isSupabaseConfigured && !isFirebaseConfigured && (
          <div className="p-3.5 rounded-xl bg-amber-950/50 border border-amber-500/30 text-xs text-amber-200 space-y-1">
            <p className="font-semibold text-amber-100">Firebase Phone Auth Setup Needed</p>
            <p className="text-amber-200/85 leading-relaxed">
              Configure <code className="font-mono text-[#F5F5F0]">NEXT_PUBLIC_FIREBASE_API_KEY</code>,{' '}
              <code className="font-mono text-[#F5F5F0]">NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN</code>,{' '}
              <code className="font-mono text-[#F5F5F0]">NEXT_PUBLIC_FIREBASE_PROJECT_ID</code>, and{' '}
              <code className="font-mono text-[#F5F5F0]">NEXT_PUBLIC_FIREBASE_APP_ID</code> to enable SMS OTP.
            </p>
          </div>
        )}

        {/* Error, Info & Device Lock Alerts */}
        {error && (
          <div
            role="alert"
            className="flex items-start gap-2.5 p-3.5 rounded-xl bg-[#A31C1B]/15 border border-[#A31C1B]/45 text-xs text-[#FCA5A5]"
          >
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-[#F87171]" />
            <span>{error}</span>
          </div>
        )}

        {infoMessage && (
          <div className="flex items-start gap-2.5 p-3.5 rounded-xl bg-[#0D261B] border border-[#4D7C3E]/45 text-xs text-[#86EFAC]">
            <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-[#4D7C3E]" />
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
          /* FIREBASE SMS OTP — STEP 1: PHONE INPUT */
          <form onSubmit={handleSendSmsOtp} className="space-y-4">
            <div>
              <label
                htmlFor="otp-phone"
                className="block text-xs font-semibold text-[#F5F5F0]/90 mb-1.5"
              >
                Registered Mobile Number
              </label>
              <div className="flex items-stretch gap-2">
                <select
                  aria-label="Country code"
                  value={countryCode}
                  onChange={(e) => setCountryCode(e.target.value)}
                  className="px-2.5 py-2.5 text-xs font-mono font-medium border border-[#F5F5F0]/14 rounded-xl bg-[#0D1410] text-[#F5F5F0] focus:outline-none focus:ring-2 focus:ring-[#A31C1B]/35 focus:border-[#A31C1B]"
                >
                  {COUNTRY_CODES.map((c) => (
                    <option key={c.code} value={c.code} className="bg-[#171717] text-[#F5F5F0]">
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
                  className="flex-1 px-3.5 py-2.5 text-sm font-mono tabular-nums border border-[#F5F5F0]/14 rounded-xl bg-[#0D1410] text-[#F5F5F0] placeholder:text-[#9CA3AF]/60 focus:outline-none focus:ring-2 focus:ring-[#A31C1B]/35 focus:border-[#A31C1B]"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl bg-[#A31C1B] hover:bg-[#B92423] disabled:bg-neutral-700 text-[#F5F5F0] text-sm font-semibold transition-colors shadow-sm"
            >
              {submitting ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Sending SMS OTP...</span>
                </>
              ) : (
                <>
                  <Smartphone className="w-4 h-4" />
                  <span>Send SMS OTP</span>
                </>
              )}
            </button>
          </form>
        ) : (
          /* FIREBASE SMS OTP — STEP 2: ENTER 6-DIGIT CODE */
          <form onSubmit={handleVerifySmsOtp} className="space-y-5">
            <div className="flex items-center justify-between text-xs">
              <button
                type="button"
                onClick={() => {
                  resetRecaptcha();
                  confirmationResultRef.current = null;
                  setOtpStep('phone');
                  setError(null);
                  setInfoMessage(null);
                  setDeviceLock(null);
                }}
                className="inline-flex items-center gap-1 text-[#9CA3AF] hover:text-[#F5F5F0] font-medium transition-colors"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Change number</span>
              </button>
              <span className="font-mono tabular-nums text-[#9CA3AF]">
                {getNormalizedE164Phone()}
              </span>
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#F5F5F0]/90 mb-2 text-center">
                Enter 6-Digit SMS OTP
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
                    autoComplete={index === 0 ? 'one-time-code' : 'off'}
                    maxLength={6}
                    aria-label={`OTP digit ${index + 1}`}
                    value={digit}
                    onChange={(e) => handleOtpDigitChange(index, e.target.value)}
                    onKeyDown={(e) => handleOtpKeyDown(index, e)}
                    className="h-12 text-center text-lg font-bold font-mono tabular-nums border border-[#F5F5F0]/14 rounded-xl bg-[#0D1410] text-[#F5F5F0] focus:outline-none focus:ring-2 focus:ring-[#A31C1B]/35 focus:border-[#A31C1B]"
                  />
                ))}
              </div>
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl bg-[#A31C1B] hover:bg-[#B92423] disabled:bg-neutral-700 text-[#F5F5F0] text-sm font-semibold transition-colors shadow-sm"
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
                <span className="text-[#9CA3AF] font-mono tabular-nums">
                  Resend SMS OTP in {resendSeconds}s
                </span>
              ) : (
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => void handleSendSmsOtp()}
                  className="font-semibold text-[#FCA5A5] hover:text-[#F5F5F0] hover:underline"
                >
                  Resend SMS OTP
                </button>
              )}
            </div>
          </form>
        )}

        {/* Invisible Firebase reCAPTCHA Mount Point */}
        <div id="recaptcha-container" ref={recaptchaContainerRef} />

        <div className="pt-4 border-t border-[#F5F5F0]/14 text-center space-y-2.5">
          <Link
            href="/signup"
            className="inline-flex items-center justify-center w-full min-h-[42px] px-4 py-2 rounded-xl border border-[#4D7C3E]/40 bg-[#0D261B] hover:bg-[#143828] text-xs font-semibold text-[#F5F5F0] transition-colors"
          >
            New Employee? Register &amp; Upload KYC
          </Link>
          <p className="text-[11px] text-[#9CA3AF]">
            Self-registered accounts require Admin KYC approval before activation.
          </p>
          <div className="pt-1 flex items-center justify-center gap-3 text-[11px] text-[#9CA3AF]">
            <Link href="/privacy-policy" className="hover:text-[#F5F5F0] hover:underline">
              Privacy Policy
            </Link>
            <span>·</span>
            <Link href="/terms-and-conditions" className="hover:text-[#F5F5F0] hover:underline">
              Terms &amp; Conditions
            </Link>
          </div>
        </div>
      </div>

      <SetupGuideModal open={setupOpen} onClose={() => setSetupOpen(false)} />
    </div>
  );
}
