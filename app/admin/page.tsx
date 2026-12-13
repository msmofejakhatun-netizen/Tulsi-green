'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  LayoutDashboard,
  ClipboardCheck,
  Wallet,
  Users,
  MapPin,
  ShieldCheck,
  CalendarClock,
  CalendarOff,
  Building2,
  FileBadge,
  Smartphone,
  Banknote,
} from 'lucide-react';
import AuthGuard from '@/components/AuthGuard';
import AdminEmailLoginCard from '@/components/AdminEmailLoginCard';
import DashboardShell, { type NavItem } from '@/components/DashboardShell';
import SetupGuideModal from '@/components/SetupGuideModal';
import OverviewPanel from '@/components/panels/OverviewPanel';
import AttendancePanel from '@/components/panels/AttendancePanel';
import PayrollPanel from '@/components/panels/PayrollPanel';
import UsersPanel from '@/components/panels/UsersPanel';
import BranchesPanel from '@/components/panels/BranchesPanel';
import ManagerPermissionsPanel from '@/components/panels/ManagerPermissionsPanel';
import LeavesShiftsPanel from '@/components/panels/LeavesShiftsPanel';
import AdminLeavesPanel from '@/components/panels/AdminLeavesPanel';
import CompanyPlanPanel from '@/components/panels/CompanyPlanPanel';
import HRLettersPanel from '@/components/panels/HRLettersPanel';
import DeviceRequestsPanel from '@/components/panels/DeviceRequestsPanel';
import AdvancesPanel from '@/components/panels/AdvancesPanel';
import { supabase } from '@/lib/supabase';
import type { UserProfile } from '@/types/database';

function AdminWorkspace({
  profile,
  signOut,
}: {
  profile: UserProfile;
  signOut: () => Promise<void>;
}) {
  const [activeTab, setActiveTab] = useState('overview');
  const [setupOpen, setSetupOpen] = useState(false);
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

  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => {
      if (active) {
        void loadPendingDeviceCount();
        void loadPendingAdvancesCount();
      }
    });

    const channel = supabase
      .channel('admin-badges-sync')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'device_change_requests' },
        () => {
          if (active) void loadPendingDeviceCount();
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'staff_advances' },
        () => {
          if (active) void loadPendingAdvancesCount();
        }
      )
      .subscribe();

    return () => {
      active = false;
      supabase.removeChannel(channel);
    };
  }, [loadPendingDeviceCount, loadPendingAdvancesCount]);

  const navItems: NavItem[] = useMemo(
    () => [
      { id: 'overview', label: 'Overview', icon: LayoutDashboard },
      { id: 'attendance', label: 'Attendance Logs', icon: ClipboardCheck },
      { id: 'leaves', label: 'Leaves', icon: CalendarOff },
      { id: 'shifts_leaves', label: 'Shifts & Roster', icon: CalendarClock },
      { id: 'payroll', label: 'Payroll Engine', icon: Wallet },
      {
        id: 'advances',
        label: 'Advances',
        icon: Banknote,
        badgeCount: pendingAdvancesCount,
      },
      { id: 'users', label: 'Staff & Onboarding', icon: Users },
      {
        id: 'device_requests',
        label: 'Device Requests',
        icon: Smartphone,
        badgeCount: pendingDeviceCount,
      },
      { id: 'hr_letters', label: 'HR Letters', icon: FileBadge },
      { id: 'branches', label: 'Branches & Geofencing', icon: MapPin },
      { id: 'permissions', label: 'Manager Permissions', icon: ShieldCheck },
      { id: 'company_plan', label: 'Settings & Company', icon: Building2 },
    ],
    [pendingDeviceCount, pendingAdvancesCount]
  );

  return (
    <>
      <DashboardShell
        profile={profile}
        navItems={navItems}
        activeTab={activeTab}
        onTabChange={setActiveTab}
        onSignOut={signOut}
        onOpenSetupGuide={() => setSetupOpen(true)}
      >
        {activeTab === 'overview' && (
          <OverviewPanel
            profile={profile}
            onNavigate={setActiveTab}
            canAccessUsers
            canAccessAttendance
            canAccessBranches
            canAccessDeviceRequests
            canEditCalendar
            pendingDeviceRequests={pendingDeviceCount}
          />
        )}
        {activeTab === 'attendance' && <AttendancePanel canApprove canEditCalendar />}
        {activeTab === 'leaves' && (
          <AdminLeavesPanel isAdmin canManageQuotas canApproveLeaves />
        )}
        {activeTab === 'shifts_leaves' && (
          <LeavesShiftsPanel currentUser={profile} canManageShifts canApproveLeaves />
        )}
        {activeTab === 'payroll' && <PayrollPanel canGenerate canEditCalendar />}
        {activeTab === 'advances' && (
          <AdvancesPanel
            currentUser={profile}
            canManageAdvances
            onAdvancesUpdated={() => void loadPendingAdvancesCount()}
          />
        )}
        {activeTab === 'users' && (
          <UsersPanel currentUser={profile} canViewSalary canEditAttendanceCalendar />
        )}
        {activeTab === 'device_requests' && (
          <DeviceRequestsPanel
            canResetDevices
            onRequestsUpdated={() => void loadPendingDeviceCount()}
          />
        )}
        {activeTab === 'hr_letters' && (
          <HRLettersPanel currentUser={profile} canManageLetters />
        )}
        {activeTab === 'branches' && <BranchesPanel isAdmin />}
        {activeTab === 'permissions' && <ManagerPermissionsPanel />}
        {activeTab === 'company_plan' && <CompanyPlanPanel profile={profile} />}
      </DashboardShell>

      <SetupGuideModal open={setupOpen} onClose={() => setSetupOpen(false)} theme="light" />
    </>
  );
}

export default function AdminDashboardPage() {
  return (
    <AuthGuard
      allowedRoles={['admin']}
      unauthenticatedFallback={({ reason, onAuthenticated }) => (
        <AdminEmailLoginCard initialReason={reason} onSuccess={onAuthenticated} />
      )}
    >
      {({ profile, signOut }) => (
        <AdminWorkspace profile={profile} signOut={signOut} />
      )}
    </AuthGuard>
  );
}
