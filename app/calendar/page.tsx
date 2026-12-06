'use client';

import React from 'react';
import AuthGuard from '@/components/AuthGuard';
import StaffWorkspace from '@/components/staff/StaffWorkspace';

export default function EmployeeCalendarRoute() {
  return (
    <AuthGuard allowedRoles={['staff', 'manager', 'admin']}>
      {({ profile, signOut }) => (
        <StaffWorkspace profile={profile} signOut={signOut} initialTab="calendar" />
      )}
    </AuthGuard>
  );
}
