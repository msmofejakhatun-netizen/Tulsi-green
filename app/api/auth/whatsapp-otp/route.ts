import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';

const E164_REGEX = /^\+[1-9]\d{7,14}$/;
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
      { error: 'Supabase environment variables are not configured.' },
      { status: 500 }
    );
  }

  const webhookUrl = webhookRaw ? validateWebhookUrl(webhookRaw) : null;
  if (!webhookUrl) {
    return NextResponse.json(
      {
        error:
          'Custom WhatsApp OTP webhook URL is missing or invalid. Configure VITE_WHATSAPP_OTP_WEBHOOK_URL with a valid public HTTPS endpoint.',
      },
      { status: 400 }
    );
  }

  let body: { action?: string; phone?: string; otp?: string };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'Invalid request payload.' }, { status: 400 });
  }

  const action = body.action;
  const cleanedPhone = String(body.phone || '').replace(/[\s\-()]/g, '');

  if (!E164_REGEX.test(cleanedPhone)) {
    return NextResponse.json(
      { error: 'Enter a valid mobile number with country code (e.g., +919876543210).' },
      { status: 400 }
    );
  }

  const supabase = createClient(supabaseUrl, supabaseAnonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  if (action === 'send') {
    const { data, error } = await supabase.rpc('create_custom_otp', {
      p_phone: cleanedPhone,
      p_channel: 'whatsapp',
    });

    if (error) {
      return NextResponse.json(
        { error: error.message || 'Unable to generate WhatsApp OTP.' },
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
        { error: result?.error || 'Phone number is not registered or inactive.' },
        { status: 400 }
      );
    }

    try {
      const webhookRes = await fetch(webhookUrl.toString(), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          phone: cleanedPhone,
          otp: result.otp_code,
          channel: 'whatsapp',
          name: result.full_name || 'Employee',
          expires_in_minutes: 5,
        }),
        signal: AbortSignal.timeout(10000),
      });

      if (!webhookRes.ok) {
        return NextResponse.json(
          { error: `WhatsApp gateway returned status ${webhookRes.status}.` },
          { status: 502 }
        );
      }
    } catch {
      return NextResponse.json(
        { error: 'Failed to reach the configured WhatsApp OTP webhook.' },
        { status: 502 }
      );
    }

    return NextResponse.json({
      ok: true,
      message: 'WhatsApp OTP sent.',
      expires_at: result.expires_at,
    });
  }

  if (action === 'verify') {
    const otp = String(body.otp || '').trim();
    if (!OTP_REGEX.test(otp)) {
      return NextResponse.json(
        { error: 'Enter the 6-digit OTP code.' },
        { status: 400 }
      );
    }

    const { data, error } = await supabase.rpc('verify_custom_otp', {
      p_phone: cleanedPhone,
      p_otp: otp,
      p_channel: 'whatsapp',
    });

    if (error) {
      return NextResponse.json(
        { error: error.message || 'Unable to verify OTP.' },
        { status: 500 }
      );
    }

    const verifyResult = data as {
      ok?: boolean;
      error?: string;
      email?: string;
      user_id?: string;
    };

    if (!verifyResult?.ok || !verifyResult.email) {
      return NextResponse.json(
        { error: verifyResult?.error || 'Invalid or expired OTP.' },
        { status: 400 }
      );
    }

    // Establish a verified Supabase session cleanly when SUPABASE_SERVICE_ROLE_KEY is available
    if (serviceRoleKey) {
      const adminClient = createClient(supabaseUrl, serviceRoleKey, {
        auth: { persistSession: false, autoRefreshToken: false },
      });

      const { data: linkData, error: linkErr } = await adminClient.auth.admin.generateLink({
        type: 'magiclink',
        email: verifyResult.email,
      });

      const tokenHash = linkData?.properties?.hashed_token;
      if (!linkErr && tokenHash) {
        return NextResponse.json({
          ok: true,
          token_hash: tokenHash,
          email: verifyResult.email,
        });
      }
    }

    return NextResponse.json(
      {
        error:
          'OTP verified in otp_verifications, but Supabase session minting requires SUPABASE_SERVICE_ROLE_KEY on the server or native Supabase Twilio WhatsApp Auth (leave VITE_WHATSAPP_OTP_WEBHOOK_URL blank).',
      },
      { status: 422 }
    );
  }

  return NextResponse.json({ error: 'Unsupported action.' }, { status: 400 });
}
