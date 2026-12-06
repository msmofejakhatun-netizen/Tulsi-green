import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import crypto from 'node:crypto';

const OTP_REGEX = /^\d{6}$/;

function isPrivateOrLoopbackHost(hostname: string): boolean {
  const lower = hostname.toLowerCase();
  if (
    lower === 'localhost' ||
    lower === '127.0.0.1' ||
    lower === '::1' ||
    lower === '0.0.0.0' ||
    lower.endsWith('.local')
  ) {
    return true;
  }

  // IPv4 private / link-local ranges
  const ipv4Match = lower.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4Match) {
    const [, a, b] = ipv4Match.map(Number);
    if (
      a === 10 ||
      a === 127 ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168)
    ) {
      return true;
    }
  }

  return false;
}

function validateWebhookUrl(rawUrl: string): URL | null {
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return null;
    }
    if (isPrivateOrLoopbackHost(parsed.hostname)) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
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

function safeEqualOtp(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export async function GET() {
  const webhookUrl = process.env.VITE_WHATSAPP_OTP_WEBHOOK_URL?.trim() || '';
  const valid = Boolean(webhookUrl && validateWebhookUrl(webhookUrl));
  return NextResponse.json({ webhookConfigured: valid });
}

export async function POST(req: NextRequest) {
  const supabaseUrl = process.env.VITE_SUPABASE_URL?.trim() || '';
  const supabaseAnonKey = process.env.VITE_SUPABASE_ANON_KEY?.trim() || '';
  const webhookRaw = process.env.VITE_WHATSAPP_OTP_WEBHOOK_URL?.trim() || '';
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() || '';

  if (!supabaseUrl || !supabaseAnonKey) {
    return NextResponse.json(
      { ok: false, error: 'Supabase environment variables are not configured.' },
      { status: 500 }
    );
  }

  const webhookUrl = webhookRaw ? validateWebhookUrl(webhookRaw) : null;

  let body: {
    action?: string;
    phone?: string;
    otp?: string;
    otp_code?: string;
    device_id?: string;
    device_label?: string;
  };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ ok: false, error: 'Invalid request payload.' }, { status: 400 });
  }

  const action = body.action;
  const rawPhone = String(body.phone || '').trim();
  const { e164, digits, candidates } = normalizePhone(rawPhone);

  if (digits.length < 8 || digits.length > 15) {
    return NextResponse.json(
      { ok: false, error: 'Enter a valid mobile number with country code (e.g., +919876543210).' },
      { status: 400 }
    );
  }

  const supabase = createClient(supabaseUrl, supabaseAnonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  if (action === 'send') {
    if (!webhookUrl) {
      return NextResponse.json(
        {
          ok: false,
          error:
            'Custom WhatsApp OTP webhook URL is missing or invalid. Configure VITE_WHATSAPP_OTP_WEBHOOK_URL with a valid public HTTPS endpoint.',
        },
        { status: 400 }
      );
    }

    const { data, error } = await supabase.rpc('create_custom_otp', {
      p_phone: e164,
      p_channel: 'whatsapp',
    });

    if (error) {
      return NextResponse.json(
        { ok: false, error: error.message || 'Unable to generate WhatsApp OTP.' },
        { status: 500 }
      );
    }

    const result = data as {
      ok?: boolean;
      error?: string;
      otp_code?: string;
      full_name?: string;
      expires_at?: string;
    };

    if (!result?.ok || !result.otp_code) {
      return NextResponse.json(
        { ok: false, error: result?.error || 'Phone number is not registered or inactive.' },
        { status: 400 }
      );
    }

    try {
      const webhookRes = await fetch(webhookUrl.toString(), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          phone: e164,
          otp: result.otp_code,
          channel: 'whatsapp',
          name: result.full_name || 'Employee',
          expires_in_minutes: 5,
        }),
        signal: AbortSignal.timeout(10000),
      });

      if (!webhookRes.ok) {
        return NextResponse.json(
          { ok: false, error: `WhatsApp gateway returned status ${webhookRes.status}.` },
          { status: 502 }
        );
      }
    } catch {
      return NextResponse.json(
        { ok: false, error: 'Failed to reach the configured WhatsApp OTP webhook.' },
        { status: 502 }
      );
    }

    return NextResponse.json({
      ok: true,
      message: `6-digit WhatsApp OTP sent to ${e164}.`,
      expires_at: result.expires_at,
    });
  }

  // Single atomic flow: verify unconsumed OTP + enforce staff-only device lock + mint magiclink token_hash
  if (action === 'verify_whatsapp_otp' || action === 'verify') {
    const otp = String(body.otp_code ?? body.otp ?? '').trim();
    const cleanDeviceId = String(body.device_id || '').trim();
    const cleanDeviceLabel = String(body.device_label || '').trim() || 'Registered Device';

    if (!OTP_REGEX.test(otp)) {
      return NextResponse.json(
        { ok: false, error: 'Enter the complete 6-digit OTP code.' },
        { status: 400 }
      );
    }

    if (!serviceRoleKey) {
      return NextResponse.json(
        {
          ok: false,
          error:
            'Deploy the verify_whatsapp_otp Supabase Edge Function or configure SUPABASE_SERVICE_ROLE_KEY on the server to mint authenticated sessions.',
        },
        { status: 422 }
      );
    }

    const adminClient = createClient(supabaseUrl, serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    // 1. Resolve user profile across normalized phone formats (+91..., 91..., 10-digit)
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
      return NextResponse.json({ ok: false, error: 'Account not found.' }, { status: 404 });
    }

    if (userRow.onboarding_status === 'pending') {
      return NextResponse.json(
        {
          ok: false,
          error: 'Your onboarding application is pending Admin verification & approval.',
        },
        { status: 403 }
      );
    }

    if (userRow.onboarding_status === 'rejected') {
      return NextResponse.json(
        { ok: false, error: 'Your onboarding application was declined. Please contact HR.' },
        { status: 403 }
      );
    }

    if (!userRow.is_active) {
      return NextResponse.json(
        { ok: false, error: 'Account Inactive — Contact Admin.' },
        { status: 403 }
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
      const fifteenMinAgo = new Date(Date.now() - 15 * 60 * 1000).toISOString();
      const { data: recentOtpRows } = await adminClient
        .from('otp_verifications')
        .select('id, phone, otp_code, expires_at, verified, attempts')
        .eq('verified', false)
        .gte('created_at', fifteenMinAgo)
        .order('created_at', { ascending: false })
        .limit(50);

      unconsumedRows = (recentOtpRows || []).filter((row) =>
        matchesPhoneDigits(row.phone, digits)
      );
    }

    if (unconsumedRows.length > 0) {
      const activeRows = unconsumedRows.filter(
        (row) => new Date(row.expires_at).getTime() >= Date.now()
      );

      if (activeRows.length === 0) {
        return NextResponse.json(
          { ok: false, error: 'OTP has expired. Please request a new code.' },
          { status: 400 }
        );
      }

      const latestActive = activeRows[0];
      if ((latestActive.attempts || 0) >= 5) {
        return NextResponse.json(
          { ok: false, error: 'Too many failed OTP attempts. Please request a new code.' },
          { status: 400 }
        );
      }

      const matchedRow = activeRows.find(
        (row) => (row.attempts || 0) < 5 && safeEqualOtp(String(row.otp_code).trim(), otp)
      );

      if (!matchedRow) {
        await adminClient
          .from('otp_verifications')
          .update({ attempts: (latestActive.attempts || 0) + 1 })
          .eq('id', latestActive.id);

        return NextResponse.json(
          { ok: false, error: 'Invalid 6-digit OTP code.' },
          { status: 400 }
        );
      }

      // Atomically mark OTP verified/used in the same request
      const { data: consumedRows, error: consumeErr } = await adminClient
        .from('otp_verifications')
        .update({ verified: true })
        .eq('id', matchedRow.id)
        .eq('verified', false)
        .gte('expires_at', nowIso)
        .select('id');

      if (consumeErr || !consumedRows || consumedRows.length === 0) {
        return NextResponse.json(
          { ok: false, error: 'OTP has already been used or expired. Please request a new code.' },
          { status: 400 }
        );
      }

      otpVerified = true;
    } else {
      // Single-request fallback if send-whatsapp-otp stores OTPs in a custom table handled by SQL RPC
      const rpcPhoneCandidates = Array.from(
        new Set([e164, digits, digits.length === 12 && digits.startsWith('91') ? digits.slice(2) : e164])
      );
      let lastRpcError = 'No active OTP found. Please request a new code.';

      for (const candidatePhone of rpcPhoneCandidates) {
        const { data: rpcData, error: rpcErr } = await adminClient.rpc('verify_whatsapp_otp', {
          p_phone: candidatePhone,
          p_otp_code: otp,
          p_device_id: normalizedRole === 'staff' ? cleanDeviceId : '',
          p_device_label: cleanDeviceLabel,
        });

        if (rpcErr) {
          break;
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

        if (rpcRes?.ok === true) {
          otpVerified = true;
          break;
        }

        if (normalizedRole === 'staff' && rpcRes?.reason === 'device_mismatch') {
          return NextResponse.json(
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
            { status: 200 }
          );
        }

        lastRpcError = rpcRes?.error || rpcRes?.message || lastRpcError;
        // If code itself was invalid or expired, do not retry other phone variants
        if (
          lastRpcError.toLowerCase().includes('invalid') ||
          lastRpcError.toLowerCase().includes('expired') ||
          lastRpcError.toLowerCase().includes('attempts')
        ) {
          break;
        }
      }

      if (!otpVerified) {
        return NextResponse.json({ ok: false, error: lastRpcError }, { status: 400 });
      }
    }

    // 3. Enforce single-device lock ONLY for staff accounts (NEVER for admin)
    if (normalizedRole === 'staff' && cleanDeviceId) {
      const rawBound = String(userRow.registered_device_id || '').trim();
      const rawLower = rawBound.toLowerCase();
      const boundDeviceId =
        !rawBound ||
        rawLower === 'null' ||
        rawLower === 'undefined' ||
        rawLower === 'none' ||
        rawLower === 'n/a'
          ? ''
          : rawBound;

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

        return NextResponse.json(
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
          { status: 200 }
        );
      }
    }

    // 4. Immediately mint magiclink token_hash in the SAME request (no second OTP lookup)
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
      return NextResponse.json(
        { ok: false, error: linkErr?.message || 'Unable to generate session link.' },
        { status: 500 }
      );
    }

    return NextResponse.json({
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
    });
  }

  return NextResponse.json({ ok: false, error: 'Unsupported action.' }, { status: 400 });
}
