'use client';

import React, { useEffect, useState, useCallback } from 'react';
import { useRouter } from 'next/navigation';
import { AlertCircle } from 'lucide-react';
import { supabase, isSupabaseConfigured } from '@/lib/supabase';
import {
  bindFirstTimeDevice,
  getOrCreateDeviceId,
  getReadableDeviceLabel,
  normalizeStoredDeviceId,
  submitDeviceChangeRequest,
} from '@/lib/device';
import TulsiGreenLoader from '@/components/TulsiGreenLoader';
import type { UserProfile, UserRole } from '@/types/database';

interface AuthGuardProps {
  allowedRoles: UserRole[];
  unauthenticatedFallback?: (opts: {
    reason: string | null;
    onAuthenticated: () => void;
  }) => React.ReactNode;
  children: (ctx: {
    profile: UserProfile;
    refreshProfile: () => Promise<void>;
    signOut: () => Promise<void>;
  }) => React.ReactNode;
}

export function getRoleDashboardPath(role: UserRole): string {
  switch (role) {
    case 'admin':
      return '/admin';
    case 'manager':
      return '/manager';
    case 'staff':
    default:
      return '/staff';
  }
}

export default function AuthGuard({
  allowedRoles,
  unauthenticatedFallback,
  children,
}: AuthGuardProps) {
  const router = useRouter();
  const [loading, setLoading] = useState(true);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [unauthenticatedReason, setUnauthenticatedReason] = useState<string | null>(null);
  const [isUnauthenticated, setIsUnauthenticated] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  const allowedRolesKey = allowedRoles.join(',');
  const hasInlineLogin = Boolean(unauthenticatedFallback);

  const loadAuthenticatedProfile = useCallback(async () => {
    if (!isSupabaseConfigured) {
      if (hasInlineLogin) {
        setProfile(null);
        setIsUnauthenticated(true);
        setLoading(false);
      } else {
        router.replace('/login');
      }
      return;
    }

    try {
      const {
        data: { session },
        error: sessionError,
      } = await supabase.auth.getSession();

      if (sessionError || !session?.user) {
        if (hasInlineLogin) {
          setProfile(null);
          setIsUnauthenticated(true);
          setLoading(false);
        } else {
          router.replace('/login');
        }
        return;
      }

      const { data: userRow, error: profileError } = await supabase
        .from('users')
        .select('*, branches(*)')
        .eq('id', session.user.id)
        .single();

      if (profileError || !userRow) {
        setAuthError(
          'Your user profile could not be found in public.users. Contact your administrator.'
        );
        setIsUnauthenticated(false);
        setLoading(false);
        return;
      }

      const typedProfile = userRow as UserProfile;

      if (typedProfile.onboarding_status === 'pending') {
        await supabase.auth.signOut();
        if (hasInlineLogin) {
          setProfile(null);
          setUnauthenticatedReason('pending');
          setIsUnauthenticated(true);
          setLoading(false);
        } else {
          router.replace('/login?reason=pending');
        }
        return;
      }

      if (typedProfile.onboarding_status === 'rejected') {
        await supabase.auth.signOut();
        if (hasInlineLogin) {
          setProfile(null);
          setUnauthenticatedReason('rejected');
          setIsUnauthenticated(true);
          setLoading(false);
        } else {
          router.replace('/login?reason=rejected');
        }
        return;
      }

      if (!typedProfile.is_active) {
        await supabase.auth.signOut();
        if (hasInlineLogin) {
          setProfile(null);
          setUnauthenticatedReason('inactive');
          setIsUnauthenticated(true);
          setLoading(false);
        } else {
          router.replace('/login?reason=inactive');
        }
        return;
      }

      // Read user role from session.user.user_metadata?.role (falling back to public.users.role)
      // Admin bypasses single-device locking completely across all devices; staff enforces it.
      const metaRole = String(session.user.user_metadata?.role || '').trim().toLowerCase();
      const dbRole = String(typedProfile.role || '').trim().toLowerCase();
      const normalizedRole: UserRole =
        metaRole === 'admin' || dbRole === 'admin'
          ? 'admin'
          : metaRole === 'manager' || dbRole === 'manager'
            ? 'manager'
            : 'staff';
      const isStaff = normalizedRole === 'staff';
      const currentDeviceId = getOrCreateDeviceId();
      const boundDeviceId = normalizeStoredDeviceId(typedProfile.registered_device_id);

      if (isStaff && !boundDeviceId && currentDeviceId) {
        // First-time staff login: automatically bind current device and allow dashboard access
        await bindFirstTimeDevice({
          email: typedProfile.email,
          phone: typedProfile.phone,
          deviceId: currentDeviceId,
          deviceLabel: getReadableDeviceLabel(),
        });
        typedProfile.registered_device_id = currentDeviceId;
      } else if (isStaff && boundDeviceId && currentDeviceId && boundDeviceId !== currentDeviceId) {
        try {
          await submitDeviceChangeRequest({
            phone: typedProfile.phone,
            email: typedProfile.email,
            deviceId: currentDeviceId,
            deviceLabel: getReadableDeviceLabel(),
          });
        } catch {
          // Non-blocking before sign-out
        }
        await supabase.auth.signOut();
        if (hasInlineLogin) {
          setProfile(null);
          setUnauthenticatedReason('device_mismatch');
          setIsUnauthenticated(true);
          setLoading(false);
        } else {
          router.replace('/login?reason=device_mismatch');
        }
        return;
      }

      const allowed = allowedRolesKey.split(',').map((r) => r.trim().toLowerCase());
      if (!allowed.includes(normalizedRole)) {
        router.replace(getRoleDashboardPath(normalizedRole));
        return;
      }

      setProfile(typedProfile);
      setIsUnauthenticated(false);
      setUnauthenticatedReason(null);
      setAuthError(null);
      setLoading(false);
    } catch {
      if (hasInlineLogin) {
        setProfile(null);
        setIsUnauthenticated(true);
        setLoading(false);
      } else {
        router.replace('/login');
      }
    }
  }, [allowedRolesKey, hasInlineLogin, router]);

  useEffect(() => {
    let active = true;

    void Promise.resolve().then(() => {
      if (active) {
        return loadAuthenticatedProfile();
      }
    });

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, session) => {
      if (!active) return;
      if (event === 'SIGNED_OUT' || !session) {
        setProfile(null);
        if (hasInlineLogin) {
          setIsUnauthenticated(true);
          setLoading(false);
        } else {
          router.replace('/login');
        }
      } else if (event === 'SIGNED_IN' || event === 'TOKEN_REFRESHED') {
        void loadAuthenticatedProfile();
      }
    });

    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, [hasInlineLogin, loadAuthenticatedProfile, router]);

  const handleSignOut = useCallback(async () => {
    await supabase.auth.signOut();
    if (hasInlineLogin) {
      setProfile(null);
      setUnauthenticatedReason(null);
      setIsUnauthenticated(true);
    } else {
      router.replace('/login');
    }
  }, [hasInlineLogin, router]);

  if (loading) {
    return <TulsiGreenLoader message="Verifying Tulsi Greens session..." />;
  }

  if (isUnauthenticated && unauthenticatedFallback) {
    return (
      <>
        {unauthenticatedFallback({
          reason: unauthenticatedReason,
          onAuthenticated: () => {
            setLoading(true);
            setIsUnauthenticated(false);
            void loadAuthenticatedProfile();
          },
        })}
      </>
    );
  }

  if (authError || !profile) {
    return (
      <div className="min-h-screen bg-[#06110C] flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-[#171717] border border-white/[0.08] rounded-2xl p-6 text-center space-y-4 shadow-[0_12px_36px_rgba(0,0,0,0.5)]">
          <div className="w-11 h-11 rounded-full bg-[#A31C1B]/20 border border-[#A31C1B]/45 text-[#FCA5A5] flex items-center justify-center mx-auto">
            <AlertCircle className="w-6 h-6" />
          </div>
          <h1 className="font-serif text-lg font-semibold text-[#F5F5F0]">Access Verification Failed</h1>
          <p className="text-sm text-[#9CA3AF]">
            {authError || 'Unable to verify your workspace permissions.'}
          </p>
          <button
            type="button"
            onClick={handleSignOut}
            className="w-full py-2.5 px-4 rounded-xl bg-[#A31C1B] hover:bg-[#B92423] text-[#F5F5F0] text-sm font-semibold transition-colors"
          >
            Return to Login
          </button>
        </div>
      </div>
    );
  }

  return (
    <>
      {children({
        profile,
        refreshProfile: loadAuthenticatedProfile,
        signOut: handleSignOut,
      })}
    </>
  );
}
