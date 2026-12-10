import { supabase } from '@/lib/supabase';
import { validateUploadFile } from '@/lib/hr-letters';
import type {
  AdvancePaymentMode,
  AdvanceStatus,
  StaffAdvance,
} from '@/types/database';

export const ADVANCE_PAYMENT_MODES: AdvancePaymentMode[] = [
  'Cash',
  'UPI',
  'Bank Transfer',
];

export const ADVANCE_ALLOWED_MIME_TYPES = [
  'image/jpeg',
  'image/png',
  'image/webp',
];

const MIME_TO_EXT: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
};

export function validateAdvanceImage(fileOrBlob: File | Blob): {
  valid: boolean;
  error?: string;
  safeExt: string;
  mimeType: string;
} {
  if (fileOrBlob instanceof File) {
    const res = validateUploadFile(fileOrBlob, ADVANCE_ALLOWED_MIME_TYPES, 5);
    return {
      valid: res.valid,
      error: res.error,
      safeExt: res.safeExt || 'jpg',
      mimeType: fileOrBlob.type || 'image/jpeg',
    };
  }

  const maxBytes = 5 * 1024 * 1024;
  if (fileOrBlob.size > maxBytes) {
    return {
      valid: false,
      error: 'Captured image exceeds 5 MB limit.',
      safeExt: 'jpg',
      mimeType: fileOrBlob.type || 'image/jpeg',
    };
  }

  const mimeType = fileOrBlob.type || 'image/jpeg';
  if (!ADVANCE_ALLOWED_MIME_TYPES.includes(mimeType)) {
    return {
      valid: false,
      error: 'Only JPEG, PNG, or WebP images are allowed for advance proofs.',
      safeExt: 'jpg',
      mimeType,
    };
  }

  return {
    valid: true,
    safeExt: MIME_TO_EXT[mimeType] || 'jpg',
    mimeType,
  };
}

/**
 * Uploads an advance photo proof to Supabase Storage bucket `advance-proofs`.
 * Uses tenant-scoped relative path: <organizationIdOrUserId>/<userId>/<timestamp>-<rand>.<ext>
 */
export async function uploadAdvanceProof(
  fileOrBlob: File | Blob,
  options: {
    organizationId?: string | null;
    userId: string;
  }
): Promise<string> {
  const check = validateAdvanceImage(fileOrBlob);
  if (!check.valid) {
    throw new Error(check.error || 'Invalid advance proof image.');
  }

  const tenantFolder = options.organizationId?.trim() || options.userId;
  const randomSuffix = Math.random().toString(36).slice(2, 10);
  const objectPath = `${tenantFolder}/${options.userId}/${Date.now()}-${randomSuffix}.${check.safeExt}`;

  const { error: uploadError } = await supabase.storage
    .from('advance-proofs')
    .upload(objectPath, fileOrBlob, {
      contentType: check.mimeType,
      upsert: true,
    });

  if (uploadError) {
    throw new Error(`Photo proof upload failed: ${uploadError.message}`);
  }

  const { data } = supabase.storage.from('advance-proofs').getPublicUrl(objectPath);
  if (!data?.publicUrl) {
    throw new Error('Unable to generate public URL for uploaded advance proof.');
  }

  return data.publicUrl;
}

/**
 * Formats Error instances and Supabase/PostgREST error objects cleanly
 * so UI banners display exact error.message and error.details.
 */
export function formatSupabaseError(err: unknown, fallback: string): string {
  if (err instanceof Error && err.message) {
    return err.message;
  }
  if (err && typeof err === 'object') {
    const rec = err as {
      message?: unknown;
      details?: unknown;
      hint?: unknown;
      code?: unknown;
    };
    const parts: string[] = [];
    if (typeof rec.message === 'string' && rec.message.trim()) {
      parts.push(rec.message.trim());
    }
    if (typeof rec.details === 'string' && rec.details.trim()) {
      parts.push(rec.details.trim());
    } else if (typeof rec.hint === 'string' && rec.hint.trim()) {
      parts.push(rec.hint.trim());
    }
    if (parts.length > 0) {
      return parts.join(' — ');
    }
  }
  return fallback;
}

export function formatAdvanceDate(dateStr: string): string {
  if (!dateStr) return '—';
  const parsed = new Date(`${dateStr.slice(0, 10)}T00:00:00`);
  if (Number.isNaN(parsed.getTime())) return dateStr;
  return parsed.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

export function getAdvanceStatusStyle(
  status: AdvanceStatus,
  theme: 'dark' | 'light' = 'dark'
): {
  label: string;
  badgeClass: string;
} {
  if (theme === 'light') {
    switch (status) {
      case 'approved':
        return {
          label: 'Approved',
          badgeClass: 'bg-emerald-50 text-[#15803D] border-emerald-200',
        };
      case 'deducted':
        return {
          label: 'Deducted',
          badgeClass: 'bg-slate-100 text-slate-700 border-slate-200',
        };
      case 'rejected':
        return {
          label: 'Rejected',
          badgeClass: 'bg-red-50 text-[#A31C1B] border-red-200',
        };
      default:
        return {
          label: 'Pending',
          badgeClass: 'bg-amber-50 text-amber-800 border-amber-200',
        };
    }
  }

  switch (status) {
    case 'approved':
      return {
        label: 'Approved',
        badgeClass: 'bg-[#0F3322] text-[#6EE7B7] border-[#4D7C3E]/40',
      };
    case 'deducted':
      return {
        label: 'Deducted',
        badgeClass: 'bg-[#242424] text-[#D1D5DB] border-white/[0.1]',
      };
    case 'rejected':
      return {
        label: 'Rejected',
        badgeClass: 'bg-[#A31C1B]/25 text-[#FCA5A5] border-[#A31C1B]/45',
      };
    default:
      return {
        label: 'Pending',
        badgeClass: 'bg-amber-950/75 text-amber-300 border-amber-500/35',
      };
  }
}

export function getPaymentModeStyle(
  mode: AdvancePaymentMode,
  theme: 'dark' | 'light' = 'dark'
): string {
  if (theme === 'light') {
    switch (mode) {
      case 'Cash':
        return 'bg-emerald-50 text-[#15803D] border-emerald-200';
      case 'UPI':
        return 'bg-indigo-50 text-indigo-700 border-indigo-200';
      case 'Bank Transfer':
        return 'bg-sky-50 text-[#0E68B3] border-sky-200';
      default:
        return 'bg-slate-100 text-slate-700 border-slate-200';
    }
  }

  switch (mode) {
    case 'Cash':
      return 'bg-[#0F3322] text-[#86EFAC] border-[#4D7C3E]/40';
    case 'UPI':
      return 'bg-indigo-950/70 text-indigo-300 border-indigo-500/35';
    case 'Bank Transfer':
      return 'bg-sky-950/70 text-sky-300 border-sky-500/35';
    default:
      return 'bg-[#242424] text-[#D1D5DB] border-white/[0.1]';
  }
}

export function summarizeAdvances(advances: StaffAdvance[], currentMonthYear: string) {
  let totalGivenThisMonth = 0;
  let pendingDeduction = 0;
  let pendingRequestsCount = 0;
  let pendingRequestsAmount = 0;

  for (const adv of advances) {
    const amt = Number(adv.amount || 0);
    if (
      (adv.status === 'approved' || adv.status === 'deducted') &&
      adv.advance_date.slice(0, 7) === currentMonthYear
    ) {
      totalGivenThisMonth += amt;
    }
    if (adv.status === 'approved') {
      pendingDeduction += amt;
    }
    if (adv.status === 'pending') {
      pendingRequestsCount += 1;
      pendingRequestsAmount += amt;
    }
  }

  return {
    totalGivenThisMonth,
    pendingDeduction,
    pendingRequestsCount,
    pendingRequestsAmount,
  };
}
