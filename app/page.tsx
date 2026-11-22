'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { supabase, isSupabaseConfigured } from '@/lib/supabase';
import { getRoleDashboardPath } from '@/components/AuthGuard';
import TulsiGreenLoader from '@/components/TulsiGreenLoader';
import type { UserRole } from '@/types/database';

export default function RootRedirectPage() {
  const router = useRouter();

  useEffect(() => {
    let active = true;

    async function resolveSession() {
      if (!isSupabaseConfigured) {
        router.replace('/login');
        return;
      }

      try {
        const {
          data: { session },
        } = await supabase.auth.getSession();

        if (!active) return;

        if (!session?.user) {
          router.replace('/login');
          return;
        }

        const { data: userRow, error } = await supabase
          .from('users')
          .select('role, is_active')
          .eq('id', session.user.id)
          .single();

        if (!active) return;

        if (error || !userRow || !userRow.is_active) {
          await supabase.auth.signOut();
          router.replace('/login');
          return;
        }

        router.replace(getRoleDashboardPath(userRow.role as UserRole));
      } catch {
        if (active) router.replace('/login');
      }
    }

    resolveSession();

    return () => {
      active = false;
    };
  }, [router]);

  return <TulsiGreenLoader message="Loading Tulsi Green..." />;
}
