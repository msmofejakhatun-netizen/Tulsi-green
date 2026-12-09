'use client';

import React, { useEffect, useState, useCallback, useMemo } from 'react';
import {
  UserPlus,
  Search,
  Edit3,
  X,
  Loader2,
  AlertCircle,
  CheckCircle2,
  Eye,
  EyeOff,
  FileCheck2,
  ExternalLink,
  Upload,
  ShieldCheck,
  UserCheck,
  UserX,
  FileText,
  CalendarDays,
} from 'lucide-react';
import { supabase, createNonPersistingSupabaseClient } from '@/lib/supabase';
import { formatSupabaseError } from '@/lib/advances';
import { formatCurrency, getTodayLocalDate } from '@/lib/payroll';
import {
  DOC_TYPE_LABELS,
  buildLetterContentJson,
  getDisplayEmpCode,
  resolveEmployeeDocSignedUrls,
  uploadEmployeeDocumentToVault,
} from '@/lib/hr-letters';
import EmployeeAvatar from '@/components/EmployeeAvatar';
import AdminStaffCalendarModal, {
  type AdminCalendarStaffTarget,
} from '@/components/AdminStaffCalendarModal';
import type {
  AttendanceMode,
  Branch,
  EmployeeDocType,
  EmployeeDocument,
  HrLetterType,
  SalaryType,
  UserProfile,
  UserRole,
} from '@/types/database';

interface UsersPanelProps {
  currentUser: UserProfile;
  canViewSalary: boolean;
  canEditAttendanceCalendar?: boolean;
}

interface UserFormState {
  full_name: string;
  email: string;
  password: string;
  phone: string;
  designation: string;
  department: string;
  joining_date: string;
  blood_group: string;
  emergency_contact: string;
  role: UserRole;
  branch_id: string;
  base_salary: string;
  salary_type: SalaryType;
  attendance_mode: AttendanceMode;
  is_active: boolean;
}

const DEFAULT_FORM: UserFormState = {
  full_name: '',
  email: '',
  password: '',
  phone: '',
  designation: '',
  department: 'Operations',
  joining_date: getTodayLocalDate(),
  blood_group: '',
  emergency_contact: '',
  role: 'staff',
  branch_id: '',
  base_salary: '25000',
  salary_type: 'monthly',
  attendance_mode: 'both',
  is_active: true,
};

type OnboardingTab = 'all' | 'pending' | 'active' | 'rejected';

const KYC_MIME_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'];

export default function UsersPanel({
  currentUser,
  canViewSalary,
  canEditAttendanceCalendar,
}: UsersPanelProps) {
  const [users, setUsers] = useState<UserProfile[]>([]);
  const [branches, setBranches] = useState<Branch[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [calendarStaff, setCalendarStaff] = useState<AdminCalendarStaffTarget | null>(null);

  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState<'all' | UserRole>('all');
  const [statusTab, setStatusTab] = useState<OnboardingTab>('all');

  // Add / Edit User Modal state
  const [modalOpen, setModalOpen] = useState(false);
  const [editingUser, setEditingUser] = useState<UserProfile | null>(null);
  const [form, setForm] = useState<UserFormState>(DEFAULT_FORM);
  const [showPassword, setShowPassword] = useState(false);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  // KYC Review & Onboarding Approval Modal state
  const [kycUser, setKycUser] = useState<UserProfile | null>(null);
  const [kycDocs, setKycDocs] = useState<EmployeeDocument[]>([]);
  const [kycSignedUrls, setKycSignedUrls] = useState<Record<string, string>>({});
  const [loadingDocs, setLoadingDocs] = useState(false);
  const [kycActionBusy, setKycActionBusy] = useState(false);
  const [kycError, setKycError] = useState<string | null>(null);
  const [kycSuccess, setKycSuccess] = useState<string | null>(null);

  // Approval configuration inputs inside KYC modal
  const [approveBranchId, setApproveBranchId] = useState('');
  const [approveSalary, setApproveSalary] = useState('25000');
  const [approveSalaryType, setApproveSalaryType] = useState<SalaryType>('monthly');
  const [approveAttendanceMode, setApproveAttendanceMode] = useState<AttendanceMode>('both');
  const [approveDesignation, setApproveDesignation] = useState('');
  const [approveDepartment, setApproveDepartment] = useState('Operations');

  // Admin upload doc to employee vault state
  const [uploadDocType, setUploadDocType] = useState<EmployeeDocType>('other');
  const [uploadDocNumber, setUploadDocNumber] = useState('');
  const [uploadingDoc, setUploadingDoc] = useState(false);

  const isAdmin = currentUser.role === 'admin';
  const canEditCalendar = canEditAttendanceCalendar ?? isAdmin;

  const loadData = useCallback(async () => {
    await Promise.resolve();
    setLoading(true);
    setError(null);
    try {
      const [usersRes, branchesRes] = await Promise.all([
        supabase
          .from('users')
          .select('*, branches(*)')
          .order('created_at', { ascending: false }),
        supabase.from('branches').select('*').order('name'),
      ]);

      if (usersRes.error) throw usersRes.error;
      if (branchesRes.error) throw branchesRes.error;

      setUsers((usersRes.data as UserProfile[]) ?? []);
      setBranches((branchesRes.data as Branch[]) ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load staff directory.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => {
      if (active) return loadData();
    });
    return () => {
      active = false;
    };
  }, [loadData]);

  const pendingCount = useMemo(
    () => users.filter((u) => u.onboarding_status === 'pending').length,
    [users]
  );

  const openAddModal = () => {
    setEditingUser(null);
    setForm({
      ...DEFAULT_FORM,
      joining_date: getTodayLocalDate(),
      branch_id: branches[0]?.id || '',
    });
    setFormError(null);
    setShowPassword(false);
    setModalOpen(true);
  };

  const openEditModal = (user: UserProfile) => {
    setEditingUser(user);
    setForm({
      full_name: user.full_name,
      email: user.email,
      password: '',
      phone: user.phone || '',
      designation:
        user.designation && user.designation !== 'Not Provided' ? user.designation : '',
      department: user.department || 'Operations',
      joining_date: user.joining_date || getTodayLocalDate(),
      blood_group:
        user.blood_group && user.blood_group !== 'Not Provided' ? user.blood_group : '',
      emergency_contact:
        user.emergency_contact && user.emergency_contact !== 'Not Provided'
          ? user.emergency_contact
          : '',
      role: user.role,
      branch_id: user.branch_id || '',
      base_salary: String(user.base_salary ?? 0),
      salary_type: user.salary_type,
      attendance_mode: user.attendance_mode,
      is_active: user.is_active,
    });
    setFormError(null);
    setModalOpen(true);
  };

  const refreshKycDocs = useCallback(async (employeeId: string) => {
    const { data, error: docsErr } = await supabase
      .from('employee_documents')
      .select('*')
      .eq('user_id', employeeId)
      .order('uploaded_at', { ascending: false });

    if (docsErr) throw docsErr;
    const docsList = (data as EmployeeDocument[]) ?? [];
    setKycDocs(docsList);
    const signedMap = await resolveEmployeeDocSignedUrls(docsList, 3600);
    setKycSignedUrls(signedMap);
  }, []);

  const openKycModal = async (user: UserProfile) => {
    setKycUser(user);
    setKycError(null);
    setKycSuccess(null);
    setKycSignedUrls({});
    setLoadingDocs(true);
    setApproveBranchId(user.branch_id || branches[0]?.id || '');
    setApproveSalary(String(user.base_salary && user.base_salary > 0 ? user.base_salary : 25000));
    setApproveSalaryType(user.salary_type || 'monthly');
    setApproveAttendanceMode(user.attendance_mode || 'both');
    setApproveDesignation(user.designation || 'Team Associate');
    setApproveDepartment(user.department || 'Operations');
    setUploadDocType('other');
    setUploadDocNumber('');

    try {
      await refreshKycDocs(user.id);
    } catch (err) {
      setKycError(
        err instanceof Error
          ? err.message
          : 'Unable to load employee_documents. Run latest supabase/migration.sql.'
      );
      setKycDocs([]);
    } finally {
      setLoadingDocs(false);
    }
  };

  const handleToggleVerifyDoc = async (doc: EmployeeDocument) => {
    setKycError(null);
    const nextVal = !doc.verified_by_admin;
    try {
      const { error: updateErr } = await supabase
        .from('employee_documents')
        .update({ verified_by_admin: nextVal })
        .eq('id', doc.id);
      if (updateErr) throw updateErr;
      setKycDocs((prev) =>
        prev.map((d) => (d.id === doc.id ? { ...d, verified_by_admin: nextVal } : d))
      );
    } catch (err) {
      setKycError(err instanceof Error ? err.message : 'Unable to update document status.');
    }
  };

  const handleAdminUploadDoc = async (file: File | null) => {
    if (!file || !kycUser) return;
    setKycError(null);
    setKycSuccess(null);
    setUploadingDoc(true);

    try {
      const result = await uploadEmployeeDocumentToVault({
        file,
        employeeId: kycUser.id,
        preferredOrgId: kycUser.organization_id,
        fallbackOrgId: currentUser.organization_id,
        docType: uploadDocType,
        docNumber: uploadDocNumber,
        verifiedByAdmin: true,
        allowedMimeTypes: KYC_MIME_TYPES,
        maxMb: 5,
      });

      if (uploadDocType === 'photo') {
        await supabase
          .from('users')
          .update({ profile_photo_url: result.filePath })
          .eq('id', kycUser.id);
        setKycUser((prev) => (prev ? { ...prev, profile_photo_url: result.filePath } : prev));
        setUsers((prev) =>
          prev.map((u) =>
            u.id === kycUser.id ? { ...u, profile_photo_url: result.filePath } : u
          )
        );
      }

      setUploadDocNumber('');
      setKycSuccess(`${DOC_TYPE_LABELS[uploadDocType]} uploaded successfully.`);
      await refreshKycDocs(kycUser.id);
    } catch (err) {
      setKycError(err instanceof Error ? err.message : 'Unable to upload document.');
    } finally {
      setUploadingDoc(false);
    }
  };

  const handleApproveOnboarding = async () => {
    if (!kycUser) return;
    setKycError(null);
    setFeedback(null);

    const numericSalary = Number(approveSalary);
    if (!Number.isFinite(numericSalary) || numericSalary < 0) {
      setKycError('Enter a valid non-negative base salary before approving.');
      return;
    }

    setKycActionBusy(true);
    try {
      const photoDoc = kycDocs.find((d) => d.doc_type === 'photo');
      const updatePayload: Record<string, unknown> = {
        onboarding_status: 'approved',
        is_active: true,
        branch_id: approveBranchId || null,
        salary_type: approveSalaryType,
        attendance_mode: approveAttendanceMode,
        designation: approveDesignation.trim() || 'Team Associate',
        department: approveDepartment.trim() || 'Operations',
      };

      if (!kycUser.profile_photo_url && photoDoc?.file_url) {
        updatePayload.profile_photo_url = photoDoc.file_url;
      }

      if (canViewSalary || isAdmin) {
        updatePayload.base_salary = numericSalary;
      }

      const { error: userErr } = await supabase
        .from('users')
        .update(updatePayload)
        .eq('id', kycUser.id);

      if (userErr) throw userErr;

      // Mark all uploaded KYC documents verified
      await supabase
        .from('employee_documents')
        .update({ verified_by_admin: true })
        .eq('user_id', kycUser.id);

      // Auto-generate Offer, Appointment, and Joining HR letters on approval
      const branchObj = branches.find((b) => b.id === approveBranchId) || kycUser.branches || null;
      const approvedProfile: UserProfile = {
        ...kycUser,
        onboarding_status: 'approved',
        is_active: true,
        branch_id: approveBranchId || null,
        base_salary: canViewSalary || isAdmin ? numericSalary : kycUser.base_salary,
        salary_type: approveSalaryType,
        attendance_mode: approveAttendanceMode,
        designation: approveDesignation.trim() || 'Team Associate',
        department: approveDepartment.trim() || 'Operations',
        branches: branchObj,
      };

      const today = getTodayLocalDate();
      const autoTypes: HrLetterType[] = ['offer', 'appointment', 'joining'];
      const letterRows = autoTypes.map((lt) => ({
        organization_id: approvedProfile.organization_id || currentUser.organization_id || null,
        user_id: approvedProfile.id,
        letter_type: lt,
        issue_date: today,
        content_json: buildLetterContentJson(approvedProfile, lt, {
          branchName: branchObj?.name || 'Head Office',
        }),
        issued_by: currentUser.id,
      }));

      // Best-effort insert of official letters (do not fail activation if letters table not migrated yet)
      const { error: lettersErr } = await supabase.from('generated_letters').insert(letterRows);

      setKycUser(null);
      setFeedback(
        lettersErr
          ? `Approved & activated ${approvedProfile.full_name}. (Note: HR letters auto-generation skipped: ${lettersErr.message})`
          : `Approved & activated ${approvedProfile.full_name}. Offer, Appointment & Joining Letters have been generated automatically!`
      );
      await loadData();
    } catch (err) {
      setKycError(err instanceof Error ? err.message : 'Unable to approve onboarding.');
    } finally {
      setKycActionBusy(false);
    }
  };

  const handleRejectOnboarding = async () => {
    if (!kycUser) return;
    setKycError(null);
    setFeedback(null);
    setKycActionBusy(true);
    try {
      const { error: rejErr } = await supabase
        .from('users')
        .update({
          onboarding_status: 'rejected',
          is_active: false,
        })
        .eq('id', kycUser.id);
      if (rejErr) throw rejErr;

      setKycUser(null);
      setFeedback(`Onboarding application for ${kycUser.full_name} marked as Rejected.`);
      await loadData();
    } catch (err) {
      setKycError(err instanceof Error ? err.message : 'Unable to reject application.');
    } finally {
      setKycActionBusy(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setFeedback(null);

    if (!form.full_name.trim()) {
      setFormError('Full name is required.');
      return;
    }

    const numericSalary = Number(form.base_salary);
    if (!Number.isFinite(numericSalary) || numericSalary < 0) {
      setFormError('Enter a valid non-negative base salary.');
      return;
    }

    const rawCleanedPhone = form.phone.trim().replace(/[\s\-()]/g, '');
    const cleanedPhone = /^\d{10}$/.test(rawCleanedPhone)
      ? `+91${rawCleanedPhone}`
      : /^91\d{10}$/.test(rawCleanedPhone)
        ? `+${rawCleanedPhone}`
        : rawCleanedPhone;

    if (cleanedPhone && !/^\+[1-9]\d{7,14}$/.test(cleanedPhone)) {
      setFormError('Phone number must include country code (e.g., +919876543210).');
      return;
    }

    setSaving(true);

    try {
      if (editingUser) {
        const updatePayload: Record<string, unknown> = {
          full_name: form.full_name.trim(),
          phone: cleanedPhone || null,
          designation: form.designation.trim() || 'Not Provided',
          department: form.department.trim() || 'Operations',
          joining_date: form.joining_date || null,
          blood_group: form.blood_group.trim() || 'Not Provided',
          emergency_contact: form.emergency_contact.trim() || 'Not Provided',
          role: isAdmin ? form.role : editingUser.role,
          branch_id: form.branch_id || null,
          salary_type: form.salary_type,
          attendance_mode: form.attendance_mode,
          is_active: form.is_active,
        };

        if (canViewSalary || isAdmin) {
          updatePayload.base_salary = numericSalary;
        }

        const { data: updatedRows, error: updateErr } = await supabase
          .from('users')
          .update(updatePayload)
          .eq('id', editingUser.id)
          .select('id');

        if (updateErr) throw updateErr;
        if (!updatedRows || updatedRows.length === 0) {
          throw new Error(
            'No matching user record was updated. Check your role permissions or organization scope.'
          );
        }

        setFeedback(`Updated profile for ${form.full_name.trim()}.`);
        setModalOpen(false);
        await loadData();
      } else {
        if (!form.email.trim()) {
          setFormError('Email address is required.');
          setSaving(false);
          return;
        }
        if (form.password.length < 6) {
          setFormError('Password must be at least 6 characters.');
          setSaving(false);
          return;
        }

        // Critical: Use a secondary non-persisting Supabase client so Admin/Manager
        // session is NOT replaced or logged out when calling signUp().
        const tempClient = createNonPersistingSupabaseClient();
        const assignedRole: UserRole = isAdmin ? form.role : 'staff';

        const { data: signUpData, error: signUpError } = await tempClient.auth.signUp({
          email: form.email.trim().toLowerCase(),
          password: form.password,
          options: {
            data: {
              full_name: form.full_name.trim(),
              role: assignedRole,
            },
          },
        });

        if (signUpError) {
          throw new Error(signUpError.message);
        }

        const createdUserId = signUpData.user?.id;
        if (!createdUserId) {
          throw new Error(
            'User account could not be created. Ensure email confirmations or signup rules allow admin creation.'
          );
        }

        // Insert profile row using authenticated Admin/Manager primary client
        const { error: insertError } = await supabase.from('users').insert({
          id: createdUserId,
          full_name: form.full_name.trim(),
          email: form.email.trim().toLowerCase(),
          phone: cleanedPhone || null,
          designation: form.designation.trim() || 'Not Provided',
          department: form.department.trim() || 'Operations',
          joining_date: form.joining_date || getTodayLocalDate(),
          blood_group: form.blood_group.trim() || 'Not Provided',
          emergency_contact: form.emergency_contact.trim() || 'Not Provided',
          role: assignedRole,
          branch_id: form.branch_id || null,
          base_salary: numericSalary,
          salary_type: form.salary_type,
          attendance_mode: form.attendance_mode,
          onboarding_status: 'approved',
          is_active: true,
        });

        if (insertError) {
          throw new Error(
            `Auth account created, but profile insert failed: ${formatSupabaseError(
              insertError,
              'Unknown database error'
            )}`
          );
        }

        setFeedback(
          `Created ${assignedRole} account for ${form.full_name.trim()} (${form.email.trim()}). Your session remained active.`
        );
        setModalOpen(false);
        await loadData();
      }
    } catch (err) {
      console.error('[UsersPanel] Save user failed:', err);
      setFormError(formatSupabaseError(err, 'Unable to save user.'));
    } finally {
      setSaving(false);
    }
  };

  const filteredUsers = users.filter((u) => {
    if (statusTab === 'pending' && u.onboarding_status !== 'pending') return false;
    if (statusTab === 'rejected' && u.onboarding_status !== 'rejected') return false;
    if (statusTab === 'active' && (!u.is_active || u.onboarding_status === 'pending')) return false;

    const matchesRole = roleFilter === 'all' || u.role === roleFilter;
    const q = search.trim().toLowerCase();
    const matchesQuery =
      !q ||
      u.full_name.toLowerCase().includes(q) ||
      u.email.toLowerCase().includes(q) ||
      (u.emp_code || '').toLowerCase().includes(q) ||
      (u.designation || '').toLowerCase().includes(q) ||
      (u.phone || '').toLowerCase().includes(q);
    return matchesRole && matchesQuery;
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="font-serif text-xl font-bold text-[#F5F5F0]">Staff &amp; Onboarding Directory</h2>
          <p className="text-sm text-[#9CA3AF] mt-0.5">
            Review self-signup KYC applications, manage document vaults, and provision employee accounts
          </p>
        </div>
        <button
          type="button"
          onClick={openAddModal}
          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-[#A31C1B] hover:bg-[#B92423] text-[#F5F5F0] text-xs font-semibold transition-colors whitespace-nowrap shrink-0 self-start sm:self-auto"
        >
          <UserPlus className="w-4 h-4" />
          <span>Add New User</span>
        </button>
      </div>

      {feedback && (
        <div className="flex items-center gap-2.5 p-3.5 rounded-xl bg-[#0F3322] border border-[#4D7C3E]/40 text-sm text-[#86EFAC]">
          <CheckCircle2 className="w-4 h-4 shrink-0 text-[#6EE7B7]" />
          <span>{feedback}</span>
        </div>
      )}

      {error && (
        <div className="flex items-center gap-2.5 p-3.5 rounded-xl bg-[#A31C1B]/20 border border-[#A31C1B]/45 text-sm text-[#FCA5A5]">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Onboarding Status Tabs */}
      <div className="flex flex-wrap items-center gap-2">
        {(
          [
            { id: 'all', label: `All Staff (${users.length})` },
            { id: 'pending', label: `Pending Onboarding (${pendingCount})` },
            {
              id: 'active',
              label: `Active (${users.filter((u) => u.is_active && u.onboarding_status !== 'pending').length})`,
            },
            {
              id: 'rejected',
              label: `Rejected (${users.filter((u) => u.onboarding_status === 'rejected').length})`,
            },
          ] as Array<{ id: OnboardingTab; label: string }>
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setStatusTab(tab.id)}
            className={`px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
              statusTab === tab.id
                ? 'bg-[#A31C1B] text-[#F5F5F0]'
                : tab.id === 'pending' && pendingCount > 0
                  ? 'bg-amber-950/75 border border-amber-500/35 text-amber-300 hover:bg-amber-950'
                  : 'bg-[#171717] border border-white/[0.08] text-[#D1D5DB] hover:bg-white/[0.06]'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Filter Toolbar */}
      <div className="bg-[#171717] border border-white/[0.08] shadow-[0_10px_28px_rgba(0,0,0,0.4)] rounded-xl p-4 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 text-[#9CA3AF] absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by name, EMP code, designation, email, or phone..."
            className="w-full pl-9 pr-3 py-2 text-sm bg-[#0D1410] border border-[#F5F5F0]/14 text-[#F5F5F0] placeholder:text-[#6B7280] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#4D7C3E]/30 focus:border-[#4D7C3E]"
          />
        </div>

        <div className="flex items-center gap-1 p-1 bg-[#0D1410] border border-white/[0.08] rounded-lg self-start sm:self-auto">
          {(['all', 'admin', 'manager', 'staff'] as const).map((role) => (
            <button
              key={role}
              type="button"
              onClick={() => setRoleFilter(role)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md capitalize transition-colors whitespace-nowrap ${
                roleFilter === role
                  ? 'bg-[#A31C1B] text-[#F5F5F0] shadow-xs'
                  : 'text-[#9CA3AF] hover:text-[#F5F5F0]'
              }`}
            >
              {role}
            </button>
          ))}
        </div>
      </div>

      {/* Users Table */}
      <div className="bg-[#171717] border border-white/[0.08] shadow-[0_10px_28px_rgba(0,0,0,0.4)] rounded-xl overflow-hidden">
        {loading ? (
          <div className="p-6 space-y-3">
            {[1, 2, 3, 4].map((row) => (
              <div key={row} className="h-11 bg-white/[0.05] rounded-lg animate-pulse" />
            ))}
          </div>
        ) : filteredUsers.length === 0 ? (
          <div className="p-10 text-center">
            <p className="text-sm font-medium text-[#D1D5DB]">No matching users found</p>
            <p className="text-xs text-[#9CA3AF] mt-1">
              Add a new employee, share the /signup portal link, or adjust your search filter.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-[#0D1410] border-b border-white/[0.08] text-xs text-[#9CA3AF]">
                <tr>
                  <th className="text-left font-semibold px-5 py-3">Employee</th>
                  <th className="text-left font-semibold px-5 py-3">Role &amp; Status</th>
                  <th className="text-left font-semibold px-5 py-3">Assigned Branch</th>
                  <th className="text-left font-semibold px-5 py-3">Attendance Mode</th>
                  {(canViewSalary || isAdmin) && (
                    <th className="text-right font-semibold px-5 py-3">Base Salary</th>
                  )}
                  <th className="text-right font-semibold px-5 py-3">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.06]">
                {filteredUsers.map((u) => {
                  const canEditRow = isAdmin || u.role !== 'admin';
                  const isPending = u.onboarding_status === 'pending';
                  const isRejected = u.onboarding_status === 'rejected';
                  return (
                    <tr key={u.id} className="hover:bg-white/[0.03] transition-colors">
                      <td className="px-5 py-3.5">
                        <button
                          type="button"
                          onClick={() => setCalendarStaff(u)}
                          className="group flex items-center gap-3 text-left w-full"
                          title="Open monthly attendance calendar"
                        >
                          <EmployeeAvatar
                            photoUrlOrPath={u.profile_photo_url}
                            fullName={u.full_name}
                            className="w-9 h-9 rounded-full object-cover border border-white/[0.12] shrink-0"
                            fallbackClassName="w-9 h-9 rounded-full bg-[#0F3322] text-[#86EFAC] border border-[#4D7C3E]/40 font-bold text-xs flex items-center justify-center shrink-0"
                          />
                          <div>
                            <p className="font-semibold text-[#F5F5F0] group-hover:text-[#86EFAC] transition-colors inline-flex items-center gap-1.5 flex-wrap">
                              <span>{u.full_name}</span>
                              <span className="font-mono text-[11px] font-normal text-[#9CA3AF]">
                                {getDisplayEmpCode(u)}
                              </span>
                            </p>
                            <p className="text-xs text-[#9CA3AF]">
                              {u.designation ? `${u.designation} · ` : ''}
                              {u.email}
                              {u.phone ? ` · ${u.phone}` : ''}
                            </p>
                          </div>
                        </button>
                      </td>
                      <td className="px-5 py-3.5 text-xs">
                        <span className="font-medium text-[#F5F5F0] capitalize">{u.role}</span>
                        <span className="text-white/25 mx-1.5">·</span>
                        {isPending ? (
                          <span className="text-amber-300 font-semibold">Pending KYC</span>
                        ) : isRejected ? (
                          <span className="text-[#FCA5A5] font-semibold">Rejected</span>
                        ) : u.is_active ? (
                          <span className="text-[#6EE7B7] font-medium">Active</span>
                        ) : (
                          <span className="text-[#FCA5A5] font-medium">Inactive</span>
                        )}
                      </td>
                      <td className="px-5 py-3.5 text-xs text-[#D1D5DB]">
                        {u.branches?.name || 'Unassigned'}
                      </td>
                      <td className="px-5 py-3.5 text-xs text-[#9CA3AF] capitalize">
                        {u.attendance_mode.replace('_', ' ')}
                      </td>
                      {(canViewSalary || isAdmin) && (
                        <td className="px-5 py-3.5 text-right font-mono tabular-nums text-xs text-[#F5F5F0]">
                          {formatCurrency(Number(u.base_salary || 0))}
                          <span className="text-[#9CA3AF] ml-1">
                            /{u.salary_type === 'hourly' ? 'hr' : 'mo'}
                          </span>
                        </td>
                      )}
                      <td className="px-5 py-3.5 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => setCalendarStaff(u)}
                            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#0F3322] border border-[#4D7C3E]/40 hover:bg-[#1F5E3B] text-[#86EFAC] text-xs font-semibold transition-colors whitespace-nowrap"
                          >
                            <CalendarDays className="w-3.5 h-3.5" />
                            <span>Calendar</span>
                          </button>
                          {canEditRow && (
                            <>
                              <button
                                type="button"
                                onClick={() => openKycModal(u)}
                                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                                  isPending
                                    ? 'bg-amber-600 hover:bg-amber-500 text-white'
                                    : 'bg-white/[0.06] border border-white/[0.08] hover:bg-white/[0.12] text-[#F5F5F0]'
                                }`}
                              >
                                <FileCheck2 className="w-3.5 h-3.5" />
                                <span>{isPending ? 'Review & Approve' : 'KYC & Docs'}</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => openEditModal(u)}
                                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-white/[0.08] bg-white/[0.04] hover:bg-white/[0.1] text-[#D1D5DB] text-xs font-medium transition-colors"
                              >
                                <Edit3 className="w-3.5 h-3.5" />
                                <span>Edit</span>
                              </button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* KYC Review, Document Vault & Onboarding Approval Modal */}
      {kycUser && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4 overflow-y-auto"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-[#171717] border border-white/[0.08] rounded-2xl w-full max-w-2xl shadow-[0_12px_36px_rgba(0,0,0,0.6)] my-6 overflow-hidden">
            <div className="px-6 py-4 border-b border-white/[0.08] flex items-center justify-between bg-[#0D1410]">
              <div className="flex items-center gap-3 min-w-0">
                <EmployeeAvatar
                  photoUrlOrPath={kycUser.profile_photo_url}
                  fullName={kycUser.full_name}
                  className="w-11 h-11 rounded-xl object-cover border border-white/[0.12] shrink-0"
                  fallbackClassName="w-11 h-11 rounded-xl bg-[#0F3322] border border-[#4D7C3E]/40 text-[#86EFAC] font-bold text-sm flex items-center justify-center shrink-0"
                />
                <div className="min-w-0">
                  <h3 className="font-serif text-base font-bold text-[#F5F5F0] truncate">
                    {kycUser.full_name} ·{' '}
                    <span className="font-mono text-xs text-[#9CA3AF]">
                      {getDisplayEmpCode(kycUser)}
                    </span>
                  </h3>
                  <p className="text-xs text-[#9CA3AF] truncate">
                    {kycUser.designation || kycUser.role} · {kycUser.email}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setKycUser(null)}
                className="p-2 rounded-lg text-[#9CA3AF] hover:bg-white/[0.08] hover:text-[#F5F5F0]"
                aria-label="Close KYC modal"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 space-y-6 max-h-[80vh] overflow-y-auto">
              {kycSuccess && (
                <div className="flex items-start gap-2 p-3 rounded-xl bg-[#0F3322] border border-[#4D7C3E]/40 text-xs text-[#86EFAC]">
                  <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-[#6EE7B7]" />
                  <span>{kycSuccess}</span>
                </div>
              )}

              {kycError && (
                <div className="flex items-start gap-2 p-3 rounded-xl bg-[#A31C1B]/20 border border-[#A31C1B]/45 text-xs text-[#FCA5A5]">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{kycError}</span>
                </div>
              )}

              {/* Personal, Emergency & Bank Details */}
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 p-4 rounded-xl bg-[#0D1410] border border-white/[0.08] text-xs">
                <div>
                  <p className="text-[#9CA3AF]">Joining Date</p>
                  <p className="font-semibold font-mono text-[#F5F5F0] mt-0.5">
                    {kycUser.joining_date || '—'}
                  </p>
                </div>
                <div>
                  <p className="text-[#9CA3AF]">Blood Group</p>
                  <p className="font-semibold text-[#F5F5F0] mt-0.5">
                    {kycUser.blood_group || '—'}
                  </p>
                </div>
                <div>
                  <p className="text-[#9CA3AF]">Emergency Contact</p>
                  <p className="font-semibold font-mono text-[#F5F5F0] mt-0.5">
                    {kycUser.emergency_contact || '—'}
                  </p>
                </div>
                <div>
                  <p className="text-[#9CA3AF]">Bank Account</p>
                  <p className="font-semibold font-mono text-[#F5F5F0] mt-0.5">
                    {kycUser.bank_account || '—'}
                  </p>
                </div>
                <div>
                  <p className="text-[#9CA3AF]">IFSC Code</p>
                  <p className="font-semibold font-mono text-[#F5F5F0] mt-0.5">
                    {kycUser.ifsc_code || '—'}
                  </p>
                </div>
                <div className="col-span-2 sm:col-span-1">
                  <p className="text-[#9CA3AF]">Phone</p>
                  <p className="font-semibold font-mono text-[#F5F5F0] mt-0.5">
                    {kycUser.phone || '—'}
                  </p>
                </div>
                {kycUser.address && (
                  <div className="col-span-2 sm:col-span-3 pt-2 border-t border-white/[0.08]">
                    <p className="text-[#9CA3AF]">Residential Address</p>
                    <p className="font-medium text-[#F5F5F0] mt-0.5">{kycUser.address}</p>
                  </div>
                )}
              </div>

              {/* Uploaded KYC Documents List */}
              <div className="space-y-3">
                <h4 className="text-xs font-bold uppercase tracking-wider text-[#9CA3AF]">
                  Uploaded KYC &amp; Vault Documents ({kycDocs.length})
                </h4>

                {loadingDocs ? (
                  <div className="h-20 bg-white/[0.05] rounded-xl animate-pulse" />
                ) : kycDocs.length === 0 ? (
                  <div className="p-5 rounded-xl border border-dashed border-white/[0.15] text-center text-xs text-[#9CA3AF]">
                    No documents uploaded for this employee yet.
                  </div>
                ) : (
                  <div className="divide-y divide-white/[0.06] border border-white/[0.08] rounded-xl overflow-hidden">
                    {kycDocs.map((doc) => {
                      const signedUrl = kycSignedUrls[doc.id];
                      return (
                        <div
                          key={doc.id}
                          className="p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-[#0D1410]"
                        >
                          <div className="flex items-start gap-2.5 min-w-0">
                            <FileText className="w-4 h-4 text-[#86EFAC] shrink-0 mt-0.5" />
                            <div className="min-w-0">
                              <p className="text-xs font-semibold text-[#F5F5F0]">
                                {DOC_TYPE_LABELS[doc.doc_type] || doc.doc_type}
                              </p>
                              <p className="text-[11px] text-[#9CA3AF] truncate">
                                {doc.doc_number ? `No: ${doc.doc_number} · ` : ''}
                                {doc.file_name || 'Document'}
                              </p>
                            </div>
                          </div>

                          <div className="flex items-center gap-2 shrink-0">
                            {signedUrl && (
                              <a
                                href={signedUrl}
                                target="_blank"
                                rel="noreferrer"
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-white/[0.08] bg-white/[0.05] hover:bg-white/[0.1] text-[11px] font-semibold text-[#D1D5DB]"
                              >
                                <ExternalLink className="w-3 h-3" />
                                <span>View</span>
                              </a>
                            )}
                            <button
                              type="button"
                              onClick={() => handleToggleVerifyDoc(doc)}
                              className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-semibold transition-colors ${
                                doc.verified_by_admin
                                  ? 'bg-[#0F3322] text-[#6EE7B7] border border-[#4D7C3E]/40'
                                  : 'bg-white/[0.06] text-[#D1D5DB] hover:bg-white/[0.12] border border-white/[0.08]'
                              }`}
                            >
                              <ShieldCheck className="w-3.5 h-3.5" />
                              <span>{doc.verified_by_admin ? 'Verified' : 'Mark Verified'}</span>
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}

                {/* Admin Upload Additional Document to Employee Vault */}
                <div className="p-3.5 rounded-xl bg-[#0D1410] border border-white/[0.08] flex flex-col sm:flex-row sm:items-center gap-2.5">
                  <select
                    value={uploadDocType}
                    onChange={(e) => setUploadDocType(e.target.value as EmployeeDocType)}
                    className="px-2.5 py-2 text-xs bg-[#171717] border border-[#F5F5F0]/14 text-[#F5F5F0] rounded-lg focus:outline-none focus:border-[#4D7C3E]"
                  >
                    <option value="aadhaar" className="bg-[#171717] text-[#F5F5F0]">Aadhaar / ID</option>
                    <option value="pan" className="bg-[#171717] text-[#F5F5F0]">PAN Card</option>
                    <option value="photo" className="bg-[#171717] text-[#F5F5F0]">Profile Photo</option>
                    <option value="resume" className="bg-[#171717] text-[#F5F5F0]">Resume / Cert.</option>
                    <option value="other" className="bg-[#171717] text-[#F5F5F0]">Other Document</option>
                  </select>
                  <input
                    type="text"
                    value={uploadDocNumber}
                    onChange={(e) => setUploadDocNumber(e.target.value)}
                    placeholder="Document ref / number (optional)"
                    className="flex-1 px-3 py-2 text-xs bg-[#171717] border border-[#F5F5F0]/14 text-[#F5F5F0] placeholder:text-[#6B7280] rounded-lg focus:outline-none focus:border-[#4D7C3E]"
                  />
                  <label className="min-h-[36px] px-3 py-1.5 rounded-lg bg-white/[0.06] border border-white/[0.08] hover:bg-white/[0.12] text-xs font-semibold text-[#F5F5F0] inline-flex items-center justify-center gap-1.5 cursor-pointer shrink-0">
                    {uploadingDoc ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Upload className="w-3.5 h-3.5" />
                    )}
                    <span>Upload to Vault</span>
                    <input
                      type="file"
                      accept=".pdf,image/jpeg,image/png,image/webp"
                      disabled={uploadingDoc}
                      onChange={(e) => {
                        const selected = e.target.files?.[0] || null;
                        e.target.value = '';
                        void handleAdminUploadDoc(selected);
                      }}
                      className="hidden"
                    />
                  </label>
                </div>
              </div>

              {/* Onboarding Approval & Activation Block */}
              {(kycUser.onboarding_status === 'pending' ||
                kycUser.onboarding_status === 'rejected') && (
                <div className="p-4 rounded-xl border border-[#4D7C3E]/40 bg-gradient-to-br from-[#0D261B] via-[#06110C] to-[#171717] space-y-4">
                  <div>
                    <h4 className="text-xs font-bold uppercase tracking-wider text-[#86EFAC]">
                      Approve &amp; Activate Employee Onboarding
                    </h4>
                    <p className="text-xs text-[#D1D5DB] mt-0.5">
                      Set branch, designation, and base salary below. Clicking Approve activates the
                      account, verifies uploaded KYC docs, and automatically generates Offer,
                      Appointment &amp; Joining Letters.
                    </p>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[11px] font-semibold text-[#D1D5DB] mb-1">
                        Designation
                      </label>
                      <input
                        type="text"
                        value={approveDesignation}
                        onChange={(e) => setApproveDesignation(e.target.value)}
                        className="w-full px-3 py-2 text-xs bg-[#0D1410] border border-[#F5F5F0]/14 text-[#F5F5F0] rounded-lg focus:outline-none focus:border-[#4D7C3E]"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-[#D1D5DB] mb-1">
                        Department
                      </label>
                      <input
                        type="text"
                        value={approveDepartment}
                        onChange={(e) => setApproveDepartment(e.target.value)}
                        className="w-full px-3 py-2 text-xs bg-[#0D1410] border border-[#F5F5F0]/14 text-[#F5F5F0] rounded-lg focus:outline-none focus:border-[#4D7C3E]"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-[#D1D5DB] mb-1">
                        Assigned Branch
                      </label>
                      <select
                        value={approveBranchId}
                        onChange={(e) => setApproveBranchId(e.target.value)}
                        className="w-full px-3 py-2 text-xs bg-[#0D1410] border border-[#F5F5F0]/14 text-[#F5F5F0] rounded-lg focus:outline-none focus:border-[#4D7C3E]"
                      >
                        <option value="" className="bg-[#171717] text-[#F5F5F0]">Unassigned</option>
                        {branches.map((b) => (
                          <option key={b.id} value={b.id} className="bg-[#171717] text-[#F5F5F0]">
                            {b.name}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-[#D1D5DB] mb-1">
                        Attendance Mode
                      </label>
                      <select
                        value={approveAttendanceMode}
                        onChange={(e) =>
                          setApproveAttendanceMode(e.target.value as AttendanceMode)
                        }
                        className="w-full px-3 py-2 text-xs bg-[#0D1410] border border-[#F5F5F0]/14 text-[#F5F5F0] rounded-lg focus:outline-none focus:border-[#4D7C3E]"
                      >
                        <option value="both" className="bg-[#171717] text-[#F5F5F0]">Selfie + GPS Location</option>
                        <option value="selfie_only" className="bg-[#171717] text-[#F5F5F0]">Selfie Only</option>
                        <option value="location_only" className="bg-[#171717] text-[#F5F5F0]">Location Only</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-[#D1D5DB] mb-1">
                        Base Salary (INR)
                      </label>
                      <input
                        type="number"
                        min={0}
                        step="0.01"
                        disabled={!canViewSalary && !isAdmin}
                        value={approveSalary}
                        onChange={(e) => setApproveSalary(e.target.value)}
                        className="w-full px-3 py-2 text-xs font-mono bg-[#0D1410] border border-[#F5F5F0]/14 text-[#F5F5F0] rounded-lg disabled:opacity-50 focus:outline-none focus:border-[#4D7C3E]"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-[#D1D5DB] mb-1">
                        Salary Type
                      </label>
                      <select
                        value={approveSalaryType}
                        onChange={(e) => setApproveSalaryType(e.target.value as SalaryType)}
                        className="w-full px-3 py-2 text-xs bg-[#0D1410] border border-[#F5F5F0]/14 text-[#F5F5F0] rounded-lg focus:outline-none focus:border-[#4D7C3E]"
                      >
                        <option value="monthly" className="bg-[#171717] text-[#F5F5F0]">Monthly</option>
                        <option value="hourly" className="bg-[#171717] text-[#F5F5F0]">Hourly</option>
                      </select>
                    </div>
                  </div>

                  <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-end gap-2 pt-2">
                    <button
                      type="button"
                      disabled={kycActionBusy}
                      onClick={handleRejectOnboarding}
                      className="min-h-[40px] px-4 py-2 rounded-xl border border-[#A31C1B]/45 bg-[#A31C1B]/20 hover:bg-[#A31C1B]/35 text-[#FCA5A5] text-xs font-semibold inline-flex items-center justify-center gap-1.5"
                    >
                      <UserX className="w-4 h-4" />
                      <span>Reject Application</span>
                    </button>
                    <button
                      type="button"
                      disabled={kycActionBusy}
                      onClick={handleApproveOnboarding}
                      className="min-h-[40px] px-4 py-2 rounded-xl bg-[#1F5E3B] hover:bg-[#277349] disabled:opacity-40 text-[#F5F5F0] text-xs font-semibold inline-flex items-center justify-center gap-1.5"
                    >
                      {kycActionBusy ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <UserCheck className="w-4 h-4" />
                      )}
                      <span>Approve &amp; Activate Employee</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Add / Edit User Modal */}
      {modalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4 overflow-y-auto"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-[#171717] border border-white/[0.08] rounded-xl w-full max-w-xl shadow-[0_12px_36px_rgba(0,0,0,0.6)] my-8">
            <div className="flex items-center justify-between px-6 py-4 border-b border-white/[0.08]">
              <h3 className="font-serif text-base font-semibold text-[#F5F5F0]">
                {editingUser ? `Edit User — ${editingUser.full_name}` : 'Add New User Account'}
              </h3>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="p-2 rounded-lg text-[#9CA3AF] hover:bg-white/[0.08] hover:text-[#F5F5F0]"
                aria-label="Close modal"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="p-6 space-y-4">
              {formError && (
                <div className="flex items-start gap-2 p-3 rounded-lg bg-[#A31C1B]/20 border border-[#A31C1B]/45 text-xs text-[#FCA5A5]">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{formError}</span>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-[#D1D5DB] mb-1">
                    Full Name
                  </label>
                  <input
                    type="text"
                    required
                    value={form.full_name}
                    onChange={(e) => setForm((f) => ({ ...f, full_name: e.target.value }))}
                    placeholder="e.g. Aarav Patel"
                    className="w-full px-3 py-2 text-sm bg-[#0D1410] border border-[#F5F5F0]/14 text-[#F5F5F0] placeholder:text-[#6B7280] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#4D7C3E]/30 focus:border-[#4D7C3E]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#D1D5DB] mb-1">
                    Phone Number (with country code)
                  </label>
                  <input
                    type="tel"
                    value={form.phone}
                    onChange={(e) => setForm((f) => ({ ...f, phone: e.target.value }))}
                    placeholder="+919876543210"
                    className="w-full px-3 py-2 text-sm font-mono bg-[#0D1410] border border-[#F5F5F0]/14 text-[#F5F5F0] placeholder:text-[#6B7280] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#4D7C3E]/30 focus:border-[#4D7C3E]"
                  />
                  <p className="text-[11px] text-[#9CA3AF] mt-1">
                    Required in E.164 format (+91...) for WhatsApp OTP login
                  </p>
                </div>
              </div>

              {!editingUser && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-semibold text-[#D1D5DB] mb-1">
                      Email Address
                    </label>
                    <input
                      type="email"
                      required
                      value={form.email}
                      onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))}
                      placeholder="staff@company.com"
                      className="w-full px-3 py-2 text-sm bg-[#0D1410] border border-[#F5F5F0]/14 text-[#F5F5F0] placeholder:text-[#6B7280] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#4D7C3E]/30 focus:border-[#4D7C3E]"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-[#D1D5DB] mb-1">
                      Initial Password
                    </label>
                    <div className="relative">
                      <input
                        type={showPassword ? 'text' : 'password'}
                        required
                        minLength={6}
                        value={form.password}
                        onChange={(e) => setForm((f) => ({ ...f, password: e.target.value }))}
                        placeholder="Min 6 characters"
                        className="w-full px-3 py-2 pr-9 text-sm bg-[#0D1410] border border-[#F5F5F0]/14 text-[#F5F5F0] placeholder:text-[#6B7280] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#4D7C3E]/30 focus:border-[#4D7C3E]"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((p) => !p)}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#9CA3AF] hover:text-[#F5F5F0]"
                        aria-label={showPassword ? 'Hide password' : 'Show password'}
                      >
                        {showPassword ? (
                          <EyeOff className="w-4 h-4" />
                        ) : (
                          <Eye className="w-4 h-4" />
                        )}
                      </button>
                    </div>
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-[#D1D5DB] mb-1">
                    Designation <span className="font-normal text-[#9CA3AF]">(Optional)</span>
                  </label>
                  <input
                    type="text"
                    value={form.designation}
                    onChange={(e) => setForm((f) => ({ ...f, designation: e.target.value }))}
                    placeholder="Optional (e.g. Store Supervisor)"
                    className="w-full px-3 py-2 text-sm bg-[#0D1410] border border-[#F5F5F0]/14 text-[#F5F5F0] placeholder:text-[#6B7280] rounded-lg focus:outline-none focus:border-[#4D7C3E]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#D1D5DB] mb-1">
                    Department <span className="font-normal text-[#9CA3AF]">(Optional)</span>
                  </label>
                  <input
                    type="text"
                    value={form.department}
                    onChange={(e) => setForm((f) => ({ ...f, department: e.target.value }))}
                    placeholder="Optional (e.g. Operations)"
                    className="w-full px-3 py-2 text-sm bg-[#0D1410] border border-[#F5F5F0]/14 text-[#F5F5F0] placeholder:text-[#6B7280] rounded-lg focus:outline-none focus:border-[#4D7C3E]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-[#D1D5DB] mb-1">
                    Joining Date
                  </label>
                  <input
                    type="date"
                    value={form.joining_date}
                    onChange={(e) => setForm((f) => ({ ...f, joining_date: e.target.value }))}
                    className="w-full px-3 py-2 text-sm font-mono bg-[#0D1410] border border-[#F5F5F0]/14 text-[#F5F5F0] rounded-lg focus:outline-none focus:border-[#4D7C3E]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#D1D5DB] mb-1">
                    Blood Group <span className="font-normal text-[#9CA3AF]">(Optional)</span>
                  </label>
                  <input
                    type="text"
                    value={form.blood_group}
                    onChange={(e) => setForm((f) => ({ ...f, blood_group: e.target.value }))}
                    placeholder="Optional (e.g. O+)"
                    className="w-full px-3 py-2 text-sm bg-[#0D1410] border border-[#F5F5F0]/14 text-[#F5F5F0] placeholder:text-[#6B7280] rounded-lg focus:outline-none focus:border-[#4D7C3E]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#D1D5DB] mb-1">
                    Emergency Contact <span className="font-normal text-[#9CA3AF]">(Optional)</span>
                  </label>
                  <input
                    type="tel"
                    value={form.emergency_contact}
                    onChange={(e) =>
                      setForm((f) => ({ ...f, emergency_contact: e.target.value }))
                    }
                    placeholder="Optional phone"
                    className="w-full px-3 py-2 text-sm font-mono bg-[#0D1410] border border-[#F5F5F0]/14 text-[#F5F5F0] placeholder:text-[#6B7280] rounded-lg focus:outline-none focus:border-[#4D7C3E]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-[#D1D5DB] mb-1">
                    Role
                  </label>
                  <select
                    value={form.role}
                    disabled={!isAdmin}
                    onChange={(e) => setForm((f) => ({ ...f, role: e.target.value as UserRole }))}
                    className="w-full px-3 py-2 text-sm bg-[#0D1410] border border-[#F5F5F0]/14 text-[#F5F5F0] rounded-lg disabled:opacity-50 focus:outline-none focus:ring-2 focus:ring-[#4D7C3E]/30 focus:border-[#4D7C3E]"
                  >
                    <option value="staff" className="bg-[#171717] text-[#F5F5F0]">Staff</option>
                    {isAdmin && <option value="manager" className="bg-[#171717] text-[#F5F5F0]">Manager</option>}
                    {isAdmin && <option value="admin" className="bg-[#171717] text-[#F5F5F0]">Admin</option>}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#D1D5DB] mb-1">
                    Assigned Branch / Outlet
                  </label>
                  <select
                    value={form.branch_id}
                    onChange={(e) => setForm((f) => ({ ...f, branch_id: e.target.value }))}
                    className="w-full px-3 py-2 text-sm bg-[#0D1410] border border-[#F5F5F0]/14 text-[#F5F5F0] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#4D7C3E]/30 focus:border-[#4D7C3E]"
                  >
                    <option value="" className="bg-[#171717] text-[#F5F5F0]">Unassigned</option>
                    {branches.map((b) => (
                      <option key={b.id} value={b.id} className="bg-[#171717] text-[#F5F5F0]">
                        {b.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-[#D1D5DB] mb-1">
                    Base Salary
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    required
                    disabled={!canViewSalary && !isAdmin}
                    value={form.base_salary}
                    onChange={(e) => setForm((f) => ({ ...f, base_salary: e.target.value }))}
                    className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-[#0D1410] border border-[#F5F5F0]/14 text-[#F5F5F0] rounded-lg disabled:opacity-50 focus:outline-none focus:ring-2 focus:ring-[#4D7C3E]/30 focus:border-[#4D7C3E]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#D1D5DB] mb-1">
                    Salary Type
                  </label>
                  <select
                    value={form.salary_type}
                    onChange={(e) =>
                      setForm((f) => ({ ...f, salary_type: e.target.value as SalaryType }))
                    }
                    className="w-full px-3 py-2 text-sm bg-[#0D1410] border border-[#F5F5F0]/14 text-[#F5F5F0] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#4D7C3E]/30 focus:border-[#4D7C3E]"
                  >
                    <option value="monthly" className="bg-[#171717] text-[#F5F5F0]">Monthly</option>
                    <option value="hourly" className="bg-[#171717] text-[#F5F5F0]">Hourly</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#D1D5DB] mb-1">
                    Attendance Mode
                  </label>
                  <select
                    value={form.attendance_mode}
                    onChange={(e) =>
                      setForm((f) => ({
                        ...f,
                        attendance_mode: e.target.value as AttendanceMode,
                      }))
                    }
                    className="w-full px-3 py-2 text-sm bg-[#0D1410] border border-[#F5F5F0]/14 text-[#F5F5F0] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#4D7C3E]/30 focus:border-[#4D7C3E]"
                  >
                    <option value="both" className="bg-[#171717] text-[#F5F5F0]">Selfie + GPS Location</option>
                    <option value="selfie_only" className="bg-[#171717] text-[#F5F5F0]">Selfie Only</option>
                    <option value="location_only" className="bg-[#171717] text-[#F5F5F0]">Location Only</option>
                  </select>
                </div>
              </div>

              {editingUser && (
                <div className="flex items-center justify-between pt-2 border-t border-white/[0.08]">
                  <div>
                    <p className="text-xs font-semibold text-[#D1D5DB]">Account Active Status</p>
                    <p className="text-[11px] text-[#9CA3AF]">
                      Inactive employees cannot sign in or punch attendance
                    </p>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={form.is_active}
                    onClick={() => setForm((f) => ({ ...f, is_active: !f.is_active }))}
                    className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors ${
                      form.is_active ? 'bg-[#1F5E3B]' : 'bg-white/20'
                    }`}
                  >
                    <span
                      className={`inline-block h-4 w-4 transform rounded-full bg-[#F5F5F0] transition-transform ${
                        form.is_active ? 'translate-x-6' : 'translate-x-1'
                      }`}
                    />
                  </button>
                </div>
              )}

              <div className="pt-4 border-t border-white/[0.08] flex items-center justify-end gap-3">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="px-4 py-2 text-xs font-medium rounded-lg border border-white/[0.08] bg-white/[0.05] text-[#D1D5DB] hover:bg-white/[0.1]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-lg bg-[#A31C1B] hover:bg-[#B92423] disabled:opacity-40 text-[#F5F5F0] transition-colors"
                >
                  {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>{editingUser ? 'Save Changes' : 'Create User Account'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
      <AdminStaffCalendarModal
        open={Boolean(calendarStaff)}
        staff={calendarStaff}
        canEdit={canEditCalendar}
        onClose={() => setCalendarStaff(null)}
      />
    </div>
  );
}
