'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { supabase, isSupabaseConfigured } from '@/lib/supabase';
import { getRoleDashboardPath } from '@/components/AuthGuard';
import AdminEmailLoginCard from '@/components/AdminEmailLoginCard';
import TulsiGreenLoader from '@/components/TulsiGreenLoader';
import type { UserRole } from '@/types/database';

export default function AdminLoginPage() {
  const router = useRouter();
  const [checking, setChecking] = useState(true);

  useEffect(() => {
    let active = true;

    async function checkAdminSession() {
      if (!isSupabaseConfigured) {
        if (active) setChecking(false);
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
            .select('role, is_active')
            .eq('id', session.user.id)
            .single();

          if (!active) return;

          if (userRow && userRow.is_active) {
            router.replace(getRoleDashboardPath(userRow.role as UserRole));
            return;
          }
        }
      } catch {
        // Stay on admin login
      } finally {
        if (active) setChecking(false);
      }
    }

    void checkAdminSession();

    return () => {
      active = false;
    };
  }, [router]);

  if (checking) {
    return <TulsiGreenLoader message="Loading Tulsi Greens Admin..." />;
  }

  return <AdminEmailLoginCard onSuccess={() => router.replace('/admin')} />;
}
