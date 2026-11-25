'use client';

import React, { useState } from 'react';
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
} from 'lucide-react';
import AuthGuard from '@/components/AuthGuard';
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

const ADMIN_NAV_ITEMS: NavItem[] = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard },
  { id: 'attendance', label: 'Attendance Logs', icon: ClipboardCheck },
  { id: 'leaves', label: 'Leaves', icon: CalendarOff },
  { id: 'shifts_leaves', label: 'Shifts & Roster', icon: CalendarClock },
  { id: 'payroll', label: 'Payroll Engine', icon: Wallet },
  { id: 'users', label: 'Staff & Onboarding', icon: Users },
  { id: 'hr_letters', label: 'HR Letters', icon: FileBadge },
  { id: 'branches', label: 'Branches & Geofencing', icon: MapPin },
  { id: 'permissions', label: 'Manager Permissions', icon: ShieldCheck },
  { id: 'company_plan', label: 'Company & Letterhead', icon: Building2 },
];

export default function AdminDashboardPage() {
  const [activeTab, setActiveTab] = useState('overview');
  const [setupOpen, setSetupOpen] = useState(false);

  return (
    <AuthGuard allowedRoles={['admin']}>
      {({ profile, signOut }) => (
        <>
          <DashboardShell
            profile={profile}
            navItems={ADMIN_NAV_ITEMS}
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
              />
            )}
            {activeTab === 'attendance' && <AttendancePanel canApprove />}
            {activeTab === 'leaves' && (
              <AdminLeavesPanel isAdmin canManageQuotas canApproveLeaves />
            )}
            {activeTab === 'shifts_leaves' && (
              <LeavesShiftsPanel canManageShifts canApproveLeaves />
            )}
            {activeTab === 'payroll' && <PayrollPanel canGenerate />}
            {activeTab === 'users' && <UsersPanel currentUser={profile} canViewSalary />}
            {activeTab === 'hr_letters' && (
              <HRLettersPanel currentUser={profile} canManageLetters />
            )}
            {activeTab === 'branches' && <BranchesPanel isAdmin />}
            {activeTab === 'permissions' && <ManagerPermissionsPanel />}
            {activeTab === 'company_plan' && <CompanyPlanPanel profile={profile} />}
          </DashboardShell>

          <SetupGuideModal open={setupOpen} onClose={() => setSetupOpen(false)} />
        </>
      )}
    </AuthGuard>
  );
}
