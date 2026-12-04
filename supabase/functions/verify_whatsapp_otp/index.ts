import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const OTP_REGEX = /^\d{6}$/;

function buildCorsHeaders(req: Request): Record<string, string> {
  const origin = req.headers.get('origin') || '';
  const extraAllowed = (Deno.env.get('ALLOWED_ORIGINS') || '')
    .split(',')
    .map((v) => v.trim())
    .filter(Boolean);

  let allowOrigin = 'https://tulsi.qjass.in';
  if (origin) {
    try {
      const parsed = new URL(origin);
      const host = parsed.hostname.toLowerCase();
      const isTrusted =
        extraAllowed.includes(origin) ||
        host === 'tulsi.qjass.in' ||
        host === 'yaddetechnologies.in' ||
        host.endsWith('.yaddetechnologies.in') ||
        host === 'localhost' ||
        host === '127.0.0.1' ||
        host.endsWith('.vercel.app') ||
        host.endsWith('.run.app');
      if (isTrusted) {
        allowOrigin = origin;
      }
    } catch {
      // Keep default allowOrigin
    }
  }

  return {
    'Access-Control-Allow-Origin': allowOrigin,
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Vary': 'Origin',
  };
}

function jsonResponse(
  body: Record<string, unknown>,
  status: number,
  corsHeaders: Record<string, string>
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...corsHeaders,
      'Content-Type': 'application/json',
    },
  });
}

function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

function buildPhoneCandidates(rawPhone: string): {
  e164: string;
  digits: string;
  candidates: string[];
} {
  const cleaned = rawPhone.replace(/[\s\-()]/g, '').trim();
  const digits = cleaned.replace(/\D/g, '');
  const set = new Set<string>();

  if (cleaned) set.add(cleaned);
  if (digits) {
    set.add(digits);
    set.add(`+${digits}`);
  }
  if (digits.length === 10) {
    set.add(`91${digits}`);
    set.add(`+91${digits}`);
  } else if (digits.length === 12 && digits.startsWith('91')) {
    set.add(digits.slice(2));
    set.add(`+${digits}`);
  }

  const e164 = cleaned.startsWith('+')
    ? `+${digits}`
    : digits.length === 10
      ? `+91${digits}`
      : `+${digits}`;

  return {
    e164,
    digits,
    candidates: Array.from(set),
  };
}

function matchesPhoneDigits(storedPhone: string | null | undefined, targetDigits: string): boolean {
  const storedDigits = String(storedPhone || '').replace(/\D/g, '');
  if (!storedDigits || !targetDigits) return false;
  if (storedDigits === targetDigits) return true;
  if (targetDigits.length === 12 && targetDigits.startsWith('91') && storedDigits === targetDigits.slice(2)) {
    return true;
  }
  if (storedDigits.length === 12 && storedDigits.startsWith('91') && targetDigits === storedDigits.slice(2)) {
    return true;
  }
  return false;
}

Deno.serve(async (req: Request) => {
  const corsHeaders = buildCorsHeaders(req);

  if (req.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: corsHeaders });
  }

  if (req.method !== 'POST') {
    return jsonResponse({ ok: false, error: 'Method not allowed.' }, 405, corsHeaders);
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL')?.trim() || '';
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')?.trim() || '';

  if (!supabaseUrl || !serviceRoleKey) {
    return jsonResponse(
      { ok: false, error: 'Server authentication environment is not configured.' },
      500,
      corsHeaders
    );
  }

  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return jsonResponse({ ok: false, error: 'Invalid JSON request payload.' }, 400, corsHeaders);
  }

  const rawPhone = String(body.phone ?? body.p_phone ?? '').trim();
  const rawOtp = String(body.otp_code ?? body.p_otp_code ?? body.otp ?? '').trim();
  const cleanDeviceId = String(body.device_id ?? body.p_device_id ?? '').trim();
  const cleanDeviceLabel =
    String(body.device_label ?? body.p_device_label ?? '').trim() || 'Registered Device';

  const { e164, digits, candidates } = buildPhoneCandidates(rawPhone);

  if (digits.length < 8 || digits.length > 15) {
    return jsonResponse(
      { ok: false, error: 'Enter a valid mobile number with country code.' },
      400,
      corsHeaders
    );
  }

  if (!OTP_REGEX.test(rawOtp)) {
    return jsonResponse(
      { ok: false, error: 'Enter the complete 6-digit OTP code.' },
      400,
      corsHeaders
    );
  }

  const adminClient = createClient(supabaseUrl, serviceRoleKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  });

  // 1. Find the latest active unverified OTP for this phone
  let otpRow: {
    id: string;
    phone: string;
    otp_code: string;
    expires_at: string;
    verified: boolean;
    attempts: number;
  } | null = null;

  const { data: exactOtpRows, error: otpQueryErr } = await adminClient
    .from('otp_verifications')
    .select('id, phone, otp_code, expires_at, verified, attempts')
    .in('phone', candidates)
    .eq('verified', false)
    .order('created_at', { ascending: false })
    .limit(1);

  if (otpQueryErr) {
    return jsonResponse(
      { ok: false, error: 'Unable to verify OTP at this time.' },
      500,
      corsHeaders
    );
  }

  if (exactOtpRows && exactOtpRows.length > 0) {
    otpRow = exactOtpRows[0];
  } else {
    // Fallback match for formatted phone strings in otp_verifications within last 15 min
    const fifteenMinAgo = new Date(Date.now() - 15 * 60 * 1000).toISOString();
    const { data: recentOtpRows } = await adminClient
      .from('otp_verifications')
      .select('id, phone, otp_code, expires_at, verified, attempts')
      .eq('verified', false)
      .gte('created_at', fifteenMinAgo)
      .order('created_at', { ascending: false })
      .limit(50);

    otpRow =
      (recentOtpRows || []).find((row) => matchesPhoneDigits(row.phone, digits)) || null;
  }

  if (!otpRow) {
    return jsonResponse(
      { ok: false, error: 'No active OTP found. Please request a new code.' },
      400,
      corsHeaders
    );
  }

  if ((otpRow.attempts || 0) >= 5) {
    return jsonResponse(
      { ok: false, error: 'Too many failed OTP attempts. Please request a new code.' },
      400,
      corsHeaders
    );
  }

  if (new Date(otpRow.expires_at).getTime() < Date.now()) {
    return jsonResponse(
      { ok: false, error: 'OTP has expired. Please request a new code.' },
      400,
      corsHeaders
    );
  }

  if (!timingSafeEqual(String(otpRow.otp_code).trim(), rawOtp)) {
    await adminClient
      .from('otp_verifications')
      .update({ attempts: (otpRow.attempts || 0) + 1 })
      .eq('id', otpRow.id);

    return jsonResponse({ ok: false, error: 'Invalid 6-digit OTP code.' }, 400, corsHeaders);
  }

  // 2. Locate matching user profile in public.users
  let userRow: {
    id: string;
    full_name: string | null;
    email: string | null;
    phone: string | null;
    role: string | null;
    is_active: boolean;
    onboarding_status: string | null;
    registered_device_id: string | null;
    registered_device_label: string | null;
  } | null = null;

  const { data: exactUsers } = await adminClient
    .from('users')
    .select(
      'id, full_name, email, phone, role, is_active, onboarding_status, registered_device_id, registered_device_label'
    )
    .in('phone', candidates)
    .limit(1);

  if (exactUsers && exactUsers.length > 0) {
    userRow = exactUsers[0];
  } else {
    const { data: allUsers } = await adminClient
      .from('users')
      .select(
        'id, full_name, email, phone, role, is_active, onboarding_status, registered_device_id, registered_device_label'
      );
    userRow = (allUsers || []).find((u) => matchesPhoneDigits(u.phone, digits)) || null;
  }

  if (!userRow) {
    return jsonResponse({ ok: false, error: 'Account not found.' }, 404, corsHeaders);
  }

  if (userRow.onboarding_status === 'pending') {
    return jsonResponse(
      {
        ok: false,
        error: 'Your onboarding application is pending Admin verification & approval.',
      },
      403,
      corsHeaders
    );
  }

  if (userRow.onboarding_status === 'rejected') {
    return jsonResponse(
      {
        ok: false,
        error: 'Your onboarding application was declined. Please contact HR.',
      },
      403,
      corsHeaders
    );
  }

  if (!userRow.is_active) {
    return jsonResponse(
      { ok: false, error: 'Account Inactive — Contact Admin.' },
      403,
      corsHeaders
    );
  }

  // 3. Atomically mark OTP as verified (prevents concurrent replay)
  const { data: consumedRows, error: consumeErr } = await adminClient
    .from('otp_verifications')
    .update({ verified: true })
    .eq('id', otpRow.id)
    .eq('verified', false)
    .select('id');

  if (consumeErr || !consumedRows || consumedRows.length === 0) {
    return jsonResponse(
      { ok: false, error: 'OTP has already been used. Please request a new code.' },
      400,
      corsHeaders
    );
  }

  // 4. Enforce single-device binding ONLY for staff accounts (never for admin)
  const normalizedRole = String(userRow.role || '').trim().toLowerCase();
  if (normalizedRole === 'staff' && cleanDeviceId) {
    const boundDeviceId = String(userRow.registered_device_id || '').trim();

    if (!boundDeviceId) {
      await adminClient
        .from('users')
        .update({
          registered_device_id: cleanDeviceId,
          registered_device_label: cleanDeviceLabel.slice(0, 80),
        })
        .eq('id', userRow.id);
    } else if (boundDeviceId !== cleanDeviceId) {
      const { data: pendingReqs } = await adminClient
        .from('device_change_requests')
        .select('id')
        .eq('user_id', userRow.id)
        .eq('requested_device_id', cleanDeviceId)
        .eq('status', 'pending')
        .order('created_at', { ascending: false })
        .limit(1);

      return jsonResponse(
        {
          ok: false,
          reason: 'device_mismatch',
          user_id: userRow.id,
          role: userRow.role,
          full_name: userRow.full_name || 'Employee',
          email: userRow.email || null,
          current_device_label:
            String(userRow.registered_device_label || '').trim() || 'Registered Device',
          pending_request_id: pendingReqs?.[0]?.id || null,
          message:
            'This account is locked to another device. Send a device change request to Admin.',
        },
        200,
        corsHeaders
      );
    }
  }

  // 5. Resolve or provision the matching Supabase Auth user and mint a magiclink token_hash
  let targetEmail = String(userRow.email || '').trim().toLowerCase();
  if (!targetEmail) {
    targetEmail = `staff.${digits}@tulsigreen.local`;
  }

  const { data: authUserLookup } = await adminClient.auth.admin.getUserById(userRow.id);

  if (authUserLookup?.user) {
    const existingAuthEmail = String(authUserLookup.user.email || '').trim().toLowerCase();
    if (existingAuthEmail) {
      targetEmail = existingAuthEmail;
    } else {
      await adminClient.auth.admin.updateUserById(userRow.id, {
        email: targetEmail,
        email_confirm: true,
      });
    }
  } else {
    // Ensure an auth.users record exists for this email before generating magiclink
    await adminClient.auth.admin.createUser({
      email: targetEmail,
      phone: e164,
      email_confirm: true,
      phone_confirm: true,
      user_metadata: {
        full_name: userRow.full_name || 'Employee',
        role: userRow.role || 'staff',
      },
    });
  }

  const { data: linkData, error: linkErr } = await adminClient.auth.admin.generateLink({
    type: 'magiclink',
    email: targetEmail,
  });

  const tokenHash = linkData?.properties?.hashed_token;
  if (linkErr || !tokenHash) {
    return jsonResponse(
      {
        ok: false,
        error: linkErr?.message || 'OTP verified, but unable to generate session token.',
      },
      500,
      corsHeaders
    );
  }

  return jsonResponse(
    {
      ok: true,
      token_hash: tokenHash,
      email: targetEmail,
      user_id: userRow.id,
      role: userRow.role,
      full_name: userRow.full_name,
    },
    200,
    corsHeaders
  );
});
