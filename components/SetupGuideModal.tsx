'use client';

import React, { useState } from 'react';
import { X, Copy, Check, Database, HardDrive, MessageSquare } from 'lucide-react';

const MIGRATION_SQL = `-- Run full script from supabase/migration.sql in Supabase SQL Editor
CREATE EXTENSION IF NOT EXISTS "pgcrypto";

CREATE TABLE IF NOT EXISTS public.branches (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  address text DEFAULT '',
  latitude float8 NOT NULL,
  longitude float8 NOT NULL,
  radius_meters int4 NOT NULL DEFAULT 100 CHECK (radius_meters > 0),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.users (
  id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  full_name text NOT NULL,
  email text UNIQUE NOT NULL,
  phone text UNIQUE,
  role text NOT NULL DEFAULT 'staff' CHECK (role IN ('admin', 'manager', 'staff')),
  branch_id uuid REFERENCES public.branches(id) ON DELETE SET NULL,
  base_salary numeric(12, 2) NOT NULL DEFAULT 0,
  salary_type text NOT NULL DEFAULT 'monthly' CHECK (salary_type IN ('monthly', 'hourly')),
  attendance_mode text NOT NULL DEFAULT 'both' CHECK (attendance_mode IN ('selfie_only', 'location_only', 'both')),
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.manager_permissions (
  id int4 PRIMARY KEY,
  can_manage_staff boolean NOT NULL DEFAULT true,
  can_approve_attendance boolean NOT NULL DEFAULT true,
  can_view_payroll boolean NOT NULL DEFAULT true,
  can_generate_payroll boolean NOT NULL DEFAULT false,
  can_edit_locations boolean NOT NULL DEFAULT false
);

INSERT INTO public.manager_permissions (id, can_manage_staff, can_approve_attendance, can_view_payroll, can_generate_payroll, can_edit_locations)
VALUES (1, true, true, true, false, false)
ON CONFLICT (id) DO NOTHING;

CREATE TABLE IF NOT EXISTS public.otp_verifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  phone text NOT NULL,
  channel text NOT NULL CHECK (channel IN ('sms', 'whatsapp')),
  otp_code text NOT NULL,
  expires_at timestamptz NOT NULL,
  verified boolean NOT NULL DEFAULT false,
  attempts int4 NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.attendance_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  branch_id uuid REFERENCES public.branches(id) ON DELETE SET NULL,
  date date NOT NULL DEFAULT CURRENT_DATE,
  punch_in_time timestamptz,
  punch_out_time timestamptz,
  punch_in_lat float8,
  punch_in_lng float8,
  punch_in_selfie_url text,
  punch_out_selfie_url text,
  status text NOT NULL DEFAULT 'present' CHECK (status IN ('present', 'half_day', 'late', 'absent')),
  approval_status text NOT NULL DEFAULT 'pending' CHECK (approval_status IN ('approved', 'pending', 'rejected')),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, date)
);

CREATE TABLE IF NOT EXISTS public.payrolls (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  month_year text NOT NULL,
  total_days int4 NOT NULL,
  present_days numeric(6, 2) NOT NULL DEFAULT 0,
  overtime_hours numeric(6, 2) NOT NULL DEFAULT 0,
  deductions numeric(12, 2) NOT NULL DEFAULT 0,
  net_salary numeric(12, 2) NOT NULL DEFAULT 0,
  payment_status text NOT NULL DEFAULT 'pending' CHECK (payment_status IN ('paid', 'pending')),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, month_year)
);

CREATE TABLE IF NOT EXISTS public.shift_templates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  start_time text NOT NULL,
  end_time text NOT NULL,
  duration_minutes int4 NOT NULL CHECK (duration_minutes > 0),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.staff_shifts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  branch_id uuid REFERENCES public.branches(id) ON DELETE SET NULL,
  template_id uuid REFERENCES public.shift_templates(id) ON DELETE SET NULL,
  shift_name text NOT NULL DEFAULT 'General Day Shift',
  shift_date date NOT NULL,
  start_time text NOT NULL DEFAULT '09:00',
  end_time text NOT NULL DEFAULT '18:00',
  duration_minutes int4 NOT NULL DEFAULT 540,
  shift_order int4 NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, shift_date, start_time, end_time)
);

CREATE TABLE IF NOT EXISTS public.leave_balances (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid UNIQUE NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  casual_total int4 NOT NULL DEFAULT 6,
  paid_total int4 NOT NULL DEFAULT 12,
  sick_total int4 NOT NULL DEFAULT 6,
  unpaid_used int4 NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.leave_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  leave_type text NOT NULL CHECK (leave_type IN ('casual', 'paid', 'sick', 'unpaid')),
  start_date date NOT NULL,
  end_date date NOT NULL,
  days_count int4 NOT NULL CHECK (days_count > 0),
  reason text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.announcements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title text NOT NULL,
  message text NOT NULL DEFAULT '',
  category text NOT NULL DEFAULT 'notice' CHECK (category IN ('holiday', 'notice')),
  event_date date,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.organizations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL DEFAULT 'Tulsi Green Workspace',
  logo_url text,
  subscription_plan text NOT NULL DEFAULT 'trial' CHECK (subscription_plan IN ('trial', 'starter', 'pro')),
  staff_limit int4 NOT NULL DEFAULT 25 CHECK (staff_limit > 0),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.app_settings (
  id int4 PRIMARY KEY,
  leaves_enabled boolean NOT NULL DEFAULT true,
  updated_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO public.app_settings (id, leaves_enabled)
VALUES (1, true)
ON CONFLICT (id) DO NOTHING;

-- Storage bucket for live selfies
INSERT INTO storage.buckets (id, name, public)
VALUES ('attendance-selfies', 'attendance-selfies', true)
ON CONFLICT (id) DO UPDATE SET public = true;`;

interface SetupGuideModalProps {
  open: boolean;
  onClose: () => void;
}

export default function SetupGuideModal({ open, onClose }: SetupGuideModalProps) {
  const [copied, setCopied] = useState(false);

  if (!open) return null;

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(MIGRATION_SQL);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Fallback ignored
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-sm p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="setup-guide-title"
    >
      <div className="bg-white border border-slate-200 rounded-xl w-full max-w-3xl max-h-[90vh] flex flex-col shadow-xl">
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200">
          <div>
            <h2 id="setup-guide-title" className="text-lg font-semibold text-slate-900">
              Supabase Database, OTP &amp; Storage Setup
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Complete migration with multi-tenant SaaS RLS, triggers, and OTP RPCs is in supabase/migration.sql
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100 transition-colors"
            aria-label="Close setup guide"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 overflow-y-auto space-y-5 text-sm text-slate-700">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="p-4 rounded-lg border border-slate-200 bg-slate-50">
              <div className="flex items-center gap-2 font-semibold text-slate-900 mb-1.5">
                <Database className="w-4 h-4 text-[#15803D]" />
                <span>1. Run SQL Migration</span>
              </div>
              <p className="text-xs text-slate-600 leading-relaxed">
                Run <code className="font-mono text-slate-900">supabase/migration.sql</code> in the
                SQL Editor to create all 13 tables (including shift templates, organizations &amp;
                app settings), RLS, and first Admin.
              </p>
            </div>

            <div className="p-4 rounded-lg border border-slate-200 bg-slate-50">
              <div className="flex items-center gap-2 font-semibold text-slate-900 mb-1.5">
                <MessageSquare className="w-4 h-4 text-[#15803D]" />
                <span>2. WhatsApp OTP</span>
              </div>
              <p className="text-xs text-slate-600 leading-relaxed">
                Enable <strong>Phone Provider</strong> (Twilio WhatsApp) in Supabase Auth
                Settings, or configure optional{' '}
                <code className="font-mono text-slate-900">VITE_WHATSAPP_OTP_WEBHOOK_URL</code>.
              </p>
            </div>

            <div className="p-4 rounded-lg border border-slate-200 bg-slate-50">
              <div className="flex items-center gap-2 font-semibold text-slate-900 mb-1.5">
                <HardDrive className="w-4 h-4 text-[#15803D]" />
                <span>3. Storage &amp; Env Vars</span>
              </div>
              <p className="text-xs text-slate-600 leading-relaxed">
                Verify public bucket <code className="font-mono text-slate-900">attendance-selfies</code>{' '}
                and set <code className="font-mono text-slate-900">VITE_SUPABASE_URL</code> &amp;{' '}
                <code className="font-mono text-slate-900">VITE_SUPABASE_ANON_KEY</code>.
              </p>
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs font-semibold text-slate-700">
                Core Schema Preview (See supabase/migration.sql for full RLS, triggers &amp; Admin seed)
              </span>
              <button
                type="button"
                onClick={handleCopy}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 transition-colors"
              >
                {copied ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-emerald-600" />
                    <span>Copied SQL</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" />
                    <span>Copy Core SQL</span>
                  </>
                )}
              </button>
            </div>
            <pre className="p-4 rounded-lg bg-slate-900 text-slate-100 font-mono text-xs overflow-x-auto leading-relaxed max-h-72">
              {MIGRATION_SQL}
            </pre>
          </div>
        </div>

        <div className="px-6 py-4 border-t border-slate-200 flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-sm font-medium rounded-lg bg-slate-900 text-white hover:bg-slate-800 transition-colors"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
