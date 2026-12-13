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
  FileBadge,
  Smartphone,
  Banknote,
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
import HRLettersPanel from '@/components/panels/HRLettersPanel';
import DeviceRequestsPanel from '@/components/panels/DeviceRequestsPanel';
import AdvancesPanel from '@/components/panels/AdvancesPanel';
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
  const [pendingDeviceCount, setPendingDeviceCount] = useState(0);
  const [pendingAdvancesCount, setPendingAdvancesCount] = useState(0);

  const loadPendingDeviceCount = useCallback(async () => {
    try {
      const { count, error } = await supabase
        .from('device_change_requests')
        .select('id', { count: 'exact', head: true })
        .eq('status', 'pending');
      if (!error && typeof count === 'number') {
        setPendingDeviceCount(count);
      }
    } catch {
      // Non-blocking badge fetch
    }
  }, []);

  const loadPendingAdvancesCount = useCallback(async () => {
    try {
      const { count, error } = await supabase
        .from('staff_advances')
        .select('id', { count: 'exact', head: true })
        .eq('status', 'pending');
      if (!error && typeof count === 'number') {
        setPendingAdvancesCount(count);
      }
    } catch {
      // Non-blocking badge fetch
    }
  }, []);

  const fetchPermissions = useCallback(async () => {
    try {
      const { data } = await supabase
        .from('manager_permissions')
        .select('*')
        .eq('id', 1)
        .single();

      if (data) {
        const row = data as Partial<ManagerPermissions>;
        setPermissions({
          id: row.id ?? 1,
          can_manage_staff: Boolean(row.can_manage_staff),
          can_manage_letters: Boolean(row.can_manage_letters),
          can_approve_attendance: Boolean(row.can_approve_attendance),
          can_view_payroll: Boolean(row.can_view_payroll),
          can_generate_payroll: Boolean(row.can_generate_payroll),
          can_edit_locations: Boolean(row.can_edit_locations),
        });
      } else {
        setPermissions({
          id: 1,
          can_manage_staff: false,
          can_manage_letters: false,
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
    void Promise.resolve().then(() => loadPendingDeviceCount());
    void Promise.resolve().then(() => loadPendingAdvancesCount());

    const channel = supabase
      .channel('manager-permissions-sync')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'manager_permissions' },
        () => {
          void fetchPermissions();
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'device_change_requests' },
        () => {
          void loadPendingDeviceCount();
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'staff_advances' },
        () => {
          void loadPendingAdvancesCount();
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [fetchPermissions, loadPendingDeviceCount, loadPendingAdvancesCount]);

  const navItems: NavItem[] = useMemo(() => {
    const items: NavItem[] = [
      { id: 'overview', label: 'Overview', icon: LayoutDashboard },
      { id: 'attendance', label: 'Attendance Logs', icon: ClipboardCheck },
    ];

    if (permissions?.can_approve_attendance || permissions?.can_manage_staff) {
      items.push({ id: 'leaves', label: 'Leaves', icon: CalendarOff });
    }

    items.push({ id: 'shifts_leaves', label: 'Shifts & Roster', icon: CalendarClock });

    if (permissions?.can_view_payroll) {
      items.push({ id: 'payroll', label: 'Payroll Engine', icon: Wallet });
    }
    if (
      permissions?.can_view_payroll ||
      permissions?.can_generate_payroll ||
      permissions?.can_manage_staff ||
      permissions?.can_approve_attendance
    ) {
      items.push({
        id: 'advances',
        label: 'Advances',
        icon: Banknote,
        badgeCount: pendingAdvancesCount,
      });
    }
    if (permissions?.can_manage_staff) {
      items.push({ id: 'users', label: 'Staff & Onboarding', icon: Users });
    }
    if (permissions?.can_manage_staff || permissions?.can_approve_attendance) {
      items.push({
        id: 'device_requests',
        label: 'Device Requests',
        icon: Smartphone,
        badgeCount: pendingDeviceCount,
      });
    }
    if (permissions?.can_manage_letters) {
      items.push({ id: 'hr_letters', label: 'HR Letters', icon: FileBadge });
    }
    if (permissions?.can_edit_locations) {
      items.push({ id: 'branches', label: 'Branches & Geofencing', icon: MapPin });
    }

    return items;
  }, [permissions, pendingDeviceCount, pendingAdvancesCount]);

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
            canAccessDeviceRequests={
              permissions.can_manage_staff || permissions.can_approve_attendance
            }
            canEditCalendar={
              permissions.can_approve_attendance || permissions.can_manage_staff
            }
            pendingDeviceRequests={pendingDeviceCount}
          />
          <div className="bg-white border border-slate-200 shadow-xs rounded-xl p-4 flex items-center justify-between gap-4 text-xs text-slate-600">
            <div className="flex items-center gap-2.5">
              <ShieldAlert className="w-4 h-4 text-[#15803D] shrink-0" />
              <span>
                Active Permissions:{' '}
                <strong className="text-slate-900">
                  {[
                    permissions.can_manage_staff && 'Staff & Onboarding',
                    permissions.can_manage_letters && 'HR Letters',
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
        <AttendancePanel
          canApprove={permissions.can_approve_attendance}
          canEditCalendar={permissions.can_approve_attendance || permissions.can_manage_staff}
        />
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
          currentUser={profile}
          canManageShifts={permissions.can_manage_staff}
          canApproveLeaves={permissions.can_approve_attendance || permissions.can_manage_staff}
        />
      )}

      {resolvedActiveTab === 'payroll' && permissions.can_view_payroll && (
        <PayrollPanel
          canGenerate={permissions.can_generate_payroll}
          canEditCalendar={permissions.can_approve_attendance || permissions.can_manage_staff}
        />
      )}

      {resolvedActiveTab === 'advances' &&
        (permissions.can_view_payroll ||
          permissions.can_generate_payroll ||
          permissions.can_manage_staff ||
          permissions.can_approve_attendance) && (
          <AdvancesPanel
            currentUser={profile}
            canManageAdvances={
              permissions.can_generate_payroll ||
              permissions.can_manage_staff ||
              permissions.can_approve_attendance
            }
            onAdvancesUpdated={() => void loadPendingAdvancesCount()}
          />
        )}

      {resolvedActiveTab === 'users' && permissions.can_manage_staff && (
        <UsersPanel
          currentUser={profile}
          canViewSalary={permissions.can_view_payroll}
          canEditAttendanceCalendar={
            permissions.can_approve_attendance || permissions.can_manage_staff
          }
        />
      )}

      {resolvedActiveTab === 'device_requests' &&
        (permissions.can_manage_staff || permissions.can_approve_attendance) && (
          <DeviceRequestsPanel
            canResetDevices={permissions.can_manage_staff}
            onRequestsUpdated={() => void loadPendingDeviceCount()}
          />
        )}

      {resolvedActiveTab === 'hr_letters' && permissions.can_manage_letters && (
        <HRLettersPanel currentUser={profile} canManageLetters={permissions.can_manage_letters} />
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
