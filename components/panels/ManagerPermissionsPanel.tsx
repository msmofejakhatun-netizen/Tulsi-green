'use client';

import React, { useEffect, useState, useCallback } from 'react';
import { Shield, CheckCircle2, AlertCircle, Loader2 } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import type { ManagerPermissions } from '@/types/database';

type PermissionKey = keyof Omit<ManagerPermissions, 'id'>;

interface PermissionItem {
  key: PermissionKey;
  title: string;
  description: string;
}

const PERMISSION_ITEMS: PermissionItem[] = [
  {
    key: 'can_manage_staff',
    title: 'Can Add / Edit Staff & Approve Onboarding',
    description:
      'Allows managers to view the Staff & Onboarding directory, review KYC documents, approve new employee signups, and update employee branch or attendance settings.',
  },
  {
    key: 'can_manage_letters',
    title: 'Can Generate / View HR Letters',
    description:
      'Allows managers to generate, preview, and print official Offer, Appointment, Joining, and Experience/Relieving letters on company letterhead.',
  },
  {
    key: 'can_approve_attendance',
    title: 'Can Approve / Reject Attendance',
    description:
      'Allows managers to inspect daily attendance logs, verify selfies/GPS, mark absences, and approve or reject shifts.',
  },
  {
    key: 'can_view_payroll',
    title: 'Can View Staff Salary & Payroll',
    description:
      'Allows managers to access the Payroll Engine tab, inspect employee base salary figures, and view printable salary slips.',
  },
  {
    key: 'can_generate_payroll',
    title: 'Can Generate / Process Payroll',
    description:
      'Allows managers to edit deductions, generate monthly payroll records in Supabase, and mark employee salaries as Paid.',
  },
  {
    key: 'can_edit_locations',
    title: 'Can Add / Edit Branch Geofence Locations',
    description:
      'Allows managers to create outlets, capture live GPS coordinates, and adjust allowed geofence radius meters.',
  },
];

export default function ManagerPermissionsPanel() {
  const [permissions, setPermissions] = useState<ManagerPermissions | null>(null);
  const [loading, setLoading] = useState(true);
  const [savingKey, setSavingKey] = useState<PermissionKey | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const loadPermissions = useCallback(async () => {
    await Promise.resolve();
    setLoading(true);
    setError(null);
    try {
      const { data, error: fetchErr } = await supabase
        .from('manager_permissions')
        .select('*')
        .eq('id', 1)
        .single();

      if (fetchErr) throw fetchErr;
      setPermissions(data as ManagerPermissions);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Failed to load manager_permissions row (id = 1).'
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => {
      if (active) return loadPermissions();
    });
    return () => {
      active = false;
    };
  }, [loadPermissions]);

  const handleToggle = async (key: PermissionKey) => {
    if (!permissions) return;
    const nextValue = !permissions[key];
    setSavingKey(key);
    setError(null);
    setFeedback(null);

    try {
      const { error: updateErr } = await supabase
        .from('manager_permissions')
        .update({ [key]: nextValue })
        .eq('id', 1);

      if (updateErr) throw updateErr;

      setPermissions((prev) => (prev ? { ...prev, [key]: nextValue } : prev));
      const label = PERMISSION_ITEMS.find((p) => p.key === key)?.title || key;
      setFeedback(`${label} turned ${nextValue ? 'ON' : 'OFF'}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update permission.');
    } finally {
      setSavingKey(null);
    }
  };

  return (
    <div className="space-y-6 max-w-3xl">
      <div>
        <h2 className="font-serif text-xl font-bold text-slate-900">Manager Permissions Matrix</h2>
        <p className="text-sm text-slate-600 mt-0.5">
          Control which capabilities are visible and executable when any Manager logs in. Changes
          take effect immediately via Supabase Row Level Security.
        </p>
      </div>

      {feedback && (
        <div className="flex items-center gap-2.5 p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-sm text-[#15803D]">
          <CheckCircle2 className="w-4 h-4 shrink-0 text-[#15803D]" />
          <span>{feedback}</span>
        </div>
      )}

      {error && (
        <div className="flex items-center gap-2.5 p-3.5 rounded-xl bg-red-50 border border-red-200 text-sm text-[#A31C1B]">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      <div className="bg-white border border-slate-200 rounded-xl divide-y divide-slate-100 overflow-hidden shadow-xs">
        <div className="px-6 py-4 bg-slate-50 border-b border-slate-200 flex items-center gap-2.5">
          <Shield className="w-4 h-4 text-[#15803D]" />
          <span className="text-xs font-semibold text-slate-900">
            Global Manager Role Capabilities
          </span>
        </div>

        {loading || !permissions ? (
          <div className="p-6 space-y-4">
            {[1, 2, 3, 4, 5].map((i) => (
              <div key={i} className="h-14 bg-slate-100 rounded-lg animate-pulse" />
            ))}
          </div>
        ) : (
          PERMISSION_ITEMS.map((item) => {
            const checked = Boolean(permissions[item.key]);
            const isSaving = savingKey === item.key;

            return (
              <div
                key={item.key}
                className="px-6 py-5 hover:bg-slate-50 transition-colors flex items-center justify-between gap-6"
              >
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-slate-900">{item.title}</p>
                  <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                    {item.description}
                  </p>
                </div>

                <div className="flex items-center gap-3 shrink-0">
                  {isSaving && <Loader2 className="w-4 h-4 animate-spin text-slate-400" />}
                  <span
                    className={`text-xs font-mono font-semibold w-7 text-right ${
                      checked ? 'text-[#15803D]' : 'text-slate-400'
                    }`}
                  >
                    {checked ? 'ON' : 'OFF'}
                  </span>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={checked}
                    aria-label={item.title}
                    disabled={isSaving}
                    onClick={() => handleToggle(item.key)}
                    className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#15803D] ${
                      checked ? 'bg-[#15803D]' : 'bg-slate-200 border border-slate-300'
                    }`}
                  >
                    <span
                      className={`inline-block h-4 w-4 transform rounded-full bg-white shadow-xs transition-transform ${
                        checked ? 'translate-x-6' : 'translate-x-1'
                      }`}
                    />
                  </button>
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
