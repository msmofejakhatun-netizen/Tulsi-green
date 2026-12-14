-- ============================================================================
-- Tulsi Green — Complete Supabase PostgreSQL Schema, RLS, OTP & Storage
-- Run this entire script in your Supabase Project -> SQL Editor
-- ============================================================================

-- 0. Enable required extensions
CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- 1. BRANCHES TABLE
CREATE TABLE IF NOT EXISTS public.branches (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  address text DEFAULT '',
  latitude float8 NOT NULL,
  longitude float8 NOT NULL,
  radius_meters int4 NOT NULL DEFAULT 100 CHECK (radius_meters > 0),
  created_at timestamptz NOT NULL DEFAULT now()
);

-- 2. USERS TABLE (Profiles linked 1:1 with auth.users)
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

-- Ensure existing databases upgrading to OTP have unique phone column
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'users_phone_key'
  ) THEN
    UPDATE public.users SET phone = NULL WHERE phone = '';
    ALTER TABLE public.users ADD CONSTRAINT users_phone_key UNIQUE (phone);
  END IF;
EXCEPTION WHEN OTHERS THEN
  NULL;
END $$;

-- Sync public.users.phone -> auth.users.phone so Supabase Phone/WhatsApp OTP works for Admin-created users
CREATE OR REPLACE FUNCTION public.sync_user_phone_to_auth()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  cleaned_phone text;
BEGIN
  cleaned_phone := NULLIF(regexp_replace(COALESCE(NEW.phone, ''), '[\s\-()]', '', 'g'), '');
  IF cleaned_phone IS NOT NULL THEN
    UPDATE auth.users
    SET
      phone = cleaned_phone,
      phone_confirmed_at = COALESCE(phone_confirmed_at, now()),
      updated_at = now()
    WHERE id = NEW.id;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_sync_user_phone_to_auth ON public.users;
CREATE TRIGGER trg_sync_user_phone_to_auth
  AFTER INSERT OR UPDATE OF phone ON public.users
  FOR EACH ROW
  EXECUTE FUNCTION public.sync_user_phone_to_auth();

-- 3. MANAGER PERMISSIONS TABLE (Dynamic Admin-controlled permission switches)
CREATE TABLE IF NOT EXISTS public.manager_permissions (
  id int4 PRIMARY KEY,
  can_manage_staff boolean NOT NULL DEFAULT true,
  can_approve_attendance boolean NOT NULL DEFAULT true,
  can_view_payroll boolean NOT NULL DEFAULT true,
  can_generate_payroll boolean NOT NULL DEFAULT false,
  can_edit_locations boolean NOT NULL DEFAULT false
);

INSERT INTO public.manager_permissions (
  id,
  can_manage_staff,
  can_approve_attendance,
  can_view_payroll,
  can_generate_payroll,
  can_edit_locations
)
VALUES (1, true, true, true, false, false)
ON CONFLICT (id) DO NOTHING;

-- 4. OTP VERIFICATIONS TABLE (For custom WhatsApp / SMS OTP tracking & audit)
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

CREATE INDEX IF NOT EXISTS idx_otp_verifications_phone_created
  ON public.otp_verifications (phone, created_at DESC);

-- 5. ATTENDANCE LOGS TABLE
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

CREATE INDEX IF NOT EXISTS idx_attendance_logs_user_date ON public.attendance_logs (user_id, date DESC);
CREATE INDEX IF NOT EXISTS idx_attendance_logs_date ON public.attendance_logs (date DESC);

-- 6. PAYROLLS TABLE
CREATE TABLE IF NOT EXISTS public.payrolls (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  month_year text NOT NULL, -- Format: 'YYYY-MM'
  total_days int4 NOT NULL,
  present_days numeric(6, 2) NOT NULL DEFAULT 0,
  overtime_hours numeric(6, 2) NOT NULL DEFAULT 0,
  deductions numeric(12, 2) NOT NULL DEFAULT 0,
  net_salary numeric(12, 2) NOT NULL DEFAULT 0,
  payment_status text NOT NULL DEFAULT 'pending' CHECK (payment_status IN ('paid', 'pending')),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, month_year)
);

CREATE INDEX IF NOT EXISTS idx_payrolls_month ON public.payrolls (month_year DESC);

-- ============================================================================
-- 7. SECURITY & OTP HELPER FUNCTIONS
-- ============================================================================

CREATE OR REPLACE FUNCTION public.get_my_role()
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT role FROM public.users WHERE id = auth.uid();
$$;

CREATE OR REPLACE FUNCTION public.has_manager_permission(perm_name text)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  user_role text;
  allowed boolean := false;
BEGIN
  SELECT role INTO user_role FROM public.users WHERE id = auth.uid();
  IF user_role = 'admin' THEN
    RETURN true;
  END IF;
  IF user_role <> 'manager' THEN
    RETURN false;
  END IF;

  SELECT CASE perm_name
    WHEN 'can_manage_staff' THEN can_manage_staff
    WHEN 'can_approve_attendance' THEN can_approve_attendance
    WHEN 'can_view_payroll' THEN can_view_payroll
    WHEN 'can_generate_payroll' THEN can_generate_payroll
    WHEN 'can_edit_locations' THEN can_edit_locations
    ELSE false
  END
  INTO allowed
  FROM public.manager_permissions
  WHERE id = 1;

  RETURN COALESCE(allowed, false);
END;
$$;

-- Canonical phone normalizer: matches 9730629979, 919730629979, and +919730629979 identically
CREATE OR REPLACE FUNCTION public.normalize_phone_e164(raw_phone text)
RETURNS text
LANGUAGE plpgsql
IMMUTABLE
AS $$
DECLARE
  digits text := regexp_replace(COALESCE(raw_phone, ''), '[^0-9]', '', 'g');
BEGIN
  IF digits = '' THEN
    RETURN '';
  END IF;
  IF length(digits) = 10 THEN
    RETURN '+91' || digits;
  END IF;
  IF length(digits) = 12 AND left(digits, 2) = '91' THEN
    RETURN '+' || digits;
  END IF;
  RETURN '+' || digits;
END;
$$;

-- Safe pre-login check: verifies phone exists & is active WITHOUT exposing user PII to anon callers
CREATE OR REPLACE FUNCTION public.check_phone_login_eligible(p_phone text)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  cleaned text := public.normalize_phone_e164(p_phone);
  found_active boolean;
BEGIN
  SELECT is_active INTO found_active
  FROM public.users
  WHERE public.normalize_phone_e164(phone) = cleaned
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('registered', false, 'is_active', false);
  END IF;

  RETURN jsonb_build_object('registered', true, 'is_active', COALESCE(found_active, false));
END;
$$;

REVOKE ALL ON FUNCTION public.check_phone_login_eligible(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.check_phone_login_eligible(text) TO anon, authenticated;

-- Custom WhatsApp OTP Generator & Verifier (called by server API route)
CREATE OR REPLACE FUNCTION public.create_custom_otp(p_phone text, p_channel text DEFAULT 'whatsapp')
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  cleaned text := public.normalize_phone_e164(p_phone);
  target_user record;
  generated_otp text;
  expires_ts timestamptz := now() + interval '5 minutes';
BEGIN
  SELECT id, full_name, email, role, is_active
  INTO target_user
  FROM public.users
  WHERE public.normalize_phone_e164(phone) = cleaned
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Phone number is not registered.');
  END IF;

  IF NOT target_user.is_active THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Account Inactive — Contact Admin.');
  END IF;

  -- Invalidate prior unverified OTPs for this phone across formats
  UPDATE public.otp_verifications
  SET expires_at = now() - interval '1 second'
  WHERE public.normalize_phone_e164(phone) = cleaned AND verified = false;

  generated_otp := lpad(((abs(('x' || encode(gen_random_bytes(4), 'hex'))::bit(32)::int) % 900000) + 100000)::text, 6, '0');

  INSERT INTO public.otp_verifications (phone, channel, otp_code, expires_at, verified, attempts)
  VALUES (cleaned, p_channel, generated_otp, expires_ts, false, 0);

  RETURN jsonb_build_object(
    'ok', true,
    'otp_code', generated_otp,
    'expires_at', expires_ts,
    'user_id', target_user.id,
    'email', target_user.email,
    'full_name', target_user.full_name
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.verify_custom_otp(p_phone text, p_otp text, p_channel text DEFAULT 'whatsapp')
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  cleaned text := public.normalize_phone_e164(p_phone);
  otp_row record;
  target_user record;
BEGIN
  SELECT * INTO otp_row
  FROM public.otp_verifications
  WHERE public.normalize_phone_e164(phone) = cleaned AND channel = p_channel AND verified = false
  ORDER BY created_at DESC
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'error', 'No active OTP found. Please request a new code.');
  END IF;

  IF otp_row.attempts >= 5 THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Too many failed OTP attempts. Please request a new code.');
  END IF;

  IF otp_row.expires_at < now() THEN
    RETURN jsonb_build_object('ok', false, 'error', 'OTP has expired. Please request a new code.');
  END IF;

  IF otp_row.otp_code <> trim(p_otp) THEN
    UPDATE public.otp_verifications SET attempts = attempts + 1 WHERE id = otp_row.id;
    RETURN jsonb_build_object('ok', false, 'error', 'Invalid 6-digit OTP code.');
  END IF;

  UPDATE public.otp_verifications SET verified = true WHERE id = otp_row.id;

  SELECT id, email, role, is_active INTO target_user
  FROM public.users
  WHERE public.normalize_phone_e164(phone) = cleaned
  LIMIT 1;

  IF NOT FOUND OR NOT target_user.is_active THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Account Inactive — Contact Admin.');
  END IF;

  RETURN jsonb_build_object(
    'ok', true,
    'user_id', target_user.id,
    'email', target_user.email,
    'role', target_user.role
  );
END;
$$;

-- Device-aware WhatsApp OTP verification RPC (consistent phone normalization + staff-only device lock)
CREATE OR REPLACE FUNCTION public.verify_whatsapp_otp(
  p_phone text,
  p_otp_code text,
  p_device_id text DEFAULT '',
  p_device_label text DEFAULT ''
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  cleaned text := public.normalize_phone_e164(p_phone);
  clean_device_id text := trim(COALESCE(p_device_id, ''));
  clean_device_label text := COALESCE(NULLIF(trim(COALESCE(p_device_label, '')), ''), 'Registered Device');
  otp_row record;
  target_user record;
  pending_req uuid;
BEGIN
  SELECT * INTO otp_row
  FROM public.otp_verifications
  WHERE public.normalize_phone_e164(phone) = cleaned AND verified = false
  ORDER BY created_at DESC
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'error', 'No active OTP found. Please request a new code.');
  END IF;

  IF otp_row.attempts >= 5 THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Too many failed OTP attempts. Please request a new code.');
  END IF;

  IF otp_row.expires_at < now() THEN
    RETURN jsonb_build_object('ok', false, 'error', 'OTP has expired. Please request a new code.');
  END IF;

  IF otp_row.otp_code <> trim(COALESCE(p_otp_code, '')) THEN
    UPDATE public.otp_verifications SET attempts = attempts + 1 WHERE id = otp_row.id;
    RETURN jsonb_build_object('ok', false, 'error', 'Invalid 6-digit OTP code.');
  END IF;

  SELECT id, full_name, email, role, is_active, onboarding_status, registered_device_id, registered_device_label
  INTO target_user
  FROM public.users
  WHERE public.normalize_phone_e164(phone) = cleaned
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Account not found.');
  END IF;

  IF target_user.onboarding_status = 'pending' THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Your onboarding application is pending Admin verification & approval.');
  END IF;

  IF target_user.onboarding_status = 'rejected' THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Your onboarding application was declined. Please contact HR.');
  END IF;

  IF NOT target_user.is_active THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Account Inactive — Contact Admin.');
  END IF;

  UPDATE public.otp_verifications SET verified = true WHERE id = otp_row.id;

  IF lower(COALESCE(target_user.role, '')) = 'staff' AND clean_device_id <> '' THEN
    IF target_user.registered_device_id IS NULL
       OR btrim(target_user.registered_device_id) = ''
       OR lower(btrim(target_user.registered_device_id)) IN ('null', 'undefined', 'none', 'n/a') THEN
      UPDATE public.users
      SET
        registered_device_id = clean_device_id,
        registered_device_label = left(clean_device_label, 80),
        device_status = 'approved'
      WHERE id = target_user.id;
    ELSIF btrim(target_user.registered_device_id) <> clean_device_id THEN
      SELECT id INTO pending_req
      FROM public.device_change_requests
      WHERE user_id = target_user.id
        AND requested_device_id = clean_device_id
        AND status = 'pending'
      ORDER BY created_at DESC
      LIMIT 1;

      IF pending_req IS NULL THEN
        INSERT INTO public.device_change_requests (
          user_id,
          requested_device_id,
          requested_device_label,
          status
        )
        VALUES (
          target_user.id,
          clean_device_id,
          left(clean_device_label, 80),
          'pending'
        )
        RETURNING id INTO pending_req;
      END IF;

      RETURN jsonb_build_object(
        'ok', false,
        'reason', 'device_mismatch',
        'user_id', target_user.id,
        'full_name', target_user.full_name,
        'email', target_user.email,
        'current_device_label', COALESCE(NULLIF(target_user.registered_device_label, ''), 'Registered Device'),
        'pending_request_id', pending_req,
        'message', 'Your device has changed. Admin approval is required to log in on this new device.'
      );
    END IF;
  END IF;

  RETURN jsonb_build_object(
    'ok', true,
    'user_id', target_user.id,
    'email', target_user.email,
    'role', target_user.role,
    'full_name', target_user.full_name
  );
END;
$$;

REVOKE ALL ON FUNCTION public.verify_whatsapp_otp(text, text, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.verify_whatsapp_otp(text, text, text, text) TO anon, authenticated;

-- ============================================================================
-- 8. ROW LEVEL SECURITY (RLS) POLICIES
-- ============================================================================

ALTER TABLE public.branches ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.users ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.manager_permissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.otp_verifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.attendance_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payrolls ENABLE ROW LEVEL SECURITY;

-- BRANCHES POLICIES
DROP POLICY IF EXISTS "branches_select_authenticated" ON public.branches;
CREATE POLICY "branches_select_authenticated"
  ON public.branches FOR SELECT
  TO authenticated
  USING (true);

DROP POLICY IF EXISTS "branches_insert_authorized" ON public.branches;
CREATE POLICY "branches_insert_authorized"
  ON public.branches FOR INSERT
  TO authenticated
  WITH CHECK (public.has_manager_permission('can_edit_locations'));

DROP POLICY IF EXISTS "branches_update_authorized" ON public.branches;
CREATE POLICY "branches_update_authorized"
  ON public.branches FOR UPDATE
  TO authenticated
  USING (public.has_manager_permission('can_edit_locations'))
  WITH CHECK (public.has_manager_permission('can_edit_locations'));

DROP POLICY IF EXISTS "branches_delete_admin" ON public.branches;
CREATE POLICY "branches_delete_admin"
  ON public.branches FOR DELETE
  TO authenticated
  USING (public.get_my_role() = 'admin');

-- USERS POLICIES
DROP POLICY IF EXISTS "users_select_self_or_leadership" ON public.users;
CREATE POLICY "users_select_self_or_leadership"
  ON public.users FOR SELECT
  TO authenticated
  USING (
    id = auth.uid()
    OR public.get_my_role() IN ('admin', 'manager')
  );

DROP POLICY IF EXISTS "users_insert_authorized" ON public.users;
CREATE POLICY "users_insert_authorized"
  ON public.users FOR INSERT
  TO authenticated
  WITH CHECK (
    public.get_my_role() = 'admin'
    OR (
      public.get_my_role() = 'manager'
      AND public.has_manager_permission('can_manage_staff')
      AND role = 'staff'
    )
  );

DROP POLICY IF EXISTS "users_update_authorized" ON public.users;
CREATE POLICY "users_update_authorized"
  ON public.users FOR UPDATE
  TO authenticated
  USING (
    public.get_my_role() = 'admin'
    OR (
      public.get_my_role() = 'manager'
      AND public.has_manager_permission('can_manage_staff')
      AND role <> 'admin'
    )
  )
  WITH CHECK (
    public.get_my_role() = 'admin'
    OR (
      public.get_my_role() = 'manager'
      AND public.has_manager_permission('can_manage_staff')
      AND role <> 'admin'
    )
  );

DROP POLICY IF EXISTS "users_delete_admin" ON public.users;
CREATE POLICY "users_delete_admin"
  ON public.users FOR DELETE
  TO authenticated
  USING (public.get_my_role() = 'admin');

-- MANAGER PERMISSIONS POLICIES
DROP POLICY IF EXISTS "manager_permissions_select_authenticated" ON public.manager_permissions;
CREATE POLICY "manager_permissions_select_authenticated"
  ON public.manager_permissions FOR SELECT
  TO authenticated
  USING (true);

DROP POLICY IF EXISTS "manager_permissions_update_admin" ON public.manager_permissions;
CREATE POLICY "manager_permissions_update_admin"
  ON public.manager_permissions FOR UPDATE
  TO authenticated
  USING (public.get_my_role() = 'admin')
  WITH CHECK (public.get_my_role() = 'admin');

DROP POLICY IF EXISTS "manager_permissions_insert_admin" ON public.manager_permissions;
CREATE POLICY "manager_permissions_insert_admin"
  ON public.manager_permissions FOR INSERT
  TO authenticated
  WITH CHECK (public.get_my_role() = 'admin');

-- OTP VERIFICATIONS POLICIES (Admin read-only audit; RPCs manage OTP creation/verification securely)
DROP POLICY IF EXISTS "otp_verifications_select_admin" ON public.otp_verifications;
CREATE POLICY "otp_verifications_select_admin"
  ON public.otp_verifications FOR SELECT
  TO authenticated
  USING (public.get_my_role() = 'admin');

-- ATTENDANCE LOGS POLICIES
DROP POLICY IF EXISTS "attendance_select_self_or_leadership" ON public.attendance_logs;
CREATE POLICY "attendance_select_self_or_leadership"
  ON public.attendance_logs FOR SELECT
  TO authenticated
  USING (
    user_id = auth.uid()
    OR public.get_my_role() IN ('admin', 'manager')
  );

DROP POLICY IF EXISTS "attendance_insert_self_or_authorized" ON public.attendance_logs;
CREATE POLICY "attendance_insert_self_or_authorized"
  ON public.attendance_logs FOR INSERT
  TO authenticated
  WITH CHECK (
    user_id = auth.uid()
    OR public.has_manager_permission('can_approve_attendance')
  );

DROP POLICY IF EXISTS "attendance_update_self_or_authorized" ON public.attendance_logs;
CREATE POLICY "attendance_update_self_or_authorized"
  ON public.attendance_logs FOR UPDATE
  TO authenticated
  USING (
    user_id = auth.uid()
    OR public.has_manager_permission('can_approve_attendance')
  )
  WITH CHECK (
    user_id = auth.uid()
    OR public.has_manager_permission('can_approve_attendance')
  );

DROP POLICY IF EXISTS "attendance_delete_admin" ON public.attendance_logs;
CREATE POLICY "attendance_delete_admin"
  ON public.attendance_logs FOR DELETE
  TO authenticated
  USING (public.get_my_role() = 'admin');

-- PAYROLLS POLICIES
DROP POLICY IF EXISTS "payrolls_select_self_or_authorized" ON public.payrolls;
CREATE POLICY "payrolls_select_self_or_authorized"
  ON public.payrolls FOR SELECT
  TO authenticated
  USING (
    user_id = auth.uid()
    OR public.has_manager_permission('can_view_payroll')
  );

DROP POLICY IF EXISTS "payrolls_insert_authorized" ON public.payrolls;
CREATE POLICY "payrolls_insert_authorized"
  ON public.payrolls FOR INSERT
  TO authenticated
  WITH CHECK (public.has_manager_permission('can_generate_payroll'));

DROP POLICY IF EXISTS "payrolls_update_authorized" ON public.payrolls;
CREATE POLICY "payrolls_update_authorized"
  ON public.payrolls FOR UPDATE
  TO authenticated
  USING (public.has_manager_permission('can_generate_payroll'))
  WITH CHECK (public.has_manager_permission('can_generate_payroll'));

DROP POLICY IF EXISTS "payrolls_delete_admin" ON public.payrolls;
CREATE POLICY "payrolls_delete_admin"
  ON public.payrolls FOR DELETE
  TO authenticated
  USING (public.get_my_role() = 'admin');

-- ============================================================================
-- 9. STORAGE BUCKET SETUP ('attendance-selfies')
-- ============================================================================
INSERT INTO storage.buckets (id, name, public)
VALUES ('attendance-selfies', 'attendance-selfies', true)
ON CONFLICT (id) DO UPDATE SET public = true;

DROP POLICY IF EXISTS "selfies_public_read" ON storage.objects;
CREATE POLICY "selfies_public_read"
  ON storage.objects FOR SELECT
  TO public
  USING (bucket_id = 'attendance-selfies');

DROP POLICY IF EXISTS "selfies_authenticated_upload" ON storage.objects;
CREATE POLICY "selfies_authenticated_upload"
  ON storage.objects FOR INSERT
  TO authenticated
  WITH CHECK (
    bucket_id = 'attendance-selfies'
    AND (storage.foldername(name))[1] = auth.uid()::text
  );

DROP POLICY IF EXISTS "selfies_authenticated_update" ON storage.objects;
CREATE POLICY "selfies_authenticated_update"
  ON storage.objects FOR UPDATE
  TO authenticated
  USING (
    bucket_id = 'attendance-selfies'
    AND (storage.foldername(name))[1] = auth.uid()::text
  );

-- ============================================================================
-- 10. CREATE YOUR FIRST ADMIN USER (Run once after setting email/phone/password)
-- ============================================================================
DO $$
DECLARE
  new_admin_id uuid := gen_random_uuid();
  admin_email text := 'admin@company.com';
  admin_phone text := '+919876543210';
  admin_password text := 'Admin@123456';
  default_branch_id uuid;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.branches) THEN
    INSERT INTO public.branches (name, address, latitude, longitude, radius_meters)
    VALUES ('Headquarters Outlet', 'SG Highway, Ahmedabad', 23.0225, 72.5714, 150)
    RETURNING id INTO default_branch_id;
  ELSE
    SELECT id INTO default_branch_id FROM public.branches LIMIT 1;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM auth.users WHERE email = admin_email) THEN
    INSERT INTO auth.users (
      instance_id,
      id,
      aud,
      role,
      email,
      phone,
      encrypted_password,
      email_confirmed_at,
      phone_confirmed_at,
      raw_app_meta_data,
      raw_user_meta_data,
      created_at,
      updated_at,
      confirmation_token,
      email_change,
      email_change_token_new,
      recovery_token
    )
    VALUES (
      '00000000-0000-0000-0000-000000000000',
      new_admin_id,
      'authenticated',
      'authenticated',
      admin_email,
      admin_phone,
      crypt(admin_password, gen_salt('bf')),
      now(),
      now(),
      '{"provider":"email","providers":["email","phone"]}',
      '{"full_name":"System Administrator","role":"admin"}',
      now(),
      now(),
      '',
      '',
      '',
      ''
    );

    INSERT INTO auth.identities (
      id,
      user_id,
      identity_data,
      provider,
      provider_id,
      last_sign_in_at,
      created_at,
      updated_at
    )
    VALUES (
      gen_random_uuid(),
      new_admin_id,
      jsonb_build_object('sub', new_admin_id::text, 'email', admin_email),
      'email',
      new_admin_id::text,
      now(),
      now(),
      now()
    );

    INSERT INTO public.users (
      id,
      full_name,
      email,
      phone,
      role,
      branch_id,
      base_salary,
      salary_type,
      attendance_mode,
      is_active
    )
    VALUES (
      new_admin_id,
      'System Administrator',
      admin_email,
      admin_phone,
      'admin',
      default_branch_id,
      75000,
      'monthly',
      'both',
      true
    );
  END IF;
END $$;

-- ============================================================================
-- 11. STAFF SHIFTS, LEAVE BALANCES, LEAVE REQUESTS & ANNOUNCEMENTS
-- ============================================================================

-- 11A. STAFF SHIFTS TABLE (Supports multiple / split shifts per employee per day)
CREATE TABLE IF NOT EXISTS public.staff_shifts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  branch_id uuid REFERENCES public.branches(id) ON DELETE SET NULL,
  shift_name text NOT NULL DEFAULT 'General Day Shift',
  shift_date date NOT NULL,
  start_time text NOT NULL DEFAULT '09:00',
  end_time text NOT NULL DEFAULT '18:00',
  duration_minutes int4 NOT NULL DEFAULT 540 CHECK (duration_minutes > 0),
  shift_order int4 NOT NULL DEFAULT 1 CHECK (shift_order >= 1),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_staff_shifts_user_date
  ON public.staff_shifts (user_id, shift_date ASC, start_time ASC);

-- 11B. LEAVE BALANCES TABLE (1:1 per user, auto-provisioned via trigger)
CREATE TABLE IF NOT EXISTS public.leave_balances (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid UNIQUE NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  casual_total int4 NOT NULL DEFAULT 6 CHECK (casual_total >= 0),
  paid_total int4 NOT NULL DEFAULT 12 CHECK (paid_total >= 0),
  sick_total int4 NOT NULL DEFAULT 6 CHECK (sick_total >= 0),
  unpaid_used int4 NOT NULL DEFAULT 0 CHECK (unpaid_used >= 0),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE OR REPLACE FUNCTION public.create_default_leave_balance()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.leave_balances (user_id, casual_total, paid_total, sick_total, unpaid_used)
  VALUES (NEW.id, 6, 12, 6, 0)
  ON CONFLICT (user_id) DO NOTHING;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_create_default_leave_balance ON public.users;
CREATE TRIGGER trg_create_default_leave_balance
  AFTER INSERT ON public.users
  FOR EACH ROW
  EXECUTE FUNCTION public.create_default_leave_balance();

-- Backfill leave balances for any pre-existing users
INSERT INTO public.leave_balances (user_id, casual_total, paid_total, sick_total, unpaid_used)
SELECT id, 6, 12, 6, 0 FROM public.users
ON CONFLICT (user_id) DO NOTHING;

-- 11C. LEAVE REQUESTS TABLE
CREATE TABLE IF NOT EXISTS public.leave_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  leave_type text NOT NULL CHECK (leave_type IN ('casual', 'paid', 'sick', 'unpaid')),
  start_date date NOT NULL,
  end_date date NOT NULL,
  days_count int4 NOT NULL CHECK (days_count > 0),
  reason text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (end_date >= start_date)
);

CREATE INDEX IF NOT EXISTS idx_leave_requests_user_created
  ON public.leave_requests (user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_leave_requests_status
  ON public.leave_requests (status, created_at DESC);

-- 11D. ANNOUNCEMENTS & HOLIDAYS TABLE
CREATE TABLE IF NOT EXISTS public.announcements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title text NOT NULL,
  message text NOT NULL DEFAULT '',
  category text NOT NULL DEFAULT 'notice' CHECK (category IN ('holiday', 'notice')),
  event_date date,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_announcements_created
  ON public.announcements (created_at DESC);

-- ============================================================================
-- 12. RLS POLICIES FOR SHIFTS, LEAVES & ANNOUNCEMENTS
-- ============================================================================

ALTER TABLE public.staff_shifts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.leave_balances ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.leave_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.announcements ENABLE ROW LEVEL SECURITY;

-- STAFF SHIFTS POLICIES
DROP POLICY IF EXISTS "staff_shifts_select_self_or_leadership" ON public.staff_shifts;
CREATE POLICY "staff_shifts_select_self_or_leadership"
  ON public.staff_shifts FOR SELECT
  TO authenticated
  USING (
    user_id = auth.uid()
    OR public.get_my_role() IN ('admin', 'manager')
  );

DROP POLICY IF EXISTS "staff_shifts_insert_authorized" ON public.staff_shifts;
CREATE POLICY "staff_shifts_insert_authorized"
  ON public.staff_shifts FOR INSERT
  TO authenticated
  WITH CHECK (
    public.get_my_role() = 'admin'
    OR public.has_manager_permission('can_manage_staff')
  );

DROP POLICY IF EXISTS "staff_shifts_update_authorized" ON public.staff_shifts;
CREATE POLICY "staff_shifts_update_authorized"
  ON public.staff_shifts FOR UPDATE
  TO authenticated
  USING (
    public.get_my_role() = 'admin'
    OR public.has_manager_permission('can_manage_staff')
  )
  WITH CHECK (
    public.get_my_role() = 'admin'
    OR public.has_manager_permission('can_manage_staff')
  );

DROP POLICY IF EXISTS "staff_shifts_delete_authorized" ON public.staff_shifts;
CREATE POLICY "staff_shifts_delete_authorized"
  ON public.staff_shifts FOR DELETE
  TO authenticated
  USING (
    public.get_my_role() = 'admin'
    OR public.has_manager_permission('can_manage_staff')
  );

-- LEAVE BALANCES POLICIES
DROP POLICY IF EXISTS "leave_balances_select_self_or_leadership" ON public.leave_balances;
CREATE POLICY "leave_balances_select_self_or_leadership"
  ON public.leave_balances FOR SELECT
  TO authenticated
  USING (
    user_id = auth.uid()
    OR public.get_my_role() IN ('admin', 'manager')
  );

DROP POLICY IF EXISTS "leave_balances_insert_authorized" ON public.leave_balances;
CREATE POLICY "leave_balances_insert_authorized"
  ON public.leave_balances FOR INSERT
  TO authenticated
  WITH CHECK (
    public.get_my_role() = 'admin'
    OR public.has_manager_permission('can_manage_staff')
  );

DROP POLICY IF EXISTS "leave_balances_update_authorized" ON public.leave_balances;
CREATE POLICY "leave_balances_update_authorized"
  ON public.leave_balances FOR UPDATE
  TO authenticated
  USING (
    public.get_my_role() = 'admin'
    OR public.has_manager_permission('can_manage_staff')
  )
  WITH CHECK (
    public.get_my_role() = 'admin'
    OR public.has_manager_permission('can_manage_staff')
  );

-- LEAVE REQUESTS POLICIES
DROP POLICY IF EXISTS "leave_requests_select_self_or_leadership" ON public.leave_requests;
CREATE POLICY "leave_requests_select_self_or_leadership"
  ON public.leave_requests FOR SELECT
  TO authenticated
  USING (
    user_id = auth.uid()
    OR public.get_my_role() IN ('admin', 'manager')
  );

DROP POLICY IF EXISTS "leave_requests_insert_self" ON public.leave_requests;
CREATE POLICY "leave_requests_insert_self"
  ON public.leave_requests FOR INSERT
  TO authenticated
  WITH CHECK (
    user_id = auth.uid()
    AND status = 'pending'
  );

DROP POLICY IF EXISTS "leave_requests_update_authorized" ON public.leave_requests;
CREATE POLICY "leave_requests_update_authorized"
  ON public.leave_requests FOR UPDATE
  TO authenticated
  USING (
    public.get_my_role() = 'admin'
    OR public.has_manager_permission('can_approve_attendance')
    OR public.has_manager_permission('can_manage_staff')
  )
  WITH CHECK (
    public.get_my_role() = 'admin'
    OR public.has_manager_permission('can_approve_attendance')
    OR public.has_manager_permission('can_manage_staff')
  );

DROP POLICY IF EXISTS "leave_requests_delete_self_pending_or_admin" ON public.leave_requests;
CREATE POLICY "leave_requests_delete_self_pending_or_admin"
  ON public.leave_requests FOR DELETE
  TO authenticated
  USING (
    (user_id = auth.uid() AND status = 'pending')
    OR public.get_my_role() = 'admin'
  );

-- ANNOUNCEMENTS POLICIES
DROP POLICY IF EXISTS "announcements_select_authenticated" ON public.announcements;
CREATE POLICY "announcements_select_authenticated"
  ON public.announcements FOR SELECT
  TO authenticated
  USING (true);

DROP POLICY IF EXISTS "announcements_insert_authorized" ON public.announcements;
CREATE POLICY "announcements_insert_authorized"
  ON public.announcements FOR INSERT
  TO authenticated
  WITH CHECK (
    public.get_my_role() = 'admin'
    OR public.has_manager_permission('can_manage_staff')
  );

DROP POLICY IF EXISTS "announcements_update_authorized" ON public.announcements;
CREATE POLICY "announcements_update_authorized"
  ON public.announcements FOR UPDATE
  TO authenticated
  USING (
    public.get_my_role() = 'admin'
    OR public.has_manager_permission('can_manage_staff')
  )
  WITH CHECK (
    public.get_my_role() = 'admin'
    OR public.has_manager_permission('can_manage_staff')
  );

DROP POLICY IF EXISTS "announcements_delete_authorized" ON public.announcements;
CREATE POLICY "announcements_delete_authorized"
  ON public.announcements FOR DELETE
  TO authenticated
  USING (
    public.get_my_role() = 'admin'
    OR public.has_manager_permission('can_manage_staff')
  );

-- ============================================================================
-- 13. MULTI-TENANT SAAS ARCHITECTURE (ORGANIZATIONS + STRICT TENANT RLS)
-- ============================================================================

-- 13A. ORGANIZATIONS / WORKSPACES TABLE
CREATE TABLE IF NOT EXISTS public.organizations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL DEFAULT 'Tulsi Green Workspace',
  logo_url text,
  subscription_plan text NOT NULL DEFAULT 'trial' CHECK (subscription_plan IN ('trial', 'starter', 'pro')),
  staff_limit int4 NOT NULL DEFAULT 25 CHECK (staff_limit > 0),
  created_at timestamptz NOT NULL DEFAULT now()
);

-- 13B. ADD BACKWARD-COMPATIBLE organization_id COLUMNS TO ALL TENANT TABLES
ALTER TABLE public.users ADD COLUMN IF NOT EXISTS organization_id uuid REFERENCES public.organizations(id) ON DELETE CASCADE;
ALTER TABLE public.branches ADD COLUMN IF NOT EXISTS organization_id uuid REFERENCES public.organizations(id) ON DELETE CASCADE;
ALTER TABLE public.attendance_logs ADD COLUMN IF NOT EXISTS organization_id uuid REFERENCES public.organizations(id) ON DELETE CASCADE;
ALTER TABLE public.staff_shifts ADD COLUMN IF NOT EXISTS organization_id uuid REFERENCES public.organizations(id) ON DELETE CASCADE;
ALTER TABLE public.leave_requests ADD COLUMN IF NOT EXISTS organization_id uuid REFERENCES public.organizations(id) ON DELETE CASCADE;
ALTER TABLE public.leave_balances ADD COLUMN IF NOT EXISTS organization_id uuid REFERENCES public.organizations(id) ON DELETE CASCADE;
ALTER TABLE public.announcements ADD COLUMN IF NOT EXISTS organization_id uuid REFERENCES public.organizations(id) ON DELETE CASCADE;
ALTER TABLE public.payrolls ADD COLUMN IF NOT EXISTS organization_id uuid REFERENCES public.organizations(id) ON DELETE CASCADE;

CREATE INDEX IF NOT EXISTS idx_users_org ON public.users (organization_id);
CREATE INDEX IF NOT EXISTS idx_branches_org ON public.branches (organization_id);
CREATE INDEX IF NOT EXISTS idx_attendance_logs_org ON public.attendance_logs (organization_id, date DESC);
CREATE INDEX IF NOT EXISTS idx_staff_shifts_org ON public.staff_shifts (organization_id, shift_date ASC);
CREATE INDEX IF NOT EXISTS idx_leave_requests_org ON public.leave_requests (organization_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_announcements_org ON public.announcements (organization_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_payrolls_org ON public.payrolls (organization_id, month_year DESC);

-- 13C. SEED DEFAULT ORGANIZATION & BACKFILL EXISTING ROWS SAFELY
DO $$
DECLARE
  default_org_id uuid;
BEGIN
  SELECT id INTO default_org_id FROM public.organizations ORDER BY created_at ASC LIMIT 1;
  IF default_org_id IS NULL THEN
    INSERT INTO public.organizations (name, subscription_plan, staff_limit)
    VALUES ('Tulsi Green Enterprises', 'pro', 50)
    RETURNING id INTO default_org_id;
  END IF;

  UPDATE public.users SET organization_id = default_org_id WHERE organization_id IS NULL;
  UPDATE public.branches SET organization_id = default_org_id WHERE organization_id IS NULL;
  UPDATE public.attendance_logs SET organization_id = default_org_id WHERE organization_id IS NULL;
  UPDATE public.staff_shifts SET organization_id = default_org_id WHERE organization_id IS NULL;
  UPDATE public.leave_requests SET organization_id = default_org_id WHERE organization_id IS NULL;
  UPDATE public.leave_balances SET organization_id = default_org_id WHERE organization_id IS NULL;
  UPDATE public.announcements SET organization_id = default_org_id WHERE organization_id IS NULL;
  UPDATE public.payrolls SET organization_id = default_org_id WHERE organization_id IS NULL;
END $$;

-- 13D. HELPER FUNCTION TO RESOLVE CALLER'S ORGANIZATION
CREATE OR REPLACE FUNCTION public.get_my_org_id()
RETURNS uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT organization_id FROM public.users WHERE id = auth.uid();
$$;

-- 13E. AUTOMATIC TENANT ASSIGNMENT TRIGGER ON INSERT (PREVENTS CROSS-TENANT SPOOFING)
CREATE OR REPLACE FUNCTION public.assign_caller_organization_id()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  caller_org uuid;
BEGIN
  caller_org := public.get_my_org_id();
  IF caller_org IS NOT NULL THEN
    NEW.organization_id := caller_org;
  ELSIF NEW.organization_id IS NULL THEN
    SELECT id INTO NEW.organization_id FROM public.organizations ORDER BY created_at ASC LIMIT 1;
  END IF;
  RETURN NEW;
END;
$$;

-- Update default leave balance trigger to propagate user's organization_id
CREATE OR REPLACE FUNCTION public.create_default_leave_balance()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.leave_balances (user_id, organization_id, casual_total, paid_total, sick_total, unpaid_used)
  VALUES (NEW.id, NEW.organization_id, 6, 12, 6, 0)
  ON CONFLICT (user_id) DO NOTHING;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_assign_org_users ON public.users;
CREATE TRIGGER trg_assign_org_users BEFORE INSERT ON public.users
  FOR EACH ROW EXECUTE FUNCTION public.assign_caller_organization_id();

DROP TRIGGER IF EXISTS trg_assign_org_branches ON public.branches;
CREATE TRIGGER trg_assign_org_branches BEFORE INSERT ON public.branches
  FOR EACH ROW EXECUTE FUNCTION public.assign_caller_organization_id();

DROP TRIGGER IF EXISTS trg_assign_org_attendance ON public.attendance_logs;
CREATE TRIGGER trg_assign_org_attendance BEFORE INSERT ON public.attendance_logs
  FOR EACH ROW EXECUTE FUNCTION public.assign_caller_organization_id();

DROP TRIGGER IF EXISTS trg_assign_org_shifts ON public.staff_shifts;
CREATE TRIGGER trg_assign_org_shifts BEFORE INSERT ON public.staff_shifts
  FOR EACH ROW EXECUTE FUNCTION public.assign_caller_organization_id();

DROP TRIGGER IF EXISTS trg_assign_org_leave_requests ON public.leave_requests;
CREATE TRIGGER trg_assign_org_leave_requests BEFORE INSERT ON public.leave_requests
  FOR EACH ROW EXECUTE FUNCTION public.assign_caller_organization_id();

DROP TRIGGER IF EXISTS trg_assign_org_leave_balances ON public.leave_balances;
CREATE TRIGGER trg_assign_org_leave_balances BEFORE INSERT ON public.leave_balances
  FOR EACH ROW EXECUTE FUNCTION public.assign_caller_organization_id();

DROP TRIGGER IF EXISTS trg_assign_org_announcements ON public.announcements;
CREATE TRIGGER trg_assign_org_announcements BEFORE INSERT ON public.announcements
  FOR EACH ROW EXECUTE FUNCTION public.assign_caller_organization_id();

DROP TRIGGER IF EXISTS trg_assign_org_payrolls ON public.payrolls;
CREATE TRIGGER trg_assign_org_payrolls BEFORE INSERT ON public.payrolls
  FOR EACH ROW EXECUTE FUNCTION public.assign_caller_organization_id();

-- 13F. STRICT TENANT-ISOLATED RLS POLICIES ACROSS ALL TABLES
ALTER TABLE public.organizations ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "organizations_select_own" ON public.organizations;
CREATE POLICY "organizations_select_own"
  ON public.organizations FOR SELECT
  TO authenticated
  USING (id = public.get_my_org_id());

DROP POLICY IF EXISTS "organizations_update_admin_own" ON public.organizations;
CREATE POLICY "organizations_update_admin_own"
  ON public.organizations FOR UPDATE
  TO authenticated
  USING (id = public.get_my_org_id() AND public.get_my_role() = 'admin')
  WITH CHECK (id = public.get_my_org_id() AND public.get_my_role() = 'admin');

-- Re-scope BRANCHES policies by organization_id
DROP POLICY IF EXISTS "branches_select_authenticated" ON public.branches;
CREATE POLICY "branches_select_authenticated"
  ON public.branches FOR SELECT
  TO authenticated
  USING (organization_id = public.get_my_org_id());

DROP POLICY IF EXISTS "branches_insert_authorized" ON public.branches;
CREATE POLICY "branches_insert_authorized"
  ON public.branches FOR INSERT
  TO authenticated
  WITH CHECK (
    organization_id = public.get_my_org_id()
    AND public.has_manager_permission('can_edit_locations')
  );

DROP POLICY IF EXISTS "branches_update_authorized" ON public.branches;
CREATE POLICY "branches_update_authorized"
  ON public.branches FOR UPDATE
  TO authenticated
  USING (
    organization_id = public.get_my_org_id()
    AND public.has_manager_permission('can_edit_locations')
  )
  WITH CHECK (
    organization_id = public.get_my_org_id()
    AND public.has_manager_permission('can_edit_locations')
  );

DROP POLICY IF EXISTS "branches_delete_admin" ON public.branches;
CREATE POLICY "branches_delete_admin"
  ON public.branches FOR DELETE
  TO authenticated
  USING (
    organization_id = public.get_my_org_id()
    AND public.get_my_role() = 'admin'
  );

-- Re-scope USERS policies by organization_id
DROP POLICY IF EXISTS "users_select_self_or_leadership" ON public.users;
CREATE POLICY "users_select_self_or_leadership"
  ON public.users FOR SELECT
  TO authenticated
  USING (
    id = auth.uid()
    OR (
      organization_id = public.get_my_org_id()
      AND public.get_my_role() IN ('admin', 'manager')
    )
  );

DROP POLICY IF EXISTS "users_insert_authorized" ON public.users;
CREATE POLICY "users_insert_authorized"
  ON public.users FOR INSERT
  TO authenticated
  WITH CHECK (
    organization_id = public.get_my_org_id()
    AND (
      public.get_my_role() = 'admin'
      OR (
        public.get_my_role() = 'manager'
        AND public.has_manager_permission('can_manage_staff')
        AND role = 'staff'
      )
    )
  );

DROP POLICY IF EXISTS "users_update_authorized" ON public.users;
CREATE POLICY "users_update_authorized"
  ON public.users FOR UPDATE
  TO authenticated
  USING (
    organization_id = public.get_my_org_id()
    AND (
      public.get_my_role() = 'admin'
      OR (
        public.get_my_role() = 'manager'
        AND public.has_manager_permission('can_manage_staff')
        AND role <> 'admin'
      )
    )
  )
  WITH CHECK (
    organization_id = public.get_my_org_id()
    AND (
      public.get_my_role() = 'admin'
      OR (
        public.get_my_role() = 'manager'
        AND public.has_manager_permission('can_manage_staff')
        AND role <> 'admin'
      )
    )
  );

DROP POLICY IF EXISTS "users_delete_admin" ON public.users;
CREATE POLICY "users_delete_admin"
  ON public.users FOR DELETE
  TO authenticated
  USING (
    organization_id = public.get_my_org_id()
    AND public.get_my_role() = 'admin'
  );

-- Re-scope ATTENDANCE LOGS policies by organization_id
DROP POLICY IF EXISTS "attendance_select_self_or_leadership" ON public.attendance_logs;
CREATE POLICY "attendance_select_self_or_leadership"
  ON public.attendance_logs FOR SELECT
  TO authenticated
  USING (
    organization_id = public.get_my_org_id()
    AND (user_id = auth.uid() OR public.get_my_role() IN ('admin', 'manager'))
  );

DROP POLICY IF EXISTS "attendance_insert_self_or_authorized" ON public.attendance_logs;
CREATE POLICY "attendance_insert_self_or_authorized"
  ON public.attendance_logs FOR INSERT
  TO authenticated
  WITH CHECK (
    organization_id = public.get_my_org_id()
    AND (user_id = auth.uid() OR public.has_manager_permission('can_approve_attendance'))
  );

DROP POLICY IF EXISTS "attendance_update_self_or_authorized" ON public.attendance_logs;
CREATE POLICY "attendance_update_self_or_authorized"
  ON public.attendance_logs FOR UPDATE
  TO authenticated
  USING (
    organization_id = public.get_my_org_id()
    AND (user_id = auth.uid() OR public.has_manager_permission('can_approve_attendance'))
  )
  WITH CHECK (
    organization_id = public.get_my_org_id()
    AND (user_id = auth.uid() OR public.has_manager_permission('can_approve_attendance'))
  );

DROP POLICY IF EXISTS "attendance_delete_admin" ON public.attendance_logs;
CREATE POLICY "attendance_delete_admin"
  ON public.attendance_logs FOR DELETE
  TO authenticated
  USING (
    organization_id = public.get_my_org_id()
    AND public.get_my_role() = 'admin'
  );

-- Re-scope PAYROLLS policies by organization_id
DROP POLICY IF EXISTS "payrolls_select_self_or_authorized" ON public.payrolls;
CREATE POLICY "payrolls_select_self_or_authorized"
  ON public.payrolls FOR SELECT
  TO authenticated
  USING (
    organization_id = public.get_my_org_id()
    AND (user_id = auth.uid() OR public.has_manager_permission('can_view_payroll'))
  );

DROP POLICY IF EXISTS "payrolls_insert_authorized" ON public.payrolls;
CREATE POLICY "payrolls_insert_authorized"
  ON public.payrolls FOR INSERT
  TO authenticated
  WITH CHECK (
    organization_id = public.get_my_org_id()
    AND public.has_manager_permission('can_generate_payroll')
  );

DROP POLICY IF EXISTS "payrolls_update_authorized" ON public.payrolls;
CREATE POLICY "payrolls_update_authorized"
  ON public.payrolls FOR UPDATE
  TO authenticated
  USING (
    organization_id = public.get_my_org_id()
    AND public.has_manager_permission('can_generate_payroll')
  )
  WITH CHECK (
    organization_id = public.get_my_org_id()
    AND public.has_manager_permission('can_generate_payroll')
  );

DROP POLICY IF EXISTS "payrolls_delete_admin" ON public.payrolls;
CREATE POLICY "payrolls_delete_admin"
  ON public.payrolls FOR DELETE
  TO authenticated
  USING (
    organization_id = public.get_my_org_id()
    AND public.get_my_role() = 'admin'
  );

-- Re-scope STAFF SHIFTS policies by organization_id
DROP POLICY IF EXISTS "staff_shifts_select_self_or_leadership" ON public.staff_shifts;
CREATE POLICY "staff_shifts_select_self_or_leadership"
  ON public.staff_shifts FOR SELECT
  TO authenticated
  USING (
    organization_id = public.get_my_org_id()
    AND (user_id = auth.uid() OR public.get_my_role() IN ('admin', 'manager'))
  );

DROP POLICY IF EXISTS "staff_shifts_insert_authorized" ON public.staff_shifts;
CREATE POLICY "staff_shifts_insert_authorized"
  ON public.staff_shifts FOR INSERT
  TO authenticated
  WITH CHECK (
    organization_id = public.get_my_org_id()
    AND (public.get_my_role() = 'admin' OR public.has_manager_permission('can_manage_staff'))
  );

DROP POLICY IF EXISTS "staff_shifts_update_authorized" ON public.staff_shifts;
CREATE POLICY "staff_shifts_update_authorized"
  ON public.staff_shifts FOR UPDATE
  TO authenticated
  USING (
    organization_id = public.get_my_org_id()
    AND (public.get_my_role() = 'admin' OR public.has_manager_permission('can_manage_staff'))
  )
  WITH CHECK (
    organization_id = public.get_my_org_id()
    AND (public.get_my_role() = 'admin' OR public.has_manager_permission('can_manage_staff'))
  );

DROP POLICY IF EXISTS "staff_shifts_delete_authorized" ON public.staff_shifts;
CREATE POLICY "staff_shifts_delete_authorized"
  ON public.staff_shifts FOR DELETE
  TO authenticated
  USING (
    organization_id = public.get_my_org_id()
    AND (public.get_my_role() = 'admin' OR public.has_manager_permission('can_manage_staff'))
  );

-- Re-scope LEAVE BALANCES policies by organization_id
DROP POLICY IF EXISTS "leave_balances_select_self_or_leadership" ON public.leave_balances;
CREATE POLICY "leave_balances_select_self_or_leadership"
  ON public.leave_balances FOR SELECT
  TO authenticated
  USING (
    organization_id = public.get_my_org_id()
    AND (user_id = auth.uid() OR public.get_my_role() IN ('admin', 'manager'))
  );

DROP POLICY IF EXISTS "leave_balances_insert_authorized" ON public.leave_balances;
CREATE POLICY "leave_balances_insert_authorized"
  ON public.leave_balances FOR INSERT
  TO authenticated
  WITH CHECK (
    organization_id = public.get_my_org_id()
    AND (public.get_my_role() = 'admin' OR public.has_manager_permission('can_manage_staff'))
  );

DROP POLICY IF EXISTS "leave_balances_update_authorized" ON public.leave_balances;
CREATE POLICY "leave_balances_update_authorized"
  ON public.leave_balances FOR UPDATE
  TO authenticated
  USING (
    organization_id = public.get_my_org_id()
    AND (public.get_my_role() = 'admin' OR public.has_manager_permission('can_manage_staff'))
  )
  WITH CHECK (
    organization_id = public.get_my_org_id()
    AND (public.get_my_role() = 'admin' OR public.has_manager_permission('can_manage_staff'))
  );

-- Re-scope LEAVE REQUESTS policies by organization_id
DROP POLICY IF EXISTS "leave_requests_select_self_or_leadership" ON public.leave_requests;
CREATE POLICY "leave_requests_select_self_or_leadership"
  ON public.leave_requests FOR SELECT
  TO authenticated
  USING (
    organization_id = public.get_my_org_id()
    AND (user_id = auth.uid() OR public.get_my_role() IN ('admin', 'manager'))
  );

DROP POLICY IF EXISTS "leave_requests_insert_self" ON public.leave_requests;
CREATE POLICY "leave_requests_insert_self"
  ON public.leave_requests FOR INSERT
  TO authenticated
  WITH CHECK (
    organization_id = public.get_my_org_id()
    AND user_id = auth.uid()
    AND status = 'pending'
  );

DROP POLICY IF EXISTS "leave_requests_update_authorized" ON public.leave_requests;
CREATE POLICY "leave_requests_update_authorized"
  ON public.leave_requests FOR UPDATE
  TO authenticated
  USING (
    organization_id = public.get_my_org_id()
    AND (
      public.get_my_role() = 'admin'
      OR public.has_manager_permission('can_approve_attendance')
      OR public.has_manager_permission('can_manage_staff')
    )
  )
  WITH CHECK (
    organization_id = public.get_my_org_id()
    AND (
      public.get_my_role() = 'admin'
      OR public.has_manager_permission('can_approve_attendance')
      OR public.has_manager_permission('can_manage_staff')
    )
  );

DROP POLICY IF EXISTS "leave_requests_delete_self_pending_or_admin" ON public.leave_requests;
CREATE POLICY "leave_requests_delete_self_pending_or_admin"
  ON public.leave_requests FOR DELETE
  TO authenticated
  USING (
    organization_id = public.get_my_org_id()
    AND ((user_id = auth.uid() AND status = 'pending') OR public.get_my_role() = 'admin')
  );

-- Re-scope ANNOUNCEMENTS policies by organization_id
DROP POLICY IF EXISTS "announcements_select_authenticated" ON public.announcements;
CREATE POLICY "announcements_select_authenticated"
  ON public.announcements FOR SELECT
  TO authenticated
  USING (organization_id = public.get_my_org_id());

DROP POLICY IF EXISTS "announcements_insert_authorized" ON public.announcements;
CREATE POLICY "announcements_insert_authorized"
  ON public.announcements FOR INSERT
  TO authenticated
  WITH CHECK (
    organization_id = public.get_my_org_id()
    AND (public.get_my_role() = 'admin' OR public.has_manager_permission('can_manage_staff'))
  );

DROP POLICY IF EXISTS "announcements_update_authorized" ON public.announcements;
CREATE POLICY "announcements_update_authorized"
  ON public.announcements FOR UPDATE
  TO authenticated
  USING (
    organization_id = public.get_my_org_id()
    AND (public.get_my_role() = 'admin' OR public.has_manager_permission('can_manage_staff'))
  )
  WITH CHECK (
    organization_id = public.get_my_org_id()
    AND (public.get_my_role() = 'admin' OR public.has_manager_permission('can_manage_staff'))
  );

DROP POLICY IF EXISTS "announcements_delete_authorized" ON public.announcements;
CREATE POLICY "announcements_delete_authorized"
  ON public.announcements FOR DELETE
  TO authenticated
  USING (
    organization_id = public.get_my_org_id()
    AND (public.get_my_role() = 'admin' OR public.has_manager_permission('can_manage_staff'))
  );

-- ============================================================================
-- 14. APP SETTINGS (ADMIN MASTER LEAVES TOGGLE) & ADMIN GRANT LEAVE RLS
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.app_settings (
  id int4 PRIMARY KEY,
  leaves_enabled boolean NOT NULL DEFAULT true,
  updated_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO public.app_settings (id, leaves_enabled)
VALUES (1, true)
ON CONFLICT (id) DO NOTHING;

ALTER TABLE public.app_settings ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "app_settings_select_authenticated" ON public.app_settings;
CREATE POLICY "app_settings_select_authenticated"
  ON public.app_settings FOR SELECT
  TO authenticated
  USING (true);

DROP POLICY IF EXISTS "app_settings_insert_admin" ON public.app_settings;
CREATE POLICY "app_settings_insert_admin"
  ON public.app_settings FOR INSERT
  TO authenticated
  WITH CHECK (public.get_my_role() = 'admin');

DROP POLICY IF EXISTS "app_settings_update_admin" ON public.app_settings;
CREATE POLICY "app_settings_update_admin"
  ON public.app_settings FOR UPDATE
  TO authenticated
  USING (public.get_my_role() = 'admin')
  WITH CHECK (public.get_my_role() = 'admin');

-- Allow Admin & authorized Managers to grant/log leave directly for staff in their organization
DROP POLICY IF EXISTS "leave_requests_insert_self" ON public.leave_requests;
DROP POLICY IF EXISTS "leave_requests_insert_self_or_authorized" ON public.leave_requests;
CREATE POLICY "leave_requests_insert_self_or_authorized"
  ON public.leave_requests FOR INSERT
  TO authenticated
  WITH CHECK (
    organization_id = public.get_my_org_id()
    AND (
      (user_id = auth.uid() AND status = 'pending')
      OR public.get_my_role() = 'admin'
      OR public.has_manager_permission('can_approve_attendance')
      OR public.has_manager_permission('can_manage_staff')
    )
  );

-- Enable Realtime broadcasts for app_settings so toggling Leaves updates Staff apps immediately
DO $$
BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.app_settings;
EXCEPTION WHEN OTHERS THEN
  NULL;
END $$;

-- ============================================================================
-- 15. SHIFT TEMPLATES & MULTI / SPLIT-SHIFT ROSTER ENGINE
-- ============================================================================

-- 15A. REUSABLE SHIFT TEMPLATES TABLE
CREATE TABLE IF NOT EXISTS public.shift_templates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid REFERENCES public.organizations(id) ON DELETE CASCADE,
  name text NOT NULL,
  start_time text NOT NULL,
  end_time text NOT NULL,
  duration_minutes int4 NOT NULL CHECK (duration_minutes > 0),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_shift_templates_org_start
  ON public.shift_templates (organization_id, start_time ASC);

DROP TRIGGER IF EXISTS trg_assign_org_shift_templates ON public.shift_templates;
CREATE TRIGGER trg_assign_org_shift_templates BEFORE INSERT ON public.shift_templates
  FOR EACH ROW EXECUTE FUNCTION public.assign_caller_organization_id();

ALTER TABLE public.shift_templates ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "shift_templates_select_org" ON public.shift_templates;
CREATE POLICY "shift_templates_select_org"
  ON public.shift_templates FOR SELECT
  TO authenticated
  USING (organization_id = public.get_my_org_id());

DROP POLICY IF EXISTS "shift_templates_insert_authorized" ON public.shift_templates;
CREATE POLICY "shift_templates_insert_authorized"
  ON public.shift_templates FOR INSERT
  TO authenticated
  WITH CHECK (
    organization_id = public.get_my_org_id()
    AND (public.get_my_role() = 'admin' OR public.has_manager_permission('can_manage_staff'))
  );

DROP POLICY IF EXISTS "shift_templates_update_authorized" ON public.shift_templates;
CREATE POLICY "shift_templates_update_authorized"
  ON public.shift_templates FOR UPDATE
  TO authenticated
  USING (
    organization_id = public.get_my_org_id()
    AND (public.get_my_role() = 'admin' OR public.has_manager_permission('can_manage_staff'))
  )
  WITH CHECK (
    organization_id = public.get_my_org_id()
    AND (public.get_my_role() = 'admin' OR public.has_manager_permission('can_manage_staff'))
  );

DROP POLICY IF EXISTS "shift_templates_delete_authorized" ON public.shift_templates;
CREATE POLICY "shift_templates_delete_authorized"
  ON public.shift_templates FOR DELETE
  TO authenticated
  USING (
    organization_id = public.get_my_org_id()
    AND (public.get_my_role() = 'admin' OR public.has_manager_permission('can_manage_staff'))
  );

-- 15B. UPGRADE public.staff_shifts TO SUPPORT MULTIPLE / SPLIT SHIFTS PER DAY
ALTER TABLE public.staff_shifts
  ADD COLUMN IF NOT EXISTS template_id uuid REFERENCES public.shift_templates(id) ON DELETE SET NULL;
ALTER TABLE public.staff_shifts
  ADD COLUMN IF NOT EXISTS shift_order int4 NOT NULL DEFAULT 1;

-- Safely drop legacy single-shift-per-day constraint on existing databases
DO $$
DECLARE
  constraint_rec record;
BEGIN
  FOR constraint_rec IN
    SELECT con.conname
    FROM pg_constraint con
    JOIN pg_class rel ON rel.oid = con.conrelid
    JOIN pg_namespace nsp ON nsp.oid = rel.relnamespace
    WHERE nsp.nspname = 'public'
      AND rel.relname = 'staff_shifts'
      AND con.contype = 'u'
      AND pg_get_constraintdef(con.oid) LIKE '%(user_id, shift_date)%'
  LOOP
    EXECUTE format('ALTER TABLE public.staff_shifts DROP CONSTRAINT IF EXISTS %I', constraint_rec.conname);
  END LOOP;
END $$;

-- Prevent exact duplicate time slot on the same date for the same employee, while allowing split shifts
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'staff_shifts_user_date_slot_unique'
      AND conrelid = 'public.staff_shifts'::regclass
  ) THEN
    ALTER TABLE public.staff_shifts
      ADD CONSTRAINT staff_shifts_user_date_slot_unique
      UNIQUE (user_id, shift_date, start_time, end_time);
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_staff_shifts_org_date_time
  ON public.staff_shifts (organization_id, shift_date ASC, start_time ASC);

DO $$
BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.staff_shifts;
EXCEPTION WHEN OTHERS THEN
  NULL;
END $$;

-- ============================================================================
-- 16. ONBOARDING KYC, DIGITAL ID, COMPANY LETTERHEAD & HR LETTERS ENGINE
-- ============================================================================

-- 16A. COMPANY & LETTERHEAD SETTINGS TABLE
CREATE TABLE IF NOT EXISTS public.company_settings (
  id int4 PRIMARY KEY,
  organization_id uuid REFERENCES public.organizations(id) ON DELETE CASCADE,
  company_name text NOT NULL DEFAULT 'Tulsi Green',
  address text NOT NULL DEFAULT '',
  phone text NOT NULL DEFAULT '',
  email text NOT NULL DEFAULT '',
  gst_cin text NOT NULL DEFAULT '',
  logo_url text,
  signature_url text,
  hr_name text NOT NULL DEFAULT 'HR Department',
  hr_designation text NOT NULL DEFAULT 'Authorized Signatory',
  updated_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO public.company_settings (
  id, company_name, address, phone, email, hr_name, hr_designation
)
VALUES (
  1,
  'Tulsi Green',
  'Corporate Office, Business Park, India',
  '+91 98765 43210',
  'hr@tulsigreen.com',
  'HR Manager',
  'Authorized Signatory'
)
ON CONFLICT (id) DO NOTHING;

ALTER TABLE public.company_settings ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "company_settings_select_authenticated" ON public.company_settings;
CREATE POLICY "company_settings_select_authenticated"
  ON public.company_settings FOR SELECT
  TO authenticated
  USING (true);

DROP POLICY IF EXISTS "company_settings_insert_admin" ON public.company_settings;
CREATE POLICY "company_settings_insert_admin"
  ON public.company_settings FOR INSERT
  TO authenticated
  WITH CHECK (public.get_my_role() = 'admin');

DROP POLICY IF EXISTS "company_settings_update_admin" ON public.company_settings;
CREATE POLICY "company_settings_update_admin"
  ON public.company_settings FOR UPDATE
  TO authenticated
  USING (public.get_my_role() = 'admin')
  WITH CHECK (public.get_my_role() = 'admin');

-- 16B. EXTEND public.users WITH EMPLOYEE CODE, KYC & ONBOARDING FIELDS
ALTER TABLE public.users ADD COLUMN IF NOT EXISTS emp_code text;
ALTER TABLE public.users ADD COLUMN IF NOT EXISTS designation text NOT NULL DEFAULT '';
ALTER TABLE public.users ADD COLUMN IF NOT EXISTS department text NOT NULL DEFAULT '';
ALTER TABLE public.users ADD COLUMN IF NOT EXISTS joining_date date DEFAULT CURRENT_DATE;
ALTER TABLE public.users ADD COLUMN IF NOT EXISTS blood_group text NOT NULL DEFAULT '';
ALTER TABLE public.users ADD COLUMN IF NOT EXISTS emergency_contact text NOT NULL DEFAULT '';
ALTER TABLE public.users ADD COLUMN IF NOT EXISTS address text NOT NULL DEFAULT '';
ALTER TABLE public.users ADD COLUMN IF NOT EXISTS bank_account text NOT NULL DEFAULT '';
ALTER TABLE public.users ADD COLUMN IF NOT EXISTS ifsc_code text NOT NULL DEFAULT '';
ALTER TABLE public.users ADD COLUMN IF NOT EXISTS onboarding_status text NOT NULL DEFAULT 'approved';
ALTER TABLE public.users ADD COLUMN IF NOT EXISTS profile_photo_url text;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'users_onboarding_status_check'
      AND conrelid = 'public.users'::regclass
  ) THEN
    ALTER TABLE public.users
      ADD CONSTRAINT users_onboarding_status_check
      CHECK (onboarding_status IN ('pending', 'approved', 'rejected'));
  END IF;
END $$;

-- Auto-generate unique EMP-YYYY-NNN employee code sequence & trigger
CREATE SEQUENCE IF NOT EXISTS public.emp_code_seq START 1;

CREATE OR REPLACE FUNCTION public.assign_default_emp_code()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  yr text;
  next_num bigint;
BEGIN
  IF NEW.emp_code IS NULL OR btrim(NEW.emp_code) = '' THEN
    yr := to_char(COALESCE(NEW.joining_date, CURRENT_DATE), 'YYYY');
    next_num := nextval('public.emp_code_seq');
    NEW.emp_code := 'EMP-' || yr || '-' || lpad(next_num::text, 3, '0');
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_assign_emp_code ON public.users;
CREATE TRIGGER trg_assign_emp_code BEFORE INSERT ON public.users
  FOR EACH ROW EXECUTE FUNCTION public.assign_default_emp_code();

-- Backfill emp_code for existing users without one
DO $$
DECLARE
  u_rec record;
  yr text;
  next_num bigint;
BEGIN
  FOR u_rec IN
    SELECT id, joining_date FROM public.users
    WHERE emp_code IS NULL OR btrim(emp_code) = ''
    ORDER BY created_at ASC
  LOOP
    yr := to_char(COALESCE(u_rec.joining_date, CURRENT_DATE), 'YYYY');
    next_num := nextval('public.emp_code_seq');
    UPDATE public.users
    SET emp_code = 'EMP-' || yr || '-' || lpad(next_num::text, 3, '0')
    WHERE id = u_rec.id;
  END LOOP;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS idx_users_emp_code_unique
  ON public.users (emp_code) WHERE emp_code IS NOT NULL;

-- 16C. EXTEND manager_permissions WITH can_manage_letters
ALTER TABLE public.manager_permissions
  ADD COLUMN IF NOT EXISTS can_manage_letters boolean NOT NULL DEFAULT false;

CREATE OR REPLACE FUNCTION public.has_manager_permission(perm_name text)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  caller_role text;
  allowed boolean := false;
BEGIN
  SELECT role INTO caller_role FROM public.users WHERE id = auth.uid() AND is_active = true;
  IF caller_role = 'admin' THEN
    RETURN true;
  END IF;
  IF caller_role <> 'manager' THEN
    RETURN false;
  END IF;

  SELECT CASE perm_name
    WHEN 'can_manage_staff' THEN can_manage_staff
    WHEN 'can_manage_letters' THEN can_manage_letters
    WHEN 'can_approve_attendance' THEN can_approve_attendance
    WHEN 'can_view_payroll' THEN can_view_payroll
    WHEN 'can_generate_payroll' THEN can_generate_payroll
    WHEN 'can_edit_locations' THEN can_edit_locations
    ELSE false
  END
  INTO allowed
  FROM public.manager_permissions
  WHERE id = 1;

  RETURN COALESCE(allowed, false);
END;
$$;

-- 16D. EMPLOYEE SELF-SIGNUP SUPPORT (SAFE RESTRICTED RLS + PUBLIC BRANCH LIST RPC)
CREATE OR REPLACE FUNCTION public.get_public_signup_branches()
RETURNS TABLE (id uuid, name text, address text)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT b.id, b.name, b.address
  FROM public.branches b
  ORDER BY b.name ASC;
$$;

GRANT EXECUTE ON FUNCTION public.get_public_signup_branches() TO anon, authenticated;

-- Allow newly registered self-signup staff to insert ONLY their own pending/inactive staff profile
DROP POLICY IF EXISTS "users_insert_self_signup" ON public.users;
CREATE POLICY "users_insert_self_signup"
  ON public.users FOR INSERT
  TO authenticated
  WITH CHECK (
    id = auth.uid()
    AND role = 'staff'
    AND onboarding_status = 'pending'
    AND is_active = false
    AND COALESCE(base_salary, 0) = 0
  );

-- 16E. EMPLOYEE KYC DOCUMENTS TABLE
CREATE TABLE IF NOT EXISTS public.employee_documents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid REFERENCES public.organizations(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  doc_type text NOT NULL CHECK (doc_type IN ('aadhaar', 'pan', 'resume', 'photo', 'other')),
  doc_number text NOT NULL DEFAULT '',
  file_name text NOT NULL DEFAULT '',
  file_url text NOT NULL,
  verified_by_admin boolean NOT NULL DEFAULT false,
  uploaded_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_employee_documents_user
  ON public.employee_documents (user_id, uploaded_at DESC);

DROP TRIGGER IF EXISTS trg_assign_org_employee_documents ON public.employee_documents;
CREATE TRIGGER trg_assign_org_employee_documents BEFORE INSERT ON public.employee_documents
  FOR EACH ROW EXECUTE FUNCTION public.assign_caller_organization_id();

ALTER TABLE public.employee_documents ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "employee_documents_select_self_or_authorized" ON public.employee_documents;
CREATE POLICY "employee_documents_select_self_or_authorized"
  ON public.employee_documents FOR SELECT
  TO authenticated
  USING (
    user_id = auth.uid()
    OR (
      organization_id = public.get_my_org_id()
      AND (public.get_my_role() = 'admin' OR public.has_manager_permission('can_manage_staff'))
    )
  );

DROP POLICY IF EXISTS "employee_documents_insert_self_or_authorized" ON public.employee_documents;
CREATE POLICY "employee_documents_insert_self_or_authorized"
  ON public.employee_documents FOR INSERT
  TO authenticated
  WITH CHECK (
    (user_id = auth.uid() AND verified_by_admin = false)
    OR (
      organization_id = public.get_my_org_id()
      AND (public.get_my_role() = 'admin' OR public.has_manager_permission('can_manage_staff'))
    )
  );

DROP POLICY IF EXISTS "employee_documents_update_authorized" ON public.employee_documents;
CREATE POLICY "employee_documents_update_authorized"
  ON public.employee_documents FOR UPDATE
  TO authenticated
  USING (
    organization_id = public.get_my_org_id()
    AND (public.get_my_role() = 'admin' OR public.has_manager_permission('can_manage_staff'))
  )
  WITH CHECK (
    organization_id = public.get_my_org_id()
    AND (public.get_my_role() = 'admin' OR public.has_manager_permission('can_manage_staff'))
  );

DROP POLICY IF EXISTS "employee_documents_delete_self_or_authorized" ON public.employee_documents;
CREATE POLICY "employee_documents_delete_self_or_authorized"
  ON public.employee_documents FOR DELETE
  TO authenticated
  USING (
    (user_id = auth.uid() AND verified_by_admin = false)
    OR (
      organization_id = public.get_my_org_id()
      AND (public.get_my_role() = 'admin' OR public.has_manager_permission('can_manage_staff'))
    )
  );

-- 16F. GENERATED HR LETTERS TABLE (OFFER, APPOINTMENT, JOINING, EXPERIENCE)
CREATE TABLE IF NOT EXISTS public.generated_letters (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid REFERENCES public.organizations(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  letter_type text NOT NULL CHECK (letter_type IN ('offer', 'appointment', 'joining', 'experience')),
  issue_date date NOT NULL DEFAULT CURRENT_DATE,
  content_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  issued_by uuid REFERENCES public.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_generated_letters_user
  ON public.generated_letters (user_id, created_at DESC);

DROP TRIGGER IF EXISTS trg_assign_org_generated_letters ON public.generated_letters;
CREATE TRIGGER trg_assign_org_generated_letters BEFORE INSERT ON public.generated_letters
  FOR EACH ROW EXECUTE FUNCTION public.assign_caller_organization_id();

ALTER TABLE public.generated_letters ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "generated_letters_select_self_or_authorized" ON public.generated_letters;
CREATE POLICY "generated_letters_select_self_or_authorized"
  ON public.generated_letters FOR SELECT
  TO authenticated
  USING (
    user_id = auth.uid()
    OR (
      organization_id = public.get_my_org_id()
      AND (public.get_my_role() = 'admin' OR public.has_manager_permission('can_manage_letters'))
    )
  );

DROP POLICY IF EXISTS "generated_letters_insert_authorized" ON public.generated_letters;
CREATE POLICY "generated_letters_insert_authorized"
  ON public.generated_letters FOR INSERT
  TO authenticated
  WITH CHECK (
    organization_id = public.get_my_org_id()
    AND (
      public.get_my_role() = 'admin'
      OR public.has_manager_permission('can_manage_letters')
      OR public.has_manager_permission('can_manage_staff')
    )
  );

DROP POLICY IF EXISTS "generated_letters_update_authorized" ON public.generated_letters;
CREATE POLICY "generated_letters_update_authorized"
  ON public.generated_letters FOR UPDATE
  TO authenticated
  USING (
    organization_id = public.get_my_org_id()
    AND (public.get_my_role() = 'admin' OR public.has_manager_permission('can_manage_letters'))
  )
  WITH CHECK (
    organization_id = public.get_my_org_id()
    AND (public.get_my_role() = 'admin' OR public.has_manager_permission('can_manage_letters'))
  );

DROP POLICY IF EXISTS "generated_letters_delete_authorized" ON public.generated_letters;
CREATE POLICY "generated_letters_delete_authorized"
  ON public.generated_letters FOR DELETE
  TO authenticated
  USING (
    organization_id = public.get_my_org_id()
    AND (public.get_my_role() = 'admin' OR public.has_manager_permission('can_manage_letters'))
  );

-- 16G. SUPABASE STORAGE BUCKETS FOR KYC DOCUMENTS & COMPANY LETTERHEAD ASSETS
INSERT INTO storage.buckets (id, name, public)
VALUES ('employee-documents', 'employee-documents', true)
ON CONFLICT (id) DO UPDATE SET public = true;

INSERT INTO storage.buckets (id, name, public)
VALUES ('company-assets', 'company-assets', true)
ON CONFLICT (id) DO UPDATE SET public = true;

DROP POLICY IF EXISTS "employee_documents_storage_read" ON storage.objects;
CREATE POLICY "employee_documents_storage_read"
  ON storage.objects FOR SELECT
  TO authenticated
  USING (bucket_id = 'employee-documents');

DROP POLICY IF EXISTS "employee_documents_storage_insert" ON storage.objects;
CREATE POLICY "employee_documents_storage_insert"
  ON storage.objects FOR INSERT
  TO authenticated
  WITH CHECK (
    bucket_id = 'employee-documents'
    AND (
      (storage.foldername(name))[1] = auth.uid()::text
      OR public.get_my_role() = 'admin'
      OR public.has_manager_permission('can_manage_staff')
    )
  );

DROP POLICY IF EXISTS "employee_documents_storage_delete" ON storage.objects;
CREATE POLICY "employee_documents_storage_delete"
  ON storage.objects FOR DELETE
  TO authenticated
  USING (
    bucket_id = 'employee-documents'
    AND (
      (storage.foldername(name))[1] = auth.uid()::text
      OR public.get_my_role() = 'admin'
    )
  );

DROP POLICY IF EXISTS "company_assets_storage_read" ON storage.objects;
CREATE POLICY "company_assets_storage_read"
  ON storage.objects FOR SELECT
  TO public
  USING (bucket_id = 'company-assets');

DROP POLICY IF EXISTS "company_assets_storage_admin_write" ON storage.objects;
CREATE POLICY "company_assets_storage_admin_write"
  ON storage.objects FOR INSERT
  TO authenticated
  WITH CHECK (
    bucket_id = 'company-assets'
    AND public.get_my_role() = 'admin'
  );

DROP POLICY IF EXISTS "company_assets_storage_admin_update" ON storage.objects;
CREATE POLICY "company_assets_storage_admin_update"
  ON storage.objects FOR UPDATE
  TO authenticated
  USING (
    bucket_id = 'company-assets'
    AND public.get_my_role() = 'admin'
  );

DROP POLICY IF EXISTS "company_assets_storage_admin_delete" ON storage.objects;
CREATE POLICY "company_assets_storage_admin_delete"
  ON storage.objects FOR DELETE
  TO authenticated
  USING (
    bucket_id = 'company-assets'
    AND public.get_my_role() = 'admin'
  );

-- =============================================================================
-- 17. DEVICE LOCK & DEVICE CHANGE REQUESTS
-- =============================================================================
ALTER TABLE public.users
  ADD COLUMN IF NOT EXISTS registered_device_id text,
  ADD COLUMN IF NOT EXISTS registered_device_label text DEFAULT '',
  ADD COLUMN IF NOT EXISTS device_status text NOT NULL DEFAULT 'approved' CHECK (device_status IN ('approved', 'pending', 'rejected'));

CREATE TABLE IF NOT EXISTS public.device_change_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  requested_device_id text NOT NULL,
  requested_device_label text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  reviewed_by uuid REFERENCES public.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  reviewed_at timestamptz
);

CREATE INDEX IF NOT EXISTS idx_device_change_requests_user_status
  ON public.device_change_requests (user_id, status, created_at DESC);

ALTER TABLE public.device_change_requests ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "device_change_select_self_or_leadership" ON public.device_change_requests;
CREATE POLICY "device_change_select_self_or_leadership"
  ON public.device_change_requests FOR SELECT
  TO anon, authenticated
  USING (
    auth.uid() = user_id
    OR public.get_my_role() IN ('admin', 'manager')
  );

DROP POLICY IF EXISTS "device_change_insert_public_or_auth" ON public.device_change_requests;
CREATE POLICY "device_change_insert_public_or_auth"
  ON public.device_change_requests FOR INSERT
  TO anon, authenticated
  WITH CHECK (status = 'pending');

DROP POLICY IF EXISTS "device_change_update_leadership" ON public.device_change_requests;
CREATE POLICY "device_change_update_leadership"
  ON public.device_change_requests FOR UPDATE
  TO authenticated
  USING (public.get_my_role() IN ('admin', 'manager'))
  WITH CHECK (public.get_my_role() IN ('admin', 'manager'));

CREATE OR REPLACE FUNCTION public.is_unbound_device_id(raw_id text)
RETURNS boolean
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT raw_id IS NULL
     OR btrim(raw_id) = ''
     OR lower(btrim(raw_id)) IN ('null', 'undefined', 'none', 'n/a');
$$;

-- Authenticated RPC: auto-binds current browser device on first login for auth.uid()
CREATE OR REPLACE FUNCTION public.bind_first_staff_device(
  p_device_id text,
  p_device_label text DEFAULT ''
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  u_row record;
  clean_device_id text := trim(COALESCE(p_device_id, ''));
  clean_device_label text := COALESCE(NULLIF(trim(COALESCE(p_device_label, '')), ''), 'Registered Device');
  pending_req uuid;
BEGIN
  IF auth.uid() IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'unauthenticated', 'message', 'Authentication required.');
  END IF;

  IF public.is_unbound_device_id(clean_device_id) THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'invalid_device', 'message', 'Missing device identifier.');
  END IF;

  SELECT id, full_name, email, role, is_active, registered_device_id, registered_device_label
  INTO u_row
  FROM public.users
  WHERE id = auth.uid();

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'not_found', 'message', 'Account not found.');
  END IF;

  IF NOT u_row.is_active THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'inactive', 'message', 'Account Inactive — Contact Admin.');
  END IF;

  -- Admin & manager always bypass single-device lock
  IF lower(COALESCE(u_row.role, '')) <> 'staff' THEN
    RETURN jsonb_build_object(
      'ok', true,
      'user_id', u_row.id,
      'role', u_row.role,
      'bypassed', true,
      'device_status', 'approved'
    );
  END IF;

  -- First-time login: auto-bind & approve
  IF public.is_unbound_device_id(u_row.registered_device_id) THEN
    UPDATE public.users
    SET
      registered_device_id = clean_device_id,
      registered_device_label = left(clean_device_label, 80),
      device_status = 'approved'
    WHERE id = u_row.id;

    RETURN jsonb_build_object(
      'ok', true,
      'user_id', u_row.id,
      'role', u_row.role,
      'device_bound', true,
      'device_status', 'approved'
    );
  END IF;

  -- Same device login
  IF btrim(u_row.registered_device_id) = clean_device_id THEN
    UPDATE public.users
    SET
      registered_device_label = COALESCE(NULLIF(btrim(registered_device_label), ''), left(clean_device_label, 80)),
      device_status = 'approved'
    WHERE id = u_row.id;

    RETURN jsonb_build_object(
      'ok', true,
      'user_id', u_row.id,
      'role', u_row.role,
      'device_bound', true,
      'device_status', 'approved'
    );
  END IF;

  -- Different device login: auto-record pending request & block until Admin approves
  SELECT id INTO pending_req
  FROM public.device_change_requests
  WHERE user_id = u_row.id
    AND requested_device_id = clean_device_id
    AND status = 'pending'
  ORDER BY created_at DESC
  LIMIT 1;

  IF pending_req IS NULL THEN
    INSERT INTO public.device_change_requests (
      user_id,
      requested_device_id,
      requested_device_label,
      status
    )
    VALUES (
      u_row.id,
      clean_device_id,
      left(clean_device_label, 80),
      'pending'
    )
    RETURNING id INTO pending_req;
  END IF;

  RETURN jsonb_build_object(
    'ok', false,
    'reason', 'device_mismatch',
    'user_id', u_row.id,
    'full_name', u_row.full_name,
    'current_device_label', COALESCE(NULLIF(u_row.registered_device_label, ''), 'Registered Device'),
    'pending_request_id', pending_req,
    'device_status', 'pending',
    'message', 'Your device has changed. Admin approval is required to log in on this new device.'
  );
END;
$$;

REVOKE ALL ON FUNCTION public.bind_first_staff_device(text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.bind_first_staff_device(text, text) TO authenticated;

-- Helper RPC: checks device binding before/during login without exposing PII
CREATE OR REPLACE FUNCTION public.check_user_device_access(
  p_phone text DEFAULT NULL,
  p_email text DEFAULT NULL,
  p_device_id text DEFAULT ''
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  u_row record;
  clean_phone text := public.normalize_phone_e164(p_phone);
  clean_email text := lower(trim(COALESCE(p_email, '')));
  clean_device_id text := trim(COALESCE(p_device_id, ''));
  pending_req uuid;
BEGIN
  IF auth.uid() IS NOT NULL THEN
    SELECT id, full_name, role, is_active, registered_device_id, registered_device_label
    INTO u_row
    FROM public.users
    WHERE id = auth.uid()
    LIMIT 1;
  END IF;

  IF u_row IS NULL THEN
    SELECT id, full_name, role, is_active, registered_device_id, registered_device_label
    INTO u_row
    FROM public.users
    WHERE (clean_email <> '' AND lower(email) = clean_email)
       OR (clean_phone <> '' AND public.normalize_phone_e164(phone) = clean_phone)
    LIMIT 1;
  END IF;

  IF u_row IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'not_found', 'message', 'Account not found.');
  END IF;

  IF NOT u_row.is_active THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'inactive', 'message', 'Account Inactive — Contact Admin.');
  END IF;

  -- Device lock applies ONLY to staff accounts (never locks admin or non-staff accounts)
  IF lower(COALESCE(u_row.role, '')) <> 'staff' THEN
    RETURN jsonb_build_object(
      'ok', true,
      'user_id', u_row.id,
      'role', u_row.role,
      'device_bound', true,
      'device_status', 'approved'
    );
  END IF;

  IF public.is_unbound_device_id(u_row.registered_device_id) THEN
    IF NOT public.is_unbound_device_id(clean_device_id) THEN
      UPDATE public.users
      SET
        registered_device_id = clean_device_id,
        device_status = 'approved'
      WHERE id = u_row.id;
    END IF;

    RETURN jsonb_build_object(
      'ok', true,
      'user_id', u_row.id,
      'role', u_row.role,
      'device_bound', true,
      'device_status', 'approved'
    );
  END IF;

  -- Same device allowed
  IF btrim(u_row.registered_device_id) = clean_device_id THEN
    RETURN jsonb_build_object(
      'ok', true,
      'user_id', u_row.id,
      'role', u_row.role,
      'device_bound', true,
      'device_status', 'approved'
    );
  END IF;

  -- Different device: find or automatically record a pending request
  SELECT id INTO pending_req
  FROM public.device_change_requests
  WHERE user_id = u_row.id
    AND requested_device_id = clean_device_id
    AND status = 'pending'
  ORDER BY created_at DESC
  LIMIT 1;

  IF pending_req IS NULL AND NOT public.is_unbound_device_id(clean_device_id) THEN
    INSERT INTO public.device_change_requests (
      user_id,
      requested_device_id,
      requested_device_label,
      status
    )
    VALUES (
      u_row.id,
      clean_device_id,
      'New Device',
      'pending'
    )
    RETURNING id INTO pending_req;
  END IF;

  RETURN jsonb_build_object(
    'ok', false,
    'reason', 'device_mismatch',
    'user_id', u_row.id,
    'full_name', u_row.full_name,
    'current_device_label', COALESCE(NULLIF(u_row.registered_device_label, ''), 'Registered Device'),
    'pending_request_id', pending_req,
    'device_status', 'pending',
    'message', 'Your device has changed. Admin approval is required to log in on this new device.'
  );
END;
$$;

REVOKE ALL ON FUNCTION public.check_user_device_access(text, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.check_user_device_access(text, text, text) TO anon, authenticated;

-- Public/Unauthenticated RPC: safely submit a pending device change request by phone/email
CREATE OR REPLACE FUNCTION public.submit_device_change_request(
  p_phone text DEFAULT NULL,
  p_email text DEFAULT NULL,
  p_device_id text DEFAULT '',
  p_device_label text DEFAULT ''
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  u_row record;
  clean_phone text := public.normalize_phone_e164(p_phone);
  clean_email text := lower(trim(COALESCE(p_email, '')));
  clean_device_id text := trim(COALESCE(p_device_id, ''));
  clean_device_label text := COALESCE(NULLIF(trim(COALESCE(p_device_label, '')), ''), 'New Device');
  existing_req_id uuid;
  inserted_req_id uuid;
BEGIN
  IF public.is_unbound_device_id(clean_device_id) THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Missing device identifier.');
  END IF;

  SELECT id, is_active
  INTO u_row
  FROM public.users
  WHERE (clean_email <> '' AND lower(email) = clean_email)
     OR (clean_phone <> '' AND public.normalize_phone_e164(phone) = clean_phone)
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Account not found.');
  END IF;

  IF NOT u_row.is_active THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Account Inactive — Contact Admin.');
  END IF;

  SELECT id INTO existing_req_id
  FROM public.device_change_requests
  WHERE user_id = u_row.id
    AND requested_device_id = clean_device_id
    AND status = 'pending'
  ORDER BY created_at DESC
  LIMIT 1;

  IF existing_req_id IS NOT NULL THEN
    RETURN jsonb_build_object(
      'ok', true,
      'request_id', existing_req_id,
      'already_pending', true,
      'message', 'Device change request sent to Admin. Please wait for approval.'
    );
  END IF;

  INSERT INTO public.device_change_requests (
    user_id,
    requested_device_id,
    requested_device_label,
    status
  )
  VALUES (
    u_row.id,
    clean_device_id,
    left(clean_device_label, 80),
    'pending'
  )
  RETURNING id INTO inserted_req_id;

  RETURN jsonb_build_object(
    'ok', true,
    'request_id', inserted_req_id,
    'message', 'Device change request sent to Admin. Please wait for approval.'
  );
END;
$$;

REVOKE ALL ON FUNCTION public.submit_device_change_request(text, text, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.submit_device_change_request(text, text, text, text) TO anon, authenticated;

-- Admin RPC: approve or reject a device change request
CREATE OR REPLACE FUNCTION public.resolve_device_change_request(
  p_request_id uuid,
  p_approve boolean
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  req_row record;
BEGIN
  IF public.get_my_role() NOT IN ('admin', 'manager') THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Unauthorized');
  END IF;

  SELECT * INTO req_row
  FROM public.device_change_requests
  WHERE id = p_request_id;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Request not found');
  END IF;

  IF p_approve THEN
    UPDATE public.users
    SET
      registered_device_id = req_row.requested_device_id,
      registered_device_label = COALESCE(NULLIF(req_row.requested_device_label, ''), 'Approved Device'),
      device_status = 'approved'
    WHERE id = req_row.user_id;

    UPDATE public.device_change_requests
    SET status = 'approved', reviewed_by = auth.uid(), reviewed_at = now()
    WHERE id = p_request_id;
  ELSE
    UPDATE public.device_change_requests
    SET status = 'rejected', reviewed_by = auth.uid(), reviewed_at = now()
    WHERE id = p_request_id;
  END IF;

  RETURN jsonb_build_object('ok', true, 'approved', p_approve);
END;
$$;

-- =============================================================================
-- 18. STAFF ADVANCE PAYMENTS & PROOF STORAGE
-- =============================================================================
CREATE TABLE IF NOT EXISTS public.staff_advances (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid REFERENCES public.organizations(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  branch_id uuid REFERENCES public.branches(id) ON DELETE SET NULL,
  amount numeric(12, 2) NOT NULL CHECK (amount > 0),
  advance_date date NOT NULL DEFAULT CURRENT_DATE,
  deduct_month text NOT NULL CHECK (deduct_month ~ '^\d{4}-\d{2}$'),
  payment_mode text NOT NULL CHECK (payment_mode IN ('Cash', 'UPI', 'Bank Transfer')),
  reason text NOT NULL DEFAULT '',
  photo_url text,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected', 'deducted')),
  approved_by uuid REFERENCES public.users(id) ON DELETE SET NULL,
  created_by uuid REFERENCES public.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_staff_advances_user_month
  ON public.staff_advances (user_id, deduct_month, status);

CREATE INDEX IF NOT EXISTS idx_staff_advances_org_date
  ON public.staff_advances (organization_id, advance_date DESC, created_at DESC);

DROP TRIGGER IF EXISTS trg_assign_org_staff_advances ON public.staff_advances;
CREATE TRIGGER trg_assign_org_staff_advances BEFORE INSERT ON public.staff_advances
  FOR EACH ROW EXECUTE FUNCTION public.assign_caller_organization_id();

CREATE OR REPLACE FUNCTION public.touch_staff_advances_updated_at()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_touch_staff_advances ON public.staff_advances;
CREATE TRIGGER trg_touch_staff_advances BEFORE UPDATE ON public.staff_advances
  FOR EACH ROW EXECUTE FUNCTION public.touch_staff_advances_updated_at();

ALTER TABLE public.staff_advances ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "staff_advances_select_self_or_leadership" ON public.staff_advances;
CREATE POLICY "staff_advances_select_self_or_leadership"
  ON public.staff_advances FOR SELECT
  TO authenticated
  USING (
    user_id = auth.uid()
    OR (
      organization_id = public.get_my_org_id()
      AND (
        public.get_my_role() = 'admin'
        OR public.has_manager_permission('can_view_payroll')
        OR public.has_manager_permission('can_generate_payroll')
        OR public.has_manager_permission('can_manage_staff')
        OR public.has_manager_permission('can_approve_attendance')
      )
    )
  );

DROP POLICY IF EXISTS "staff_advances_insert_self_or_leadership" ON public.staff_advances;
CREATE POLICY "staff_advances_insert_self_or_leadership"
  ON public.staff_advances FOR INSERT
  TO authenticated
  WITH CHECK (
    (
      user_id = auth.uid()
      AND status = 'pending'
    )
    OR (
      organization_id = public.get_my_org_id()
      AND status IN ('pending', 'approved')
      AND (
        public.get_my_role() = 'admin'
        OR public.has_manager_permission('can_generate_payroll')
        OR public.has_manager_permission('can_manage_staff')
        OR public.has_manager_permission('can_approve_attendance')
      )
    )
  );

DROP POLICY IF EXISTS "staff_advances_update_leadership" ON public.staff_advances;
CREATE POLICY "staff_advances_update_leadership"
  ON public.staff_advances FOR UPDATE
  TO authenticated
  USING (
    organization_id = public.get_my_org_id()
    AND (
      public.get_my_role() = 'admin'
      OR public.has_manager_permission('can_generate_payroll')
      OR public.has_manager_permission('can_manage_staff')
      OR public.has_manager_permission('can_approve_attendance')
    )
  )
  WITH CHECK (
    organization_id = public.get_my_org_id()
    AND (
      public.get_my_role() = 'admin'
      OR public.has_manager_permission('can_generate_payroll')
      OR public.has_manager_permission('can_manage_staff')
      OR public.has_manager_permission('can_approve_attendance')
    )
  );

DROP POLICY IF EXISTS "staff_advances_delete_admin" ON public.staff_advances;
CREATE POLICY "staff_advances_delete_admin"
  ON public.staff_advances FOR DELETE
  TO authenticated
  USING (
    organization_id = public.get_my_org_id()
    AND (
      public.get_my_role() = 'admin'
      OR public.has_manager_permission('can_generate_payroll')
    )
  );

-- Storage bucket for staff advance handover/UPI proof photos
INSERT INTO storage.buckets (id, name, public)
VALUES ('advance-proofs', 'advance-proofs', true)
ON CONFLICT (id) DO UPDATE SET public = true;

DROP POLICY IF EXISTS "advance_proofs_storage_read" ON storage.objects;
CREATE POLICY "advance_proofs_storage_read"
  ON storage.objects FOR SELECT
  TO public
  USING (bucket_id = 'advance-proofs');

DROP POLICY IF EXISTS "advance_proofs_storage_insert" ON storage.objects;
CREATE POLICY "advance_proofs_storage_insert"
  ON storage.objects FOR INSERT
  TO authenticated
  WITH CHECK (
    bucket_id = 'advance-proofs'
    AND (
      (storage.foldername(name))[2] = auth.uid()::text
      OR (storage.foldername(name))[1] = auth.uid()::text
      OR (
        (storage.foldername(name))[1] = public.get_my_org_id()::text
        AND public.get_my_role() IN ('admin', 'manager')
      )
    )
  );

DROP POLICY IF EXISTS "advance_proofs_storage_delete" ON storage.objects;
CREATE POLICY "advance_proofs_storage_delete"
  ON storage.objects FOR DELETE
  TO authenticated
  USING (
    bucket_id = 'advance-proofs'
    AND (
      (storage.foldername(name))[2] = auth.uid()::text
      OR (storage.foldername(name))[1] = auth.uid()::text
      OR public.get_my_role() = 'admin'
    )
  );

-- =============================================================================
-- 19. CONFIGURABLE DUTY-HOUR RULES, LATE/EARLY MARKERS & INVALIDATION ENGINE
-- =============================================================================
ALTER TABLE public.app_settings
  ADD COLUMN IF NOT EXISTS full_day_hours numeric(5, 2) NOT NULL DEFAULT 8,
  ADD COLUMN IF NOT EXISTS half_day_hours numeric(5, 2) NOT NULL DEFAULT 4,
  ADD COLUMN IF NOT EXISTS grace_minutes int4 NOT NULL DEFAULT 10;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'app_settings_duty_hours_check'
      AND conrelid = 'public.app_settings'::regclass
  ) THEN
    ALTER TABLE public.app_settings
      ADD CONSTRAINT app_settings_duty_hours_check
      CHECK (
        full_day_hours > 0
        AND half_day_hours > 0
        AND half_day_hours < full_day_hours
        AND grace_minutes >= 0
      );
  END IF;
END $$;

INSERT INTO public.app_settings (id, leaves_enabled, full_day_hours, half_day_hours, grace_minutes)
VALUES (1, true, 8, 4, 10)
ON CONFLICT (id) DO UPDATE
SET
  full_day_hours = COALESCE(public.app_settings.full_day_hours, 8),
  half_day_hours = COALESCE(public.app_settings.half_day_hours, 4),
  grace_minutes = COALESCE(public.app_settings.grace_minutes, 10);

ALTER TABLE public.shift_templates
  ADD COLUMN IF NOT EXISTS is_open_shift boolean NOT NULL DEFAULT false;

ALTER TABLE public.staff_shifts
  ADD COLUMN IF NOT EXISTS is_open_shift boolean NOT NULL DEFAULT false;

-- Expand attendance_logs.status check constraint to allow 'invalid' and 'punch_error'
DO $$
DECLARE
  c_rec record;
BEGIN
  FOR c_rec IN
    SELECT con.conname
    FROM pg_constraint con
    JOIN pg_class rel ON rel.oid = con.conrelid
    JOIN pg_namespace nsp ON nsp.oid = rel.relnamespace
    WHERE nsp.nspname = 'public'
      AND rel.relname = 'attendance_logs'
      AND con.contype = 'c'
      AND pg_get_constraintdef(con.oid) LIKE '%status%'
      AND pg_get_constraintdef(con.oid) NOT LIKE '%approval_status%'
      AND pg_get_constraintdef(con.oid) NOT LIKE '%attendance_status%'
  LOOP
    EXECUTE format('ALTER TABLE public.attendance_logs DROP CONSTRAINT IF EXISTS %I', c_rec.conname);
  END LOOP;

  ALTER TABLE public.attendance_logs
    ADD CONSTRAINT attendance_logs_status_check
    CHECK (status IN ('present', 'half_day', 'late', 'absent', 'invalid', 'punch_error'));
EXCEPTION WHEN OTHERS THEN
  NULL;
END $$;

ALTER TABLE public.attendance_logs
  ADD COLUMN IF NOT EXISTS attendance_status text NOT NULL DEFAULT 'present'
    CHECK (attendance_status IN ('present', 'half_day', 'invalid', 'absent')),
  ADD COLUMN IF NOT EXISTS is_late boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS late_minutes int4 NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS is_early boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS early_minutes int4 NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS worked_minutes int4 NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS break_minutes int4 NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS status_reason text NOT NULL DEFAULT '';

-- Backfill canonical attendance_status and is_late on legacy logs
UPDATE public.attendance_logs
SET
  attendance_status = CASE
    WHEN status = 'half_day' THEN 'half_day'
    WHEN status = 'absent' THEN 'absent'
    WHEN status IN ('invalid', 'punch_error') THEN 'invalid'
    ELSE 'present'
  END,
  is_late = CASE WHEN status = 'late' THEN true ELSE is_late END
WHERE attendance_status IS NULL
   OR (status = 'late' AND is_late = false);

-- =============================================================================
-- ANTI-FAKE-GPS / MOCK LOCATION TRACKING ON ATTENDANCE LOGS
-- =============================================================================
ALTER TABLE public.attendance_logs
  ADD COLUMN IF NOT EXISTS punch_in_accuracy float8,
  ADD COLUMN IF NOT EXISTS is_location_suspicious boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS suspicious_reason text NOT NULL DEFAULT '';

CREATE INDEX IF NOT EXISTS idx_attendance_logs_suspicious
  ON public.attendance_logs (is_location_suspicious, date DESC)
  WHERE is_location_suspicious = true;

ALTER TABLE public.attendance_logs
  ADD COLUMN IF NOT EXISTS punch_out_lat float8,
  ADD COLUMN IF NOT EXISTS punch_out_lng float8;

-- =============================================================================
-- OVERNIGHT / CROSS-MIDNIGHT ATTENDANCE DAY CUTOFF TIME (app_settings)
-- =============================================================================
ALTER TABLE public.app_settings
  ADD COLUMN IF NOT EXISTS day_cutoff_time text NOT NULL DEFAULT '06:00';

UPDATE public.app_settings
SET day_cutoff_time = '06:00'
WHERE day_cutoff_time IS NULL OR day_cutoff_time = '';

-- =============================================================================
-- MULTI-SHIFT / SPLIT-SHIFT ATTENDANCE LOGS SUPPORT (shift_slot + shift_id)
-- =============================================================================
ALTER TABLE public.attendance_logs
  ADD COLUMN IF NOT EXISTS shift_slot int4 NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS shift_id uuid REFERENCES public.staff_shifts(id) ON DELETE SET NULL;

UPDATE public.attendance_logs
SET shift_slot = 1
WHERE shift_slot IS NULL OR shift_slot < 1;

-- Safely drop legacy single-punch-per-day UNIQUE(user_id, date) constraint
DO $$
DECLARE
  c_rec record;
BEGIN
  FOR c_rec IN
    SELECT con.conname
    FROM pg_constraint con
    JOIN pg_class rel ON rel.oid = con.conrelid
    JOIN pg_namespace nsp ON nsp.oid = rel.relnamespace
    WHERE nsp.nspname = 'public'
      AND rel.relname = 'attendance_logs'
      AND con.contype = 'u'
      AND pg_get_constraintdef(con.oid) LIKE '%(user_id, date)%'
      AND pg_get_constraintdef(con.oid) NOT LIKE '%shift_slot%'
  LOOP
    EXECUTE format('ALTER TABLE public.attendance_logs DROP CONSTRAINT IF EXISTS %I', c_rec.conname);
  END LOOP;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'attendance_logs_user_date_slot_unique'
      AND conrelid = 'public.attendance_logs'::regclass
  ) THEN
    ALTER TABLE public.attendance_logs
      ADD CONSTRAINT attendance_logs_user_date_slot_unique
      UNIQUE (user_id, date, shift_slot);
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_attendance_logs_user_date_slot
  ON public.attendance_logs (user_id, date DESC, shift_slot ASC);

NOTIFY pgrst, 'reload schema';
