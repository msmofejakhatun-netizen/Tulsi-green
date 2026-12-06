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

function normalizePhone(rawPhone: string): {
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

  const e164 =
    digits.length === 10
      ? `+91${digits}`
      : digits.length === 12 && digits.startsWith('91')
        ? `+${digits}`
        : cleaned.startsWith('+')
          ? `+${digits}`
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
  if (
    targetDigits.length === 12 &&
    targetDigits.startsWith('91') &&
    storedDigits === targetDigits.slice(2)
  ) {
    return true;
  }
  if (
    storedDigits.length === 12 &&
    storedDigits.startsWith('91') &&
    targetDigits === storedDigits.slice(2)
  ) {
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
  const normalizeDeviceVal = (raw: unknown): string => {
    const val = String(raw ?? '').trim();
    const lower = val.toLowerCase();
    if (!val || lower === 'null' || lower === 'undefined' || lower === 'none' || lower === 'n/a') {
      return '';
    }
    return val;
  };
  const cleanDeviceId = normalizeDeviceVal(body.device_id ?? body.p_device_id);
  const cleanDeviceLabel =
    String(body.device_label ?? body.p_device_label ?? '').trim() || 'Registered Device';

  const { e164, digits, candidates } = normalizePhone(rawPhone);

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

  // 1. Locate matching user profile in public.users across normalized phone formats (+91..., 91..., 10-digit)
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

  const normalizedRole = String(userRow.role || '').trim().toLowerCase();

  // 2. Single atomic OTP verification against otp_verifications (matching +91..., 91..., 10-digit)
  let otpVerified = false;
  const nowIso = new Date().toISOString();

  let unconsumedRows: Array<{
    id: string;
    phone: string;
    otp_code: string;
    expires_at: string;
    verified: boolean;
    attempts: number;
  }> = [];

  const { data: exactOtpRows, error: otpQueryErr } = await adminClient
    .from('otp_verifications')
    .select('id, phone, otp_code, expires_at, verified, attempts')
    .in('phone', candidates)
    .eq('verified', false)
    .order('created_at', { ascending: false })
    .limit(5);

  if (!otpQueryErr && exactOtpRows && exactOtpRows.length > 0) {
    unconsumedRows = exactOtpRows;
  } else if (!otpQueryErr) {
    // Fallback for formatted phone numbers stored in otp_verifications within last 15 min
    const fifteenMinAgo = new Date(Date.now() - 15 * 60 * 1000).toISOString();
    const { data: recentOtpRows } = await adminClient
      .from('otp_verifications')
      .select('id, phone, otp_code, expires_at, verified, attempts')
      .eq('verified', false)
      .gte('created_at', fifteenMinAgo)
      .order('created_at', { ascending: false })
      .limit(50);

    unconsumedRows = (recentOtpRows || []).filter((row) => matchesPhoneDigits(row.phone, digits));
  }

  if (unconsumedRows.length > 0) {
    const activeRows = unconsumedRows.filter(
      (row) => new Date(row.expires_at).getTime() >= Date.now()
    );

    if (activeRows.length === 0) {
      return jsonResponse(
        { ok: false, error: 'OTP has expired. Please request a new code.' },
        400,
        corsHeaders
      );
    }

    const latestActive = activeRows[0];
    if ((latestActive.attempts || 0) >= 5) {
      return jsonResponse(
        { ok: false, error: 'Too many failed OTP attempts. Please request a new code.' },
        400,
        corsHeaders
      );
    }

    const matchedRow = activeRows.find(
      (row) => (row.attempts || 0) < 5 && timingSafeEqual(String(row.otp_code).trim(), rawOtp)
    );

    if (!matchedRow) {
      await adminClient
        .from('otp_verifications')
        .update({ attempts: (latestActive.attempts || 0) + 1 })
        .eq('id', latestActive.id);

      return jsonResponse({ ok: false, error: 'Invalid 6-digit OTP code.' }, 400, corsHeaders);
    }

    // Atomically mark this OTP row as verified/used so it cannot be replayed
    const { data: consumedRows, error: consumeErr } = await adminClient
      .from('otp_verifications')
      .update({ verified: true })
      .eq('id', matchedRow.id)
      .eq('verified', false)
      .gte('expires_at', nowIso)
      .select('id');

    if (consumeErr || !consumedRows || consumedRows.length === 0) {
      return jsonResponse(
        { ok: false, error: 'OTP has already been used or expired. Please request a new code.' },
        400,
        corsHeaders
      );
    }

    otpVerified = true;
  } else {
    // Fallback for custom DB schemas where send-whatsapp-otp stores OTPs in a separate table verified by SQL RPC
    const { data: rpcData, error: rpcErr } = await adminClient.rpc('verify_whatsapp_otp', {
      p_phone: e164,
      p_otp_code: rawOtp,
      p_device_id: normalizedRole === 'staff' ? cleanDeviceId : '',
      p_device_label: cleanDeviceLabel,
    });

    if (rpcErr) {
      return jsonResponse(
        { ok: false, error: 'No active OTP found. Please request a new code.' },
        400,
        corsHeaders
      );
    }

    const rpcRes = rpcData as {
      ok?: boolean;
      reason?: string;
      error?: string;
      message?: string;
      user_id?: string;
      full_name?: string;
      email?: string;
      current_device_label?: string;
      pending_request_id?: string | null;
    } | null;

    if (!rpcRes || rpcRes.ok !== true) {
      if (normalizedRole === 'staff' && rpcRes?.reason === 'device_mismatch') {
        return jsonResponse(
          {
            ok: false,
            reason: 'device_mismatch',
            user_id: rpcRes.user_id || userRow.id,
            role: userRow.role,
            full_name: rpcRes.full_name || userRow.full_name || 'Employee',
            email: rpcRes.email || userRow.email || null,
            current_device_label:
              rpcRes.current_device_label ||
              String(userRow.registered_device_label || '').trim() ||
              'Registered Device',
            pending_request_id: rpcRes.pending_request_id || null,
            message:
              rpcRes.message ||
              'This account is locked to another device. Send a device change request to Admin.',
          },
          200,
          corsHeaders
        );
      }

      return jsonResponse(
        { ok: false, error: rpcRes?.error || rpcRes?.message || 'Invalid or expired OTP code.' },
        400,
        corsHeaders
      );
    }

    otpVerified = true;
  }

  if (!otpVerified) {
    return jsonResponse(
      { ok: false, error: 'Invalid or expired 6-digit OTP code.' },
      400,
      corsHeaders
    );
  }

  // 3. Enforce single-device binding ONLY for staff accounts (NEVER for admin)
  let boundDeviceId = normalizeDeviceVal(userRow.registered_device_id);

  if (normalizedRole === 'staff' && cleanDeviceId) {
    if (!boundDeviceId) {
      const { error: bindErr } = await adminClient
        .from('users')
        .update({
          registered_device_id: cleanDeviceId,
          registered_device_label: cleanDeviceLabel.slice(0, 80),
        })
        .eq('id', userRow.id);

      if (!bindErr) {
        boundDeviceId = cleanDeviceId;
      }
    } else if (boundDeviceId !== cleanDeviceId) {
      const { data: pendingReqs } = await adminClient
        .from('device_change_requests')
        .select('id')
        .eq('user_id', userRow.id)
        .eq('requested_device_id', cleanDeviceId)
        .eq('status', 'pending')
        .order('created_at', { ascending: false })
        .limit(1);

      let pendingRequestId: string | null = pendingReqs?.[0]?.id || null;

      if (!pendingRequestId) {
        const { data: insertedReq } = await adminClient
          .from('device_change_requests')
          .insert({
            user_id: userRow.id,
            requested_device_id: cleanDeviceId,
            requested_device_label: cleanDeviceLabel.slice(0, 80),
            status: 'pending',
          })
          .select('id')
          .single();
        pendingRequestId = insertedReq?.id || null;
      }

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
          pending_request_id: pendingRequestId,
          message:
            'Your device has changed. Admin approval is required to log in on this new device.',
        },
        200,
        corsHeaders
      );
    } else if (!String(userRow.registered_device_label || '').trim()) {
      await adminClient
        .from('users')
        .update({ registered_device_label: cleanDeviceLabel.slice(0, 80) })
        .eq('id', userRow.id);
    }
  }

  // 4. Immediately mint magiclink token_hash in the SAME atomic response
  let targetEmail = String(userRow.email || '').trim().toLowerCase();
  if (!targetEmail) {
    targetEmail = `staff.${digits}@tulsigreen.local`;
  }

  const { data: authUserLookup } = await adminClient.auth.admin.getUserById(userRow.id);
  const staffMetadataFields =
    normalizedRole === 'staff'
      ? {
          device_id: boundDeviceId || cleanDeviceId || null,
          device_status: 'approved',
        }
      : {
          device_status: 'approved',
        };

  if (authUserLookup?.user) {
    const existingAuthEmail = String(authUserLookup.user.email || '').trim().toLowerCase();
    if (existingAuthEmail) {
      targetEmail = existingAuthEmail;
    }
    const existingMeta =
      authUserLookup.user.user_metadata && typeof authUserLookup.user.user_metadata === 'object'
        ? authUserLookup.user.user_metadata
        : {};
    await adminClient.auth.admin.updateUserById(userRow.id, {
      email: targetEmail,
      email_confirm: true,
      user_metadata: {
        ...existingMeta,
        role: normalizedRole,
        full_name: userRow.full_name || existingMeta.full_name || 'Employee',
        ...staffMetadataFields,
      },
    });
  } else {
    await adminClient.auth.admin.createUser({
      id: userRow.id,
      email: targetEmail,
      phone: e164,
      email_confirm: true,
      phone_confirm: true,
      user_metadata: {
        full_name: userRow.full_name || 'Employee',
        role: normalizedRole,
        ...staffMetadataFields,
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
      user: {
        id: userRow.id,
        email: targetEmail,
        phone: userRow.phone || e164,
        full_name: userRow.full_name,
        role: userRow.role,
      },
    },
    200,
    corsHeaders
  );
});
