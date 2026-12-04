import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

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

function generateSixDigitOtp(): string {
  const buf = new Uint32Array(1);
  crypto.getRandomValues(buf);
  return String((buf[0] % 900000) + 100000);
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
  const { e164, digits, candidates } = normalizePhone(rawPhone);

  if (digits.length < 8 || digits.length > 15) {
    return jsonResponse(
      { ok: false, error: 'Enter a valid mobile number with country code.' },
      400,
      corsHeaders
    );
  }

  const adminClient = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  // Match active user by normalized phone variants (+919730629979, 919730629979, 9730629979)
  let userRow: {
    id: string;
    full_name: string | null;
    phone: string | null;
    is_active: boolean;
    onboarding_status: string | null;
  } | null = null;

  const { data: exactUsers } = await adminClient
    .from('users')
    .select('id, full_name, phone, is_active, onboarding_status')
    .in('phone', candidates)
    .limit(1);

  if (exactUsers && exactUsers.length > 0) {
    userRow = exactUsers[0];
  } else {
    const { data: allUsers } = await adminClient
      .from('users')
      .select('id, full_name, phone, is_active, onboarding_status');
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

  // Expire prior unverified OTPs across all matching phone formats
  await adminClient
    .from('otp_verifications')
    .update({ expires_at: new Date(Date.now() - 1000).toISOString() })
    .in('phone', candidates)
    .eq('verified', false);

  const otpCode = generateSixDigitOtp();
  const expiresAt = new Date(Date.now() + 5 * 60 * 1000).toISOString();

  // Always save canonical normalized E.164 phone (e.g. +919730629979)
  const { error: insertErr } = await adminClient.from('otp_verifications').insert({
    phone: e164,
    channel: 'whatsapp',
    otp_code: otpCode,
    expires_at: expiresAt,
    verified: false,
    attempts: 0,
  });

  if (insertErr) {
    return jsonResponse(
      { ok: false, error: 'Unable to store WhatsApp OTP.' },
      500,
      corsHeaders
    );
  }

  // Dispatch via Meta WhatsApp Cloud API or custom webhook configured in Supabase Edge Function secrets
  const waToken = Deno.env.get('WHATSAPP_ACCESS_TOKEN')?.trim() || '';
  const waPhoneNumberId = Deno.env.get('WHATSAPP_PHONE_NUMBER_ID')?.trim() || '';
  const waTemplateName = Deno.env.get('WHATSAPP_OTP_TEMPLATE_NAME')?.trim() || 'otp_verification';
  const waTemplateLang = Deno.env.get('WHATSAPP_OTP_TEMPLATE_LANG')?.trim() || 'en';
  const customWebhook = Deno.env.get('WHATSAPP_OTP_WEBHOOK_URL')?.trim() || '';

  const waRecipient = e164.replace(/^\+/, '');

  if (waToken && waPhoneNumberId) {
    const metaRes = await fetch(
      `https://graph.facebook.com/v21.0/${encodeURIComponent(waPhoneNumberId)}/messages`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${waToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          messaging_product: 'whatsapp',
          to: waRecipient,
          type: 'template',
          template: {
            name: waTemplateName,
            language: { code: waTemplateLang },
            components: [
              {
                type: 'body',
                parameters: [{ type: 'text', text: otpCode }],
              },
              {
                type: 'button',
                sub_type: 'url',
                index: '0',
                parameters: [{ type: 'text', text: otpCode }],
              },
            ],
          },
        }),
      }
    );

    if (!metaRes.ok) {
      return jsonResponse(
        { ok: false, error: `WhatsApp Cloud API returned status ${metaRes.status}.` },
        502,
        corsHeaders
      );
    }
  } else if (customWebhook) {
    const webhookRes = await fetch(customWebhook, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        phone: e164,
        otp: otpCode,
        channel: 'whatsapp',
        name: userRow.full_name || 'Employee',
        expires_in_minutes: 5,
      }),
    });

    if (!webhookRes.ok) {
      return jsonResponse(
        { ok: false, error: `WhatsApp gateway returned status ${webhookRes.status}.` },
        502,
        corsHeaders
      );
    }
  } else {
    return jsonResponse(
      {
        ok: false,
        error:
          'WhatsApp delivery secrets (WHATSAPP_ACCESS_TOKEN & WHATSAPP_PHONE_NUMBER_ID or WHATSAPP_OTP_WEBHOOK_URL) are not configured on the Edge Function.',
      },
      500,
      corsHeaders
    );
  }

  return jsonResponse(
    {
      ok: true,
      message: `6-digit WhatsApp OTP sent to ${e164}.`,
      expires_at: expiresAt,
    },
    200,
    corsHeaders
  );
});
