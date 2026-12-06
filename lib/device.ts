import { supabase } from '@/lib/supabase';
import type { UserRole } from '@/types/database';

const DEVICE_ID_STORAGE_KEY = 'tulsi_device_id';
const LEGACY_DEVICE_ID_STORAGE_KEY = 'tg_registered_device_id';

let inMemoryFallbackDeviceId = '';

export interface DeviceAccessCheckResult {
  ok: boolean;
  reason?: 'not_found' | 'inactive' | 'device_mismatch' | string;
  user_id?: string;
  role?: UserRole;
  full_name?: string;
  device_bound?: boolean;
  device_status?: 'approved' | 'pending' | 'rejected' | string;
  current_device_label?: string;
  pending_request_id?: string | null;
  message?: string;
}

export interface ResolveDeviceRequestResult {
  ok: boolean;
  approved?: boolean;
  error?: string;
}

/**
 * Normalizes a stored device ID from DB or user metadata.
 * Treats null, undefined, empty strings, and sentinel strings ("null", "undefined", "none", "n/a")
 * as unbound ('').
 */
export function normalizeStoredDeviceId(raw?: string | null): string {
  const trimmed = String(raw ?? '').trim();
  if (!trimmed) return '';
  const lower = trimmed.toLowerCase();
  if (lower === 'null' || lower === 'undefined' || lower === 'none' || lower === 'n/a') {
    return '';
  }
  return trimmed;
}

function generateOpaqueDeviceId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `tulsi-dev-${crypto.randomUUID()}`;
  }
  const bytes = new Uint8Array(16);
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i += 1) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `tulsi-dev-${hex}`;
}

/**
 * Returns a persistent, opaque browser/PWA device identifier (`tulsi_device_id` in localStorage).
 * Migrates any pre-existing `tg_registered_device_id` value so already-bound devices stay valid
 * across page reloads and browser restarts.
 */
export function getOrCreateDeviceId(): string {
  if (typeof window === 'undefined') return '';
  try {
    const existing = normalizeStoredDeviceId(
      window.localStorage.getItem(DEVICE_ID_STORAGE_KEY)
    );
    if (existing.length >= 8 && existing.length <= 128) {
      inMemoryFallbackDeviceId = existing;
      try {
        window.localStorage.setItem(LEGACY_DEVICE_ID_STORAGE_KEY, existing);
      } catch {
        // Ignore mirror failure
      }
      return existing;
    }

    const legacy = normalizeStoredDeviceId(
      window.localStorage.getItem(LEGACY_DEVICE_ID_STORAGE_KEY)
    );
    if (legacy.length >= 8 && legacy.length <= 128) {
      inMemoryFallbackDeviceId = legacy;
      window.localStorage.setItem(DEVICE_ID_STORAGE_KEY, legacy);
      return legacy;
    }

    const created = inMemoryFallbackDeviceId || generateOpaqueDeviceId();
    inMemoryFallbackDeviceId = created;
    window.localStorage.setItem(DEVICE_ID_STORAGE_KEY, created);
    try {
      window.localStorage.setItem(LEGACY_DEVICE_ID_STORAGE_KEY, created);
    } catch {
      // Ignore mirror failure
    }
    return created;
  } catch {
    if (!inMemoryFallbackDeviceId) {
      inMemoryFallbackDeviceId = generateOpaqueDeviceId();
    }
    return inMemoryFallbackDeviceId;
  }
}

/**
 * Captures a readable device label (platform / browser / mobile/PWA info)
 * for display on device mismatch alerts and Admin approval cards.
 */
export function getReadableDeviceLabel(): string {
  if (typeof navigator === 'undefined') return 'Web Browser';
  const ua = navigator.userAgent || '';

  let browser = 'Browser';
  if (/Edg\//i.test(ua)) browser = 'Edge';
  else if (/OPR\//i.test(ua) || /Opera/i.test(ua)) browser = 'Opera';
  else if (/Firefox\//i.test(ua)) browser = 'Firefox';
  else if (/SamsungBrowser\//i.test(ua)) browser = 'Samsung Internet';
  else if (/CriOS\//i.test(ua) || (/Chrome\//i.test(ua) && !/Edg\//i.test(ua))) browser = 'Chrome';
  else if (/Safari\//i.test(ua)) browser = 'Safari';

  let os = 'Device';
  let formFactor = 'Desktop';
  if (/iPhone/i.test(ua)) {
    os = 'iPhone';
    formFactor = 'Mobile';
  } else if (/iPad/i.test(ua)) {
    os = 'iPad';
    formFactor = 'Tablet';
  } else if (/Android/i.test(ua)) {
    os = 'Android';
    formFactor = /Mobile/i.test(ua) ? 'Mobile' : 'Tablet';
  } else if (/Windows/i.test(ua)) {
    os = 'Windows';
  } else if (/Macintosh|Mac OS X/i.test(ua)) {
    os = 'macOS';
  } else if (/Linux/i.test(ua)) {
    os = 'Linux';
  }

  const isStandalone =
    typeof window !== 'undefined' &&
    (window.matchMedia?.('(display-mode: standalone)').matches ||
      Boolean((navigator as Navigator & { standalone?: boolean }).standalone));

  const mode = isStandalone ? `${formFactor} PWA` : formFactor;
  return `${browser} · ${os} (${mode})`.slice(0, 80);
}

/**
 * Checks whether the current device is authorized for the given user email or phone
 * via the server-side `check_user_device_access` RPC.
 */
export async function checkUserDeviceAccess(params: {
  email?: string | null;
  phone?: string | null;
  deviceId?: string;
}): Promise<DeviceAccessCheckResult> {
  const deviceId = normalizeStoredDeviceId(params.deviceId) || getOrCreateDeviceId();
  const { data, error } = await supabase.rpc('check_user_device_access', {
    p_phone: params.phone?.trim() || null,
    p_email: params.email?.trim().toLowerCase() || null,
    p_device_id: deviceId,
  });

  if (error) {
    throw new Error(
      `Device verification failed: ${error.message}. Ensure the device lock SQL migration has been applied.`
    );
  }

  return (
    (data as DeviceAccessCheckResult) || {
      ok: false,
      reason: 'unknown',
      message: 'Unable to verify device access.',
    }
  );
}

/**
 * Automatically binds the current device for a first-time staff login (when no device is saved yet)
 * using the authenticated `bind_first_staff_device` RPC (falling back to `check_user_device_access`
 * and Auth `user_metadata`), ensuring first-time login never triggers a mismatch block.
 */
export async function bindFirstTimeDevice(params: {
  email?: string | null;
  phone?: string | null;
  deviceId?: string;
  deviceLabel?: string;
}): Promise<void> {
  const deviceId = normalizeStoredDeviceId(params.deviceId) || getOrCreateDeviceId();
  const deviceLabel = (params.deviceLabel || getReadableDeviceLabel()).trim().slice(0, 80);
  if (!deviceId) return;

  let boundOnServer = false;

  try {
    const { data, error } = await supabase.rpc('bind_first_staff_device', {
      p_device_id: deviceId,
      p_device_label: deviceLabel || 'Registered Device',
    });
    if (!error && data && (data as { ok?: boolean }).ok === true) {
      boundOnServer = true;
    }
  } catch {
    // RPC may not exist yet on older DB deployments — fall through to check_user_device_access
  }

  if (!boundOnServer) {
    try {
      const access = await checkUserDeviceAccess({
        email: params.email,
        phone: params.phone,
        deviceId,
      });
      if (access.ok) {
        boundOnServer = true;
      }
    } catch {
      // Non-blocking fallback for older DB deployments
    }
  }

  try {
    await supabase.auth.updateUser({
      data: {
        device_id: deviceId,
        device_status: 'approved',
      },
    });
  } catch {
    // Non-blocking metadata sync
  }
}

/**
 * Best-effort sync of `registered_device_label` to `public.users` right after login
 * when the first-login RPC bound `registered_device_id` but left `registered_device_label` blank.
 */
export async function syncRegisteredDeviceLabel(
  userId: string,
  currentLabel?: string | null
): Promise<void> {
  if (currentLabel && currentLabel.trim()) return;
  const label = getReadableDeviceLabel();
  if (!label) return;
  try {
    await supabase
      .from('users')
      .update({ registered_device_label: label })
      .eq('id', userId);
  } catch {
    // Non-blocking: staff RLS may not allow direct public.users UPDATE
  }
}

export interface SubmitDeviceRequestResult {
  ok: boolean;
  request_id?: string | null;
  id?: string | null;
  message?: string;
  error?: string;
}

/**
 * Submits a pending device change request (`status = 'pending'`) via server-side RPC
 * so unauthenticated users blocked at login can safely request device approval.
 */
export async function submitDeviceChangeRequest(params: {
  phone?: string | null;
  email?: string | null;
  deviceId?: string;
  deviceLabel?: string;
}): Promise<{ ok: boolean; requestId: string; message?: string }> {
  const deviceId = normalizeStoredDeviceId(params.deviceId) || getOrCreateDeviceId();
  const deviceLabel = (params.deviceLabel || getReadableDeviceLabel()).trim().slice(0, 80);

  const { data, error } = await supabase.rpc('submit_device_change_request', {
    p_phone: params.phone?.trim() || null,
    p_email: params.email?.trim().toLowerCase() || null,
    p_device_id: deviceId,
    p_device_label: deviceLabel || 'New Device',
  });

  if (error) {
    throw new Error(error.message || 'Unable to submit device change request.');
  }

  const parsed = (data as SubmitDeviceRequestResult | null) ?? null;
  if (!parsed || parsed.ok !== true) {
    throw new Error(
      parsed?.error || parsed?.message || 'Unable to submit device change request.'
    );
  }

  return {
    ok: true,
    requestId: parsed.request_id || parsed.id || 'submitted',
    message: parsed.message,
  };
}

/**
 * Approves or rejects a pending device change request via the server-side RPC.
 */
export async function resolveDeviceChangeRequest(
  requestId: string,
  approve: boolean
): Promise<ResolveDeviceRequestResult> {
  const { data, error } = await supabase.rpc('resolve_device_change_request', {
    p_request_id: requestId,
    p_approve: approve,
  });

  if (error) {
    throw new Error(error.message || 'Unable to resolve device change request.');
  }

  const parsed = (data as ResolveDeviceRequestResult) || { ok: false, error: 'Unknown error' };
  if (!parsed.ok) {
    throw new Error(parsed.error || 'Unable to resolve device change request.');
  }
  return parsed;
}
