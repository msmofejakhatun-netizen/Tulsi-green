'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { supabase, isSupabaseConfigured } from '@/lib/supabase';
import { getRoleDashboardPath } from '@/components/AuthGuard';
import TulsiGreenLoader from '@/components/TulsiGreenLoader';
import PWAInstallGate from '@/components/PWAInstallGate';
import { detectStandaloneMode } from '@/hooks/usePWAInstall';
import type { UserRole } from '@/types/database';

const CONTINUE_WEB_KEY = 'tg_continue_web';

export default function RootEntryPage() {
  const router = useRouter();
  const [view, setView] = useState<'loading' | 'install_gate'>('loading');

  useEffect(() => {
    let active = true;

    async function resolveEntry() {
      // 1. If already authenticated in Supabase, go directly to role dashboard
      if (isSupabaseConfigured) {
        try {
          const {
            data: { session },
          } = await supabase.auth.getSession();

          if (!active) return;

          if (session?.user) {
            const { data: userRow, error } = await supabase
              .from('users')
              .select('role, is_active, registered_device_id')
              .eq('id', session.user.id)
              .single();

            if (!active) return;

            if (!error && userRow && userRow.is_active) {
              const normalizedRole = String(userRow.role || '').trim().toLowerCase();
              if (normalizedRole === 'staff') {
                const { getOrCreateDeviceId } = await import('@/lib/device');
                const currentDeviceId = getOrCreateDeviceId();
                const boundId = (userRow.registered_device_id || '').trim();
                if (boundId && currentDeviceId && boundId !== currentDeviceId) {
                  await supabase.auth.signOut();
                  router.replace('/login?reason=device_mismatch');
                  return;
                }
              }
              router.replace(getRoleDashboardPath(normalizedRole as UserRole));
              return;
            }

            if (userRow && !userRow.is_active) {
              await supabase.auth.signOut();
            }
          }
        } catch {
          // Proceed to PWA gate or login check
        }
      }

      if (!active) return;

      // 2. If running in installed standalone PWA mode OR user chose Continue with Web, skip install gate
      const isStandalone = detectStandaloneMode();
      let continuedWeb = false;
      try {
        continuedWeb = window.sessionStorage.getItem(CONTINUE_WEB_KEY) === '1';
      } catch {
        continuedWeb = false;
      }

      if (isStandalone || continuedWeb) {
        router.replace('/login');
        return;
      }

      // 3. Standard browser visitor -> show Tulsi Green PWA App Install Gate
      setView('install_gate');
    }

    void resolveEntry();

    return () => {
      active = false;
    };
  }, [router]);

  const handleContinueWeb = () => {
    try {
      window.sessionStorage.setItem(CONTINUE_WEB_KEY, '1');
    } catch {
      // Ignore storage restrictions
    }
    router.push('/login');
  };

  if (view === 'install_gate') {
    return <PWAInstallGate onContinueWeb={handleContinueWeb} />;
  }

  return <TulsiGreenLoader message="Loading Tulsi Green..." />;
}
