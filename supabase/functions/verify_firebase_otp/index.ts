import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { createRemoteJWKSet, jwtVerify } from 'https://esm.sh/jose@5';

const FIREBASE_JWKS = createRemoteJWKSet(
  new URL(
    'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com'
  )
);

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

  return { e164, digits, candidates: Array.from(set) };
}

function matchesPhoneDigits(
  storedPhone: string | null | undefined,
  targetDigits: string
): boolean {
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
  const firebaseProjectId = Deno.env.get('FIREBASE_PROJECT_ID')?.trim() || '';

  if (!supabaseUrl || !serviceRoleKey) {
    return jsonResponse(
      { ok: false, error: 'Supabase server authentication environment is not configured.' },
      500,
      corsHeaders
    );
  }

  if (!firebaseProjectId) {
    return jsonResponse(
      {
        ok: false,
        error:
          'FIREBASE_PROJECT_ID secret is not configured on the verify_firebase_otp Edge Function.',
      },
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

  const firebaseIdToken = String(body.firebaseIdToken ?? '').trim();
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

  if (!firebaseIdToken) {
    return jsonResponse(
      { ok: false, error: 'Missing firebaseIdToken in request.' },
      400,
      corsHeaders
    );
  }

  // 1. Cryptographically verify the Firebase ID Token against Google's official JWKS
  let verifiedPhoneNumber = '';
  try {
    const { payload } = await jwtVerify(firebaseIdToken, FIREBASE_JWKS, {
      issuer: `https://securetoken.google.com/${firebaseProjectId}`,
      audience: firebaseProjectId,
      algorithms: ['RS256'],
    });

    if (typeof payload.sub !== 'string' || !payload.sub.trim()) {
      return jsonResponse(
        { ok: false, error: 'Invalid Firebase token subject.' },
        401,
        corsHeaders
      );
    }

    verifiedPhoneNumber =
      typeof payload.phone_number === 'string' ? payload.phone_number.trim() : '';
  } catch {
    return jsonResponse(
      { ok: false, error: 'Invalid or expired Firebase authentication token.' },
      401,
      corsHeaders
    );
  }

  if (!verifiedPhoneNumber) {
    return jsonResponse(
      { ok: false, error: 'Verified Firebase token does not contain a phone number.' },
      400,
      corsHeaders
    );
  }

  const { e164, digits, candidates } = normalizePhone(verifiedPhoneNumber);
  if (digits.length < 8 || digits.length > 15) {
    return jsonResponse(
      { ok: false, error: 'Verified phone number format is invalid.' },
      400,
      corsHeaders
    );
  }

  const adminClient = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  // 2. Match user profile in public.users across normalized phone formats (+91..., 91..., 10-digit)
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
    return jsonResponse(
      { ok: false, error: 'This phone number is not registered. Contact your administrator.' },
      404,
      corsHeaders
    );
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
      { ok: false, error: 'Your onboarding application was declined. Please contact HR.' },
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

  const normalizedRole = String(userRow.role || 'staff').trim().toLowerCase();

  // 3. Enforce single-device lock ONLY for staff accounts (NEVER for admin)
  let boundDeviceId = normalizeDeviceVal(userRow.registered_device_id);

  if (normalizedRole === 'staff' && cleanDeviceId) {
    if (!boundDeviceId) {
      // First-time staff login: automatically bind current device & approve access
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
      // Different device detected: look up or automatically record a pending request for Admin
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
          role: normalizedRole,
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

  // 4. Sync auth.users metadata (role + device status) & mint magiclink token_hash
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
        role: normalizedRole,
        full_name: userRow.full_name || 'Employee',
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
        error: linkErr?.message || 'Phone verified, but unable to mint Supabase session token.',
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
      role: normalizedRole,
      user_id: userRow.id,
      full_name: userRow.full_name,
      device_bound: normalizedRole === 'staff' ? Boolean(boundDeviceId) : true,
      device_status: 'approved',
      user: {
        id: userRow.id,
        email: targetEmail,
        phone: userRow.phone || e164,
        full_name: userRow.full_name,
        role: normalizedRole,
      },
    },
    200,
    corsHeaders
  );
});
