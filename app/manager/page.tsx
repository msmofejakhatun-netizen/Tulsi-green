'use client';

import React, { useEffect, useState, useCallback, useMemo } from 'react';
import {
  LayoutDashboard,
  ClipboardCheck,
  Wallet,
  Users,
  MapPin,
  ShieldAlert,
  CalendarClock,
  CalendarOff,
} from 'lucide-react';
import AuthGuard from '@/components/AuthGuard';
import DashboardShell, { type NavItem } from '@/components/DashboardShell';
import TulsiGreenLoader from '@/components/TulsiGreenLoader';
import OverviewPanel from '@/components/panels/OverviewPanel';
import AttendancePanel from '@/components/panels/AttendancePanel';
import PayrollPanel from '@/components/panels/PayrollPanel';
import UsersPanel from '@/components/panels/UsersPanel';
import BranchesPanel from '@/components/panels/BranchesPanel';
import LeavesShiftsPanel from '@/components/panels/LeavesShiftsPanel';
import AdminLeavesPanel from '@/components/panels/AdminLeavesPanel';
import { supabase } from '@/lib/supabase';
import type { ManagerPermissions, UserProfile } from '@/types/database';

function ManagerWorkspace({
  profile,
  signOut,
}: {
  profile: UserProfile;
  signOut: () => Promise<void>;
}) {
  const [activeTab, setActiveTab] = useState('overview');
  const [permissions, setPermissions] = useState<ManagerPermissions | null>(null);
  const [loadingPerms, setLoadingPerms] = useState(true);

  const fetchPermissions = useCallback(async () => {
    try {
      const { data } = await supabase
        .from('manager_permissions')
        .select('*')
        .eq('id', 1)
        .single();

      if (data) {
        setPermissions(data as ManagerPermissions);
      } else {
        setPermissions({
          id: 1,
          can_manage_staff: false,
          can_approve_attendance: false,
          can_view_payroll: false,
          can_generate_payroll: false,
          can_edit_locations: false,
        });
      }
    } finally {
      setLoadingPerms(false);
    }
  }, []);

  useEffect(() => {
    void Promise.resolve().then(() => fetchPermissions());

    const channel = supabase
      .channel('manager-permissions-sync')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'manager_permissions' },
        () => {
          void fetchPermissions();
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [fetchPermissions]);

  const navItems: NavItem[] = useMemo(() => {
    const items: NavItem[] = [
      { id: 'overview', label: 'Overview', icon: LayoutDashboard },
      { id: 'attendance', label: 'Attendance Logs', icon: ClipboardCheck },
    ];

    if (permissions?.can_approve_attendance || permissions?.can_manage_staff) {
      items.push({ id: 'leaves', label: 'Leaves', icon: CalendarOff });
    }

    items.push({ id: 'shifts_leaves', label: 'Shifts & Notices', icon: CalendarClock });

    if (permissions?.can_view_payroll) {
      items.push({ id: 'payroll', label: 'Payroll Engine', icon: Wallet });
    }
    if (permissions?.can_manage_staff) {
      items.push({ id: 'users', label: 'Staff & Users', icon: Users });
    }
    if (permissions?.can_edit_locations) {
      items.push({ id: 'branches', label: 'Branches & Geofencing', icon: MapPin });
    }

    return items;
  }, [permissions]);

  const resolvedActiveTab = navItems.some((item) => item.id === activeTab)
    ? activeTab
    : 'overview';

  if (loadingPerms || !permissions) {
    return <TulsiGreenLoader message="Loading Manager workspace..." />;
  }

  return (
    <DashboardShell
      profile={profile}
      navItems={navItems}
      activeTab={resolvedActiveTab}
      onTabChange={setActiveTab}
      onSignOut={signOut}
    >
      {resolvedActiveTab === 'overview' && (
        <div className="space-y-6">
          <OverviewPanel
            profile={profile}
            onNavigate={setActiveTab}
            canAccessUsers={permissions.can_manage_staff}
            canAccessAttendance
            canAccessBranches={permissions.can_edit_locations}
          />
          <div className="bg-white border border-slate-200 rounded-xl p-4 flex items-center justify-between gap-4 text-xs text-slate-600">
            <div className="flex items-center gap-2.5">
              <ShieldAlert className="w-4 h-4 text-slate-400 shrink-0" />
              <span>
                Active Permissions:{' '}
                <strong className="text-slate-900">
                  {[
                    permissions.can_manage_staff && 'Staff Management',
                    permissions.can_approve_attendance && 'Attendance Approval',
                    permissions.can_view_payroll && 'View Payroll',
                    permissions.can_generate_payroll && 'Process Payroll',
                    permissions.can_edit_locations && 'Branch Geofencing',
                  ]
                    .filter(Boolean)
                    .join(' · ') || 'Read-Only Attendance'}
                </strong>
              </span>
            </div>
          </div>
        </div>
      )}

      {resolvedActiveTab === 'attendance' && (
        <AttendancePanel canApprove={permissions.can_approve_attendance} />
      )}

      {resolvedActiveTab === 'leaves' &&
        (permissions.can_approve_attendance || permissions.can_manage_staff) && (
          <AdminLeavesPanel
            isAdmin={false}
            canManageQuotas={permissions.can_manage_staff}
            canApproveLeaves={permissions.can_approve_attendance || permissions.can_manage_staff}
          />
        )}

      {resolvedActiveTab === 'shifts_leaves' && (
        <LeavesShiftsPanel
          canManageShifts={permissions.can_manage_staff}
          canApproveLeaves={permissions.can_approve_attendance || permissions.can_manage_staff}
        />
      )}

      {resolvedActiveTab === 'payroll' && permissions.can_view_payroll && (
        <PayrollPanel canGenerate={permissions.can_generate_payroll} />
      )}

      {resolvedActiveTab === 'users' && permissions.can_manage_staff && (
        <UsersPanel currentUser={profile} canViewSalary={permissions.can_view_payroll} />
      )}

      {resolvedActiveTab === 'branches' && permissions.can_edit_locations && (
        <BranchesPanel isAdmin={false} />
      )}
    </DashboardShell>
  );
}

export default function ManagerDashboardPage() {
  return (
    <AuthGuard allowedRoles={['manager']}>
      {({ profile, signOut }) => <ManagerWorkspace profile={profile} signOut={signOut} />}
    </AuthGuard>
  );
}
