import { getTodayLocalDate } from '@/lib/payroll';
import { supabase } from '@/lib/supabase';
import type {
  CompanySettings,
  EmployeeDocType,
  EmployeeDocument,
  HrLetterType,
  LetterContentJson,
  UserProfile,
} from '@/types/database';

export const DEFAULT_COMPANY_SETTINGS: CompanySettings = {
  id: 1,
  company_name: 'Tulsi Greens',
  address: 'Corporate Office, Business Park, India',
  phone: '+91 98765 43210',
  email: 'hr@tulsigreen.com',
  gst_cin: '',
  logo_url: null,
  signature_url: null,
  hr_name: 'HR Manager',
  hr_designation: 'Authorized Signatory',
};

export const LETTER_TYPE_LABELS: Record<HrLetterType, string> = {
  offer: 'Offer Letter',
  appointment: 'Appointment Letter',
  joining: 'Joining Confirmation Letter',
  experience: 'Experience & Relieving Letter',
};

export const DOC_TYPE_LABELS: Record<EmployeeDocType, string> = {
  aadhaar: 'Aadhaar Card / Govt ID',
  pan: 'PAN Card',
  photo: 'Profile Photo',
  resume: 'Resume / Experience Certificate',
  other: 'Additional Document',
};

/** Validates safe http/https URLs before rendering in img/a attributes */
export function isSafeHttpUrl(url: string | null | undefined): boolean {
  if (!url) return false;
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

/** Allowed file extension and size validator for KYC & company asset uploads */
export function validateUploadFile(
  file: File,
  allowedMimeTypes: string[],
  maxMb = 5
): { valid: boolean; error?: string; safeExt?: string } {
  if (file.size > maxMb * 1024 * 1024) {
    return { valid: false, error: `File "${file.name}" exceeds ${maxMb} MB limit.` };
  }
  if (!allowedMimeTypes.includes(file.type)) {
    return {
      valid: false,
      error: `Unsupported file type for "${file.name}". Allowed: ${allowedMimeTypes
        .map((m) => m.split('/')[1]?.toUpperCase())
        .join(', ')}.`,
    };
  }
  const extMap: Record<string, string> = {
    'image/jpeg': 'jpg',
    'image/png': 'png',
    'image/webp': 'webp',
    'application/pdf': 'pdf',
  };
  const safeExt = extMap[file.type] || 'bin';
  return { valid: true, safeExt };
}

export function getDisplayEmpCode(user: Pick<UserProfile, 'id' | 'emp_code'>): string {
  if (user.emp_code && user.emp_code.trim()) return user.emp_code.trim();
  const year = new Date().getFullYear();
  return `EMP-${year}-${user.id.slice(0, 4).toUpperCase()}`;
}

export function computeSalaryBreakup(baseSalary: number, salaryType: 'monthly' | 'hourly') {
  const safeBase = Math.max(0, Number(baseSalary || 0));
  const monthlyGross =
    salaryType === 'hourly' ? Math.round(safeBase * 8 * 26) : Math.round(safeBase);
  const basicSalary = Math.round(monthlyGross * 0.5);
  const hra = Math.round(monthlyGross * 0.25);
  const specialAllowance = Math.max(0, monthlyGross - basicSalary - hra);
  const standardDeductions = 0;
  const annualCtc = monthlyGross * 12;

  return {
    monthlyGross,
    annualCtc,
    basicSalary,
    hra,
    specialAllowance,
    standardDeductions,
  };
}

export function buildLetterContentJson(
  employee: UserProfile,
  letterType: HrLetterType,
  options?: {
    reportingManager?: string;
    probationDays?: number;
    workingHours?: string;
    relievingDate?: string;
    customRemarks?: string;
    branchName?: string;
  }
): LetterContentJson {
  const empCode = getDisplayEmpCode(employee);
  const breakup = computeSalaryBreakup(employee.base_salary, employee.salary_type);
  const today = getTodayLocalDate();
  const prefixMap: Record<HrLetterType, string> = {
    offer: 'OFR',
    appointment: 'APT',
    joining: 'JNG',
    experience: 'EXP',
  };
  const year = today.slice(0, 4);
  const refSuffix = employee.id.slice(0, 4).toUpperCase();

  return {
    reference_no: `TG/${prefixMap[letterType]}/${year}/${refSuffix}`,
    employee_name: employee.full_name,
    emp_code: empCode,
    employee_email: employee.email,
    employee_address: employee.address?.trim() || 'On file with HR Department',
    designation: employee.designation?.trim() || (employee.role === 'manager' ? 'Branch Manager' : 'Team Associate'),
    department: employee.department?.trim() || 'Operations',
    branch_name: options?.branchName || employee.branches?.name || 'Head Office',
    joining_date: employee.joining_date || today,
    relieving_date: options?.relievingDate || (letterType === 'experience' ? today : undefined),
    reporting_manager: options?.reportingManager?.trim() || 'Branch Operations Manager',
    probation_days: options?.probationDays ?? 90,
    working_hours: options?.workingHours?.trim() || '9 hours/day (including break, as per shift roster)',
    salary_type: employee.salary_type,
    monthly_gross: breakup.monthlyGross,
    annual_ctc: breakup.annualCtc,
    basic_salary: breakup.basicSalary,
    hra: breakup.hra,
    special_allowance: breakup.specialAllowance,
    standard_deductions: breakup.standardDeductions,
    custom_remarks: options?.customRemarks?.trim() || '',
  };
}

/**
 * Generates a deterministic 21x21 QR-like verification matrix from employee code + UUID
 * (pure client-side SVG — zero external URL dependencies).
 */
export function generateDeterministicQrMatrix(seedText: string): boolean[][] {
  const size = 21;
  const grid: boolean[][] = Array.from({ length: size }, () => Array(size).fill(false));

  const drawFinder = (r0: number, c0: number) => {
    for (let r = 0; r < 7; r++) {
      for (let c = 0; c < 7; c++) {
        const isBorder = r === 0 || r === 6 || c === 0 || c === 6;
        const isCenter = r >= 2 && r <= 4 && c >= 2 && c <= 4;
        grid[r0 + r][c0 + c] = isBorder || isCenter;
      }
    }
  };

  drawFinder(0, 0);
  drawFinder(0, size - 7);
  drawFinder(size - 7, 0);

  let hash = 2166136261;
  for (let i = 0; i < seedText.length; i++) {
    hash ^= seedText.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }

  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      const inTopLeft = r < 8 && c < 8;
      const inTopRight = r < 8 && c >= size - 8;
      const inBottomLeft = r >= size - 8 && c < 8;
      if (inTopLeft || inTopRight || inBottomLeft) continue;

      hash ^= (r * 31 + c * 17 + 7) & 0xff;
      hash = Math.imul(hash, 16777619);
      grid[r][c] = (hash >>> 28) % 2 === 0;
    }
  }

  return grid;
}

/** Generates deterministic barcode bar widths for an Employee Code */
export function generateBarcodeBars(code: string): number[] {
  const bars: number[] = [2, 1, 2, 1];
  for (let i = 0; i < code.length; i++) {
    const ch = code.charCodeAt(i);
    bars.push((ch % 3) + 1, ((ch >> 2) % 2) + 1, ((ch >> 4) % 3) + 1, 1);
  }
  bars.push(2, 1, 2);
  return bars;
}

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isValidUuid(value: string | null | undefined): value is string {
  return Boolean(value && UUID_REGEX.test(value.trim()));
}

/**
 * Extracts the relative object path inside the `employee-documents` bucket
 * from either a stored relative path (`orgId/empId/file.ext`) or a legacy
 * Supabase Storage URL (`/storage/v1/object/.../employee-documents/orgId/empId/file.ext`).
 */
export function extractEmployeeDocRelativePath(
  fileUrlOrPath: string | null | undefined
): string | null {
  if (!fileUrlOrPath) return null;
  const trimmed = fileUrlOrPath.trim();
  if (!trimmed) return null;

  const markers = [
    '/storage/v1/object/public/employee-documents/',
    '/storage/v1/object/sign/employee-documents/',
    '/storage/v1/object/authenticated/employee-documents/',
    '/object/public/employee-documents/',
    '/object/sign/employee-documents/',
    '/object/authenticated/employee-documents/',
  ];

  for (const marker of markers) {
    const idx = trimmed.indexOf(marker);
    if (idx !== -1) {
      const afterMarker = trimmed.slice(idx + marker.length).split('?')[0];
      try {
        return decodeURIComponent(afterMarker).replace(/^\/+/, '');
      } catch {
        return afterMarker.replace(/^\/+/, '');
      }
    }
  }

  if (/^https?:\/\//i.test(trimmed)) {
    return null;
  }

  return trimmed.replace(/^\/+/, '').replace(/^employee-documents\//, '');
}

/** Resolves a short-lived signed URL for a private `employee-documents` object (or passes safe https URLs through). */
export async function resolveEmployeeDocSignedUrl(
  fileUrlOrPath: string | null | undefined,
  expiresInSeconds = 3600
): Promise<string | null> {
  if (!fileUrlOrPath) return null;
  const relativePath = extractEmployeeDocRelativePath(fileUrlOrPath);
  if (relativePath) {
    const { data, error } = await supabase.storage
      .from('employee-documents')
      .createSignedUrl(relativePath, expiresInSeconds);
    if (!error && data?.signedUrl && isSafeHttpUrl(data.signedUrl)) {
      return data.signedUrl;
    }
    return null;
  }
  return isSafeHttpUrl(fileUrlOrPath) ? fileUrlOrPath : null;
}

/** Batch-resolves signed URLs for a list of `EmployeeDocument` records. */
export async function resolveEmployeeDocSignedUrls(
  docs: EmployeeDocument[],
  expiresInSeconds = 3600
): Promise<Record<string, string>> {
  const result: Record<string, string> = {};
  if (!docs.length) return result;

  const pathToDocIds = new Map<string, string[]>();
  for (const doc of docs) {
    const relPath = extractEmployeeDocRelativePath(doc.file_url);
    if (relPath) {
      const existing = pathToDocIds.get(relPath) || [];
      existing.push(doc.id);
      pathToDocIds.set(relPath, existing);
    } else if (isSafeHttpUrl(doc.file_url)) {
      result[doc.id] = doc.file_url;
    }
  }

  const paths = Array.from(pathToDocIds.keys());
  if (paths.length > 0) {
    const { data, error } = await supabase.storage
      .from('employee-documents')
      .createSignedUrls(paths, expiresInSeconds);

    if (!error && Array.isArray(data)) {
      data.forEach((entry, idx) => {
        const pathKey = entry.path || paths[idx];
        const signed = entry.signedUrl;
        if (signed && isSafeHttpUrl(signed)) {
          const docIds = pathToDocIds.get(pathKey) || [];
          docIds.forEach((docId) => {
            result[docId] = signed;
          });
        }
      });
    } else {
      // Fallback per-item signed URL resolution if batch call hits a partial failure
      await Promise.all(
        paths.map(async (relPath) => {
          const { data: singleData } = await supabase.storage
            .from('employee-documents')
            .createSignedUrl(relPath, expiresInSeconds);
          if (singleData?.signedUrl && isSafeHttpUrl(singleData.signedUrl)) {
            const docIds = pathToDocIds.get(relPath) || [];
            docIds.forEach((docId) => {
              result[docId] = singleData.signedUrl;
            });
          }
        })
      );
    }
  }

  return result;
}

/** Resolves the authoritative `(organizationId, employeeId)` UUID pair for tenant-scoped Storage paths. */
export async function resolveUploadTenantContext(
  employeeId: string,
  preferredOrgId?: string | null,
  fallbackOrgId?: string | null
): Promise<{ organizationId: string; employeeId: string }> {
  if (!isValidUuid(employeeId)) {
    throw new Error(
      `Invalid employee UUID ("${employeeId}"). Uploads require the employee's UUID, not an employee code.`
    );
  }

  let orgId: string | null = null;
  if (isValidUuid(preferredOrgId)) {
    orgId = preferredOrgId.trim();
  } else if (isValidUuid(fallbackOrgId)) {
    orgId = fallbackOrgId.trim();
  }

  if (!orgId) {
    const { data: empRow } = await supabase
      .from('users')
      .select('organization_id')
      .eq('id', employeeId)
      .maybeSingle();
    if (isValidUuid(empRow?.organization_id)) {
      orgId = empRow.organization_id.trim();
    }
  }

  if (!orgId) {
    const { data: myOrgId } = await supabase.rpc('get_my_org_id');
    if (typeof myOrgId === 'string' && isValidUuid(myOrgId)) {
      orgId = myOrgId.trim();
    }
  }

  if (!orgId) {
    throw new Error(
      'Organization UUID is missing for this employee. Ensure the employee belongs to an active organization before uploading documents.'
    );
  }

  return { organizationId: orgId, employeeId: employeeId.trim() };
}

export function buildEmployeeDocStoragePath(
  organizationId: string,
  employeeId: string,
  docType: EmployeeDocType,
  safeExt: string
): string {
  const uniqueSuffix =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? `${Date.now()}-${crypto.randomUUID().slice(0, 8)}`
      : `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  const uniqueFileName = `${docType}-${uniqueSuffix}.${safeExt}`;
  return `${organizationId}/${employeeId}/${uniqueFileName}`;
}

export interface UploadEmployeeDocResult {
  document: EmployeeDocument;
  filePath: string;
  organizationId: string;
  employeeId: string;
}

/**
 * Uploads an employee KYC/Vault file to the private `employee-documents` bucket using the
 * tenant-scoped relative path `${organizationId}/${employeeId}/${uniqueFileName}`,
 * then inserts metadata into `public.employee_documents` (cleaning up Storage on metadata failure).
 */
export async function uploadEmployeeDocumentToVault(params: {
  file: File;
  employeeId: string;
  preferredOrgId?: string | null;
  fallbackOrgId?: string | null;
  docType: EmployeeDocType;
  docNumber?: string;
  verifiedByAdmin?: boolean;
  allowedMimeTypes?: string[];
  maxMb?: number;
}): Promise<UploadEmployeeDocResult> {
  const allowedMimes = params.allowedMimeTypes ?? [
    'image/jpeg',
    'image/png',
    'image/webp',
    'application/pdf',
  ];
  const validation = validateUploadFile(params.file, allowedMimes, params.maxMb ?? 5);
  if (!validation.valid || !validation.safeExt) {
    throw new Error(validation.error || 'Unsupported file type or file too large.');
  }

  const { organizationId, employeeId } = await resolveUploadTenantContext(
    params.employeeId,
    params.preferredOrgId,
    params.fallbackOrgId
  );

  const filePath = buildEmployeeDocStoragePath(
    organizationId,
    employeeId,
    params.docType,
    validation.safeExt
  );

  console.info('[employee-documents] Starting tenant-scoped Storage upload', {
    bucket: 'employee-documents',
    organizationId,
    employeeId,
    filePath,
    docType: params.docType,
    fileName: params.file.name,
  });

  const { error: uploadErr } = await supabase.storage
    .from('employee-documents')
    .upload(filePath, params.file, {
      contentType: params.file.type,
      upsert: false,
    });

  if (uploadErr) {
    console.error('[employee-documents] Storage upload error (storage.objects INSERT)', {
      bucket: 'employee-documents',
      organizationId,
      employeeId,
      filePath,
      error: uploadErr,
    });
    throw new Error(
      `Storage upload error: ${uploadErr.message} (path: ${filePath}).`
    );
  }

  const optionalDocColumns = new Set(['doc_number', 'file_name', 'verified_by_admin']);
  const metadataPayload: Record<string, unknown> = {
    organization_id: organizationId,
    user_id: employeeId,
    doc_type: params.docType,
    file_name: params.file.name,
    file_url: filePath,
    verified_by_admin: Boolean(params.verifiedByAdmin),
  };
  const trimmedDocNumber = (params.docNumber || '').trim();
  if (trimmedDocNumber) {
    metadataPayload.doc_number = trimmedDocNumber;
  }

  const extractMissingColumn = (err: { message?: string | null } | null): string | null => {
    const msg = err?.message || '';
    const pgrstMatch = msg.match(
      /Could not find the '([^']+)' column of 'employee_documents'/i
    );
    if (pgrstMatch?.[1]) return pgrstMatch[1];
    const pgMatch = msg.match(
      /column "([^"]+)" of relation "employee_documents" does not exist/i
    );
    return pgMatch?.[1] ?? null;
  };

  let inserted: EmployeeDocument | null = null;
  let insertErr: { code?: string; message?: string; details?: string | null; hint?: string | null } | null =
    null;

  for (let attempt = 0; attempt <= optionalDocColumns.size; attempt += 1) {
    const res = await supabase
      .from('employee_documents')
      .insert(metadataPayload)
      .select('*')
      .single();

    if (!res.error && res.data) {
      inserted = res.data as EmployeeDocument;
      insertErr = null;
      break;
    }

    insertErr = res.error;
    const missingCol = extractMissingColumn(res.error);
    if (missingCol && optionalDocColumns.has(missingCol) && missingCol in metadataPayload) {
      console.warn(
        '[employee-documents] Optional metadata column absent from live schema; retrying insert without it',
        { missingCol, filePath }
      );
      delete metadataPayload[missingCol];
      continue;
    }
    break;
  }

  if (insertErr || !inserted) {
    console.error('[employee-documents] Metadata INSERT error; removing uploaded Storage object', {
      bucket: 'employee-documents',
      organizationId,
      employeeId,
      filePath,
      error: insertErr,
    });

    const { error: cleanupErr } = await supabase.storage
      .from('employee-documents')
      .remove([filePath]);
    if (cleanupErr) {
      console.warn('[employee-documents] Storage cleanup failed after metadata error', {
        filePath,
        cleanupErr,
      });
    }

    throw new Error(
      `Metadata insert error: ${insertErr?.message || 'Unable to save employee_documents row.'}`
    );
  }

  return {
    document: inserted as EmployeeDocument,
    filePath,
    organizationId,
    employeeId,
  };
}

