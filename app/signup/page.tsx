'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import {
  Leaf,
  UserPlus,
  Upload,
  CheckCircle2,
  AlertCircle,
  Loader2,
  ArrowLeft,
  ShieldCheck,
  Building2,
  FileText,
  Camera,
  CreditCard,
  Eye,
  EyeOff,
} from 'lucide-react';
import { supabase, isSupabaseConfigured } from '@/lib/supabase';
import { getTodayLocalDate } from '@/lib/payroll';
import { validateUploadFile } from '@/lib/hr-letters';
import type { EmployeeDocType } from '@/types/database';

interface PublicBranch {
  id: string;
  name: string;
  address: string;
  organization_id: string | null;
}

const COUNTRY_CODES = [
  { code: '+91', label: 'IN (+91)' },
  { code: '+1', label: 'US (+1)' },
  { code: '+44', label: 'UK (+44)' },
  { code: '+971', label: 'AE (+971)' },
  { code: '+65', label: 'SG (+65)' },
];

const BLOOD_GROUPS = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'];
const IMAGE_MIME_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
const KYC_MIME_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'];

export default function EmployeeSignupPage() {
  const [branches, setBranches] = useState<PublicBranch[]>([]);
  const [loadingBranches, setLoadingBranches] = useState(true);

  // Personal & Employment fields
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [countryCode, setCountryCode] = useState('+91');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [designation, setDesignation] = useState('');
  const [department, setDepartment] = useState('Operations');
  const [joiningDate, setJoiningDate] = useState(getTodayLocalDate());
  const [branchId, setBranchId] = useState('');
  const [bloodGroup, setBloodGroup] = useState('O+');
  const [emergencyContact, setEmergencyContact] = useState('');
  const [address, setAddress] = useState('');

  // Bank Details
  const [bankAccount, setBankAccount] = useState('');
  const [ifscCode, setIfscCode] = useState('');

  // KYC Document Files & Numbers
  const [photoFile, setPhotoFile] = useState<File | null>(null);
  const [photoPreviewUrl, setPhotoPreviewUrl] = useState<string | null>(null);
  const [aadhaarFile, setAadhaarFile] = useState<File | null>(null);
  const [aadhaarNumber, setAadhaarNumber] = useState('');
  const [panFile, setPanFile] = useState<File | null>(null);
  const [panNumber, setPanNumber] = useState('');
  const [resumeFile, setResumeFile] = useState<File | null>(null);

  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    async function fetchBranches() {
      if (!isSupabaseConfigured) {
        if (active) setLoadingBranches(false);
        return;
      }
      try {
        const { data, error: rpcErr } = await supabase.rpc('get_public_signup_branches');
        if (!active) return;
        if (!rpcErr && Array.isArray(data)) {
          const list = data as PublicBranch[];
          setBranches(list);
          if (list.length > 0) setBranchId(list[0].id);
        }
      } catch {
        // Ignore; user can still submit without branch if none configured yet
      } finally {
        if (active) setLoadingBranches(false);
      }
    }
    void fetchBranches();
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    return () => {
      if (photoPreviewUrl) {
        URL.revokeObjectURL(photoPreviewUrl);
      }
    };
  }, [photoPreviewUrl]);

  const handlePhotoChange = (file: File | null) => {
    setError(null);
    if (!file) {
      setPhotoFile(null);
      if (photoPreviewUrl) URL.revokeObjectURL(photoPreviewUrl);
      setPhotoPreviewUrl(null);
      return;
    }
    const check = validateUploadFile(file, IMAGE_MIME_TYPES, 5);
    if (!check.valid) {
      setError(check.error || 'Invalid profile photo.');
      return;
    }
    if (photoPreviewUrl) URL.revokeObjectURL(photoPreviewUrl);
    setPhotoFile(file);
    setPhotoPreviewUrl(URL.createObjectURL(file));
  };

  const handleKycFileSelect = (
    file: File | null,
    setter: React.Dispatch<React.SetStateAction<File | null>>
  ) => {
    setError(null);
    if (!file) {
      setter(null);
      return;
    }
    const check = validateUploadFile(file, KYC_MIME_TYPES, 5);
    if (!check.valid) {
      setError(check.error || 'Invalid file.');
      return;
    }
    setter(file);
  };

  const uploadKycDocument = async (
    userId: string,
    docType: EmployeeDocType,
    file: File,
    allowedMimes: string[]
  ): Promise<string> => {
    const validation = validateUploadFile(file, allowedMimes, 5);
    if (!validation.valid || !validation.safeExt) {
      throw new Error(validation.error || `Invalid file for ${docType}`);
    }
    const filePath = `${userId}/${docType}-${Date.now()}.${validation.safeExt}`;
    const { error: uploadErr } = await supabase.storage
      .from('employee-documents')
      .upload(filePath, file, {
        contentType: file.type,
        upsert: true,
      });

    if (uploadErr) {
      throw new Error(
        `Failed to upload ${docType} (${uploadErr.message}). Ensure the "employee-documents" storage bucket is created in Supabase.`
      );
    }

    const { data: pubData } = supabase.storage
      .from('employee-documents')
      .getPublicUrl(filePath);

    return pubData.publicUrl;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!isSupabaseConfigured) {
      setError('Supabase environment variables are not configured.');
      return;
    }

    if (!fullName.trim() || !email.trim() || password.length < 6) {
      setError('Please enter your full name, valid email, and a password of at least 6 characters.');
      return;
    }

    if (!designation.trim()) {
      setError('Please enter your Designation / Role title.');
      return;
    }

    if (!photoFile) {
      setError('Profile Photo is mandatory for your Digital Employee ID Card.');
      return;
    }

    if (!aadhaarFile) {
      setError('Aadhaar Card / Government ID upload is mandatory for KYC verification.');
      return;
    }

    const digitsOnly = phone.replace(/\D/g, '');
    const normalizedPhone = digitsOnly
      ? phone.trim().startsWith('+')
        ? `+${digitsOnly}`
        : `${countryCode}${digitsOnly}`
      : null;

    setSubmitting(true);

    try {
      const { data: authData, error: signUpErr } = await supabase.auth.signUp({
        email: email.trim().toLowerCase(),
        password,
        options: {
          data: {
            full_name: fullName.trim(),
            role: 'staff',
          },
        },
      });

      if (signUpErr) throw signUpErr;
      if (!authData.user) {
        throw new Error('Registration did not return a user ID. Please try again.');
      }

      if (!authData.session) {
        throw new Error(
          'Email confirmation is enabled in Supabase Auth. Please disable "Confirm email" in Supabase Auth settings so employees can upload KYC documents immediately during signup.'
        );
      }

      const userId = authData.user.id;
      const selectedBranch = branches.find((b) => b.id === branchId) || null;

      // 1. Upload mandatory & optional documents to employee-documents bucket
      const photoUrl = await uploadKycDocument(userId, 'photo', photoFile, IMAGE_MIME_TYPES);
      const aadhaarUrl = await uploadKycDocument(userId, 'aadhaar', aadhaarFile, KYC_MIME_TYPES);
      const panUrl = panFile
        ? await uploadKycDocument(userId, 'pan', panFile, KYC_MIME_TYPES)
        : null;
      const resumeUrl = resumeFile
        ? await uploadKycDocument(userId, 'resume', resumeFile, KYC_MIME_TYPES)
        : null;

      // 2. Create pending employee profile in public.users (RLS enforces role='staff', onboarding_status='pending', is_active=false, base_salary=0)
      const { error: userInsertErr } = await supabase.from('users').insert({
        id: userId,
        organization_id: selectedBranch?.organization_id || null,
        full_name: fullName.trim(),
        email: email.trim().toLowerCase(),
        phone: normalizedPhone,
        designation: designation.trim(),
        department: department.trim() || 'Operations',
        joining_date: joiningDate || getTodayLocalDate(),
        blood_group: bloodGroup,
        emergency_contact: emergencyContact.trim() || null,
        address: address.trim() || null,
        bank_account: bankAccount.trim() || null,
        ifsc_code: ifscCode.trim().toUpperCase() || null,
        profile_photo_url: photoUrl,
        role: 'staff',
        branch_id: selectedBranch?.id || null,
        base_salary: 0,
        salary_type: 'monthly',
        attendance_mode: 'both',
        onboarding_status: 'pending',
        is_active: false,
      });

      if (userInsertErr) {
        throw new Error(
          `Could not save employee onboarding profile: ${userInsertErr.message}`
        );
      }

      // 3. Insert KYC documents into public.employee_documents
      const docsToInsert: Array<{
        organization_id: string | null;
        user_id: string;
        doc_type: EmployeeDocType;
        doc_number: string;
        file_name: string;
        file_url: string;
        verified_by_admin: boolean;
      }> = [
        {
          organization_id: selectedBranch?.organization_id || null,
          user_id: userId,
          doc_type: 'photo',
          doc_number: 'ID-PHOTO',
          file_name: photoFile.name,
          file_url: photoUrl,
          verified_by_admin: false,
        },
        {
          organization_id: selectedBranch?.organization_id || null,
          user_id: userId,
          doc_type: 'aadhaar',
          doc_number: aadhaarNumber.trim(),
          file_name: aadhaarFile.name,
          file_url: aadhaarUrl,
          verified_by_admin: false,
        },
      ];

      if (panFile && panUrl) {
        docsToInsert.push({
          organization_id: selectedBranch?.organization_id || null,
          user_id: userId,
          doc_type: 'pan',
          doc_number: panNumber.trim().toUpperCase(),
          file_name: panFile.name,
          file_url: panUrl,
          verified_by_admin: false,
        });
      }

      if (resumeFile && resumeUrl) {
        docsToInsert.push({
          organization_id: selectedBranch?.organization_id || null,
          user_id: userId,
          doc_type: 'resume',
          doc_number: '',
          file_name: resumeFile.name,
          file_url: resumeUrl,
          verified_by_admin: false,
        });
      }

      const { error: docsErr } = await supabase
        .from('employee_documents')
        .insert(docsToInsert);

      if (docsErr) {
        throw new Error(`Profile saved, but document records failed: ${docsErr.message}`);
      }

      // Sign out pending account until Admin verifies and activates it
      await supabase.auth.signOut();
      setSubmitted(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Onboarding registration failed.');
    } finally {
      setSubmitting(false);
    }
  };

  if (submitted) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4">
        <div className="w-full max-w-md bg-white border border-slate-200 rounded-2xl p-6 sm:p-8 text-center space-y-5 shadow-xs">
          <div className="w-14 h-14 rounded-2xl bg-emerald-50 text-[#0F5132] flex items-center justify-center mx-auto">
            <CheckCircle2 className="w-8 h-8" />
          </div>
          <div className="space-y-1.5">
            <h1 className="text-xl font-bold text-slate-900">
              Onboarding Application Submitted
            </h1>
            <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
              Your profile and KYC documents have been uploaded securely to{' '}
              <strong>Tulsi Green</strong>. Once your Admin verifies your documents and activates
              your account, your Offer, Appointment &amp; Joining Letters and Digital ID Card will
              be ready automatically.
            </p>
          </div>
          <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-600 text-left space-y-1">
            <p>
              <span className="font-semibold text-slate-800">Status:</span> Pending Admin Approval
            </p>
            <p>
              <span className="font-semibold text-slate-800">Registered Email:</span>{' '}
              <span className="font-mono">{email.trim().toLowerCase()}</span>
            </p>
          </div>
          <Link
            href="/login"
            className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl bg-[#0F5132] hover:bg-[#15803D] text-white text-sm font-semibold transition-colors"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Back to Sign In</span>
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 py-6 px-4 sm:px-6">
      <div className="max-w-2xl mx-auto space-y-5">
        {/* Top Bar */}
        <div className="flex items-center justify-between">
          <Link
            href="/login"
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 hover:text-slate-900"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Back to Login</span>
          </Link>
          <div className="flex items-center gap-2">
            <div className="w-7 h-7 rounded-lg bg-[#0F5132] text-emerald-100 flex items-center justify-center">
              <Leaf className="w-4 h-4" />
            </div>
            <span className="text-sm font-bold text-slate-900">Tulsi Green</span>
          </div>
        </div>

        {/* Main Card */}
        <div className="bg-white border border-slate-200 rounded-2xl shadow-xs overflow-hidden">
          <div className="bg-[#0F5132] text-white px-6 py-5 flex items-center gap-3.5">
            <div className="w-11 h-11 rounded-xl bg-white/15 flex items-center justify-center shrink-0">
              <UserPlus className="w-5 h-5" />
            </div>
            <div>
              <h1 className="text-lg font-bold tracking-tight">
                Employee Self-Signup &amp; KYC Onboarding
              </h1>
              <p className="text-xs text-emerald-100/90 mt-0.5">
                Complete your profile and upload KYC documents for instant HR verification
              </p>
            </div>
          </div>

          <form onSubmit={handleSubmit} className="p-6 space-y-6">
            {error && (
              <div
                role="alert"
                className="flex items-start gap-2.5 p-3.5 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700"
              >
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{error}</span>
              </div>
            )}

            {/* Section 1: Personal & Account Credentials */}
            <section className="space-y-4">
              <div className="flex items-center gap-2 pb-2 border-b border-slate-100">
                <ShieldCheck className="w-4 h-4 text-[#0F5132]" />
                <h2 className="text-xs font-bold uppercase tracking-wider text-slate-700">
                  1. Personal &amp; Account Details
                </h2>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Full Name <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="e.g. Priya Sharma"
                    className="w-full px-3.5 py-2.5 text-sm border border-slate-200 rounded-xl focus:outline-none focus:border-[#15803D]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Work / Personal Email <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="priya@company.com"
                    className="w-full px-3.5 py-2.5 text-sm border border-slate-200 rounded-xl focus:outline-none focus:border-[#15803D]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Mobile / WhatsApp Number <span className="text-red-500">*</span>
                  </label>
                  <div className="flex gap-1.5">
                    <select
                      aria-label="Country code"
                      value={countryCode}
                      onChange={(e) => setCountryCode(e.target.value)}
                      className="px-2 py-2.5 text-xs font-mono border border-slate-200 rounded-xl bg-white"
                    >
                      {COUNTRY_CODES.map((c) => (
                        <option key={c.code} value={c.code}>
                          {c.label}
                        </option>
                      ))}
                    </select>
                    <input
                      type="tel"
                      inputMode="numeric"
                      required
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      placeholder="9876543210"
                      className="flex-1 px-3 py-2.5 text-sm font-mono tabular-nums border border-slate-200 rounded-xl focus:outline-none focus:border-[#15803D]"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Create Password <span className="text-red-500">*</span>
                  </label>
                  <div className="relative">
                    <input
                      type={showPassword ? 'text' : 'password'}
                      required
                      minLength={6}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Min 6 characters"
                      className="w-full pl-3.5 pr-10 py-2.5 text-sm border border-slate-200 rounded-xl focus:outline-none focus:border-[#15803D]"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((prev) => !prev)}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 p-1"
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>
              </div>
            </section>

            {/* Section 2: Role, Branch & Emergency Info */}
            <section className="space-y-4">
              <div className="flex items-center gap-2 pb-2 border-b border-slate-100">
                <Building2 className="w-4 h-4 text-[#0F5132]" />
                <h2 className="text-xs font-bold uppercase tracking-wider text-slate-700">
                  2. Role, Branch &amp; Emergency Details
                </h2>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Designation <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    value={designation}
                    onChange={(e) => setDesignation(e.target.value)}
                    placeholder="e.g. Store Associate / Chef / Cashier"
                    className="w-full px-3.5 py-2.5 text-sm border border-slate-200 rounded-xl focus:outline-none focus:border-[#15803D]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Department
                  </label>
                  <input
                    type="text"
                    value={department}
                    onChange={(e) => setDepartment(e.target.value)}
                    placeholder="e.g. Operations, Kitchen, Sales"
                    className="w-full px-3.5 py-2.5 text-sm border border-slate-200 rounded-xl focus:outline-none focus:border-[#15803D]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Assigned Branch / Outlet
                  </label>
                  <select
                    value={branchId}
                    onChange={(e) => setBranchId(e.target.value)}
                    disabled={loadingBranches}
                    className="w-full px-3.5 py-2.5 text-sm border border-slate-200 rounded-xl bg-white focus:outline-none focus:border-[#15803D]"
                  >
                    {branches.length === 0 ? (
                      <option value="">
                        {loadingBranches ? 'Loading branches...' : 'Assign later by Admin'}
                      </option>
                    ) : (
                      branches.map((b) => (
                        <option key={b.id} value={b.id}>
                          {b.name}
                        </option>
                      ))
                    )}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Date of Joining <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="date"
                    required
                    value={joiningDate}
                    onChange={(e) => setJoiningDate(e.target.value)}
                    className="w-full px-3.5 py-2.5 text-sm font-mono border border-slate-200 rounded-xl focus:outline-none focus:border-[#15803D]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Blood Group (for ID Card)
                  </label>
                  <select
                    value={bloodGroup}
                    onChange={(e) => setBloodGroup(e.target.value)}
                    className="w-full px-3.5 py-2.5 text-sm border border-slate-200 rounded-xl bg-white focus:outline-none focus:border-[#15803D]"
                  >
                    {BLOOD_GROUPS.map((bg) => (
                      <option key={bg} value={bg}>
                        {bg}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Emergency Contact Number <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="tel"
                    required
                    value={emergencyContact}
                    onChange={(e) => setEmergencyContact(e.target.value)}
                    placeholder="Family / Guardian phone"
                    className="w-full px-3.5 py-2.5 text-sm font-mono border border-slate-200 rounded-xl focus:outline-none focus:border-[#15803D]"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Residential Address
                  </label>
                  <input
                    type="text"
                    value={address}
                    onChange={(e) => setAddress(e.target.value)}
                    placeholder="Street, Locality, City, State, PIN"
                    className="w-full px-3.5 py-2.5 text-sm border border-slate-200 rounded-xl focus:outline-none focus:border-[#15803D]"
                  />
                </div>
              </div>
            </section>

            {/* Section 3: Bank Details */}
            <section className="space-y-4">
              <div className="flex items-center gap-2 pb-2 border-b border-slate-100">
                <CreditCard className="w-4 h-4 text-[#0F5132]" />
                <h2 className="text-xs font-bold uppercase tracking-wider text-slate-700">
                  3. Bank Details (For Salary Payouts)
                </h2>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Bank Account Number
                  </label>
                  <input
                    type="text"
                    value={bankAccount}
                    onChange={(e) => setBankAccount(e.target.value)}
                    placeholder="e.g. 50100234567890"
                    className="w-full px-3.5 py-2.5 text-sm font-mono border border-slate-200 rounded-xl focus:outline-none focus:border-[#15803D]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    IFSC Code
                  </label>
                  <input
                    type="text"
                    value={ifscCode}
                    onChange={(e) => setIfscCode(e.target.value.toUpperCase())}
                    placeholder="e.g. HDFC0001234"
                    className="w-full px-3.5 py-2.5 text-sm font-mono uppercase border border-slate-200 rounded-xl focus:outline-none focus:border-[#15803D]"
                  />
                </div>
              </div>
            </section>

            {/* Section 4: Mandatory & Optional KYC Uploads */}
            <section className="space-y-4">
              <div className="flex items-center gap-2 pb-2 border-b border-slate-100">
                <FileText className="w-4 h-4 text-[#0F5132]" />
                <h2 className="text-xs font-bold uppercase tracking-wider text-slate-700">
                  4. KYC &amp; Onboarding Document Upload (Max 5 MB each)
                </h2>
              </div>

              {/* Profile Photo (Mandatory) */}
              <div className="p-4 rounded-xl border border-slate-200 bg-slate-50/60 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="flex items-center gap-3.5">
                  {photoPreviewUrl ? (
                    /* eslint-disable-next-line @next/next/no-img-element */
                    <img
                      src={photoPreviewUrl}
                      alt="Profile preview"
                      className="w-14 h-14 rounded-xl object-cover border border-slate-200 shrink-0"
                    />
                  ) : (
                    <div className="w-14 h-14 rounded-xl bg-emerald-50 border border-emerald-200 text-[#0F5132] flex items-center justify-center shrink-0">
                      <Camera className="w-6 h-6" />
                    </div>
                  )}
                  <div>
                    <p className="text-xs font-bold text-slate-900">
                      Profile Photo <span className="text-red-500">*</span>
                    </p>
                    <p className="text-[11px] text-slate-500">
                      Required for your Digital ID Card (JPG, PNG, WEBP)
                    </p>
                    {photoFile && (
                      <p className="text-[11px] font-medium text-emerald-700 mt-0.5">
                        Selected: {photoFile.name}
                      </p>
                    )}
                  </div>
                </div>
                <label className="min-h-[40px] px-3.5 py-2 rounded-xl bg-white border border-slate-200 hover:bg-slate-100 text-xs font-semibold text-slate-700 inline-flex items-center justify-center gap-1.5 cursor-pointer shrink-0">
                  <Upload className="w-3.5 h-3.5" />
                  <span>{photoFile ? 'Change Photo' : 'Upload Photo'}</span>
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    onChange={(e) => handlePhotoChange(e.target.files?.[0] || null)}
                    className="hidden"
                  />
                </label>
              </div>

              {/* Aadhaar Card (Mandatory) */}
              <div className="p-4 rounded-xl border border-slate-200 bg-slate-50/60 space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <p className="text-xs font-bold text-slate-900">
                      Aadhaar Card / Government ID <span className="text-red-500">*</span>
                    </p>
                    <p className="text-[11px] text-slate-500">
                      PDF, JPG, or PNG · Required for HR verification
                    </p>
                    {aadhaarFile && (
                      <p className="text-[11px] font-medium text-emerald-700 mt-0.5">
                        Selected: {aadhaarFile.name}
                      </p>
                    )}
                  </div>
                  <label className="min-h-[40px] px-3.5 py-2 rounded-xl bg-white border border-slate-200 hover:bg-slate-100 text-xs font-semibold text-slate-700 inline-flex items-center justify-center gap-1.5 cursor-pointer shrink-0">
                    <Upload className="w-3.5 h-3.5" />
                    <span>{aadhaarFile ? 'Replace File' : 'Upload Aadhaar'}</span>
                    <input
                      type="file"
                      accept=".pdf,image/jpeg,image/png,image/webp"
                      onChange={(e) => handleKycFileSelect(e.target.files?.[0] || null, setAadhaarFile)}
                      className="hidden"
                    />
                  </label>
                </div>
                <input
                  type="text"
                  value={aadhaarNumber}
                  onChange={(e) => setAadhaarNumber(e.target.value)}
                  placeholder="Aadhaar / ID Number (e.g. XXXX-XXXX-1234)"
                  className="w-full px-3 py-2 text-xs font-mono border border-slate-200 rounded-lg bg-white focus:outline-none focus:border-[#15803D]"
                />
              </div>

              {/* PAN & Resume (Optional) */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="p-4 rounded-xl border border-slate-200 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <p className="text-xs font-bold text-slate-900">PAN Card (Optional)</p>
                      <p className="text-[11px] text-slate-500">PDF / JPG / PNG</p>
                    </div>
                    <label className="px-3 py-1.5 rounded-lg bg-slate-50 border border-slate-200 hover:bg-slate-100 text-[11px] font-semibold text-slate-700 inline-flex items-center gap-1 cursor-pointer shrink-0">
                      <Upload className="w-3 h-3" />
                      <span>{panFile ? 'Change' : 'Upload'}</span>
                      <input
                        type="file"
                        accept=".pdf,image/jpeg,image/png,image/webp"
                        onChange={(e) => handleKycFileSelect(e.target.files?.[0] || null, setPanFile)}
                        className="hidden"
                      />
                    </label>
                  </div>
                  {panFile && (
                    <p className="text-[11px] text-emerald-700 truncate">{panFile.name}</p>
                  )}
                  <input
                    type="text"
                    value={panNumber}
                    onChange={(e) => setPanNumber(e.target.value.toUpperCase())}
                    placeholder="PAN Number (e.g. ABCDE1234F)"
                    className="w-full px-3 py-2 text-xs font-mono uppercase border border-slate-200 rounded-lg focus:outline-none focus:border-[#15803D]"
                  />
                </div>

                <div className="p-4 rounded-xl border border-slate-200 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <p className="text-xs font-bold text-slate-900">
                        Resume / Experience Cert. (Optional)
                      </p>
                      <p className="text-[11px] text-slate-500">PDF / JPG / PNG</p>
                    </div>
                    <label className="px-3 py-1.5 rounded-lg bg-slate-50 border border-slate-200 hover:bg-slate-100 text-[11px] font-semibold text-slate-700 inline-flex items-center gap-1 cursor-pointer shrink-0">
                      <Upload className="w-3 h-3" />
                      <span>{resumeFile ? 'Change' : 'Upload'}</span>
                      <input
                        type="file"
                        accept=".pdf,image/jpeg,image/png,image/webp"
                        onChange={(e) =>
                          handleKycFileSelect(e.target.files?.[0] || null, setResumeFile)
                        }
                        className="hidden"
                      />
                    </label>
                  </div>
                  {resumeFile ? (
                    <p className="text-[11px] text-emerald-700 truncate">{resumeFile.name}</p>
                  ) : (
                    <p className="text-[11px] text-slate-400">
                      Upload CV or previous relieving letter if applicable.
                    </p>
                  )}
                </div>
              </div>
            </section>

            {/* Submit Button */}
            <div className="pt-2">
              <button
                type="submit"
                disabled={submitting}
                className="w-full min-h-[48px] inline-flex items-center justify-center gap-2 py-3 px-5 rounded-xl bg-[#0F5132] hover:bg-[#15803D] disabled:bg-slate-400 text-white text-sm font-semibold transition-colors shadow-xs"
              >
                {submitting ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Uploading KYC &amp; Submitting Application...</span>
                  </>
                ) : (
                  <>
                    <UserPlus className="w-4 h-4" />
                    <span>Submit Onboarding Application</span>
                  </>
                )}
              </button>
              <p className="text-[11px] text-center text-slate-500 mt-3">
                Already approved?{' '}
                <Link href="/login" className="font-semibold text-[#0F5132] hover:underline">
                  Sign in here
                </Link>
              </p>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}
