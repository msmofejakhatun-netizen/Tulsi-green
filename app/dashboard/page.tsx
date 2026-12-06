'use client';

import React from 'react';
import AuthGuard from '@/components/AuthGuard';
import StaffWorkspace from '@/components/staff/StaffWorkspace';

export default function EmployeeDashboardRoute() {
  return (
    <AuthGuard allowedRoles={['staff', 'manager', 'admin']}>
      {({ profile, signOut }) => (
        <StaffWorkspace profile={profile} signOut={signOut} initialTab="home" />
      )}
    </AuthGuard>
  );
}
