'use client';

import React, { useEffect, useState, useCallback } from 'react';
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
} from 'lucide-react';
import { supabase, createNonPersistingSupabaseClient } from '@/lib/supabase';
import { formatCurrency } from '@/lib/payroll';
import type {
  AttendanceMode,
  Branch,
  SalaryType,
  UserProfile,
  UserRole,
} from '@/types/database';

interface UsersPanelProps {
  currentUser: UserProfile;
  canViewSalary: boolean;
}

interface UserFormState {
  full_name: string;
  email: string;
  password: string;
  phone: string;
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
  role: 'staff',
  branch_id: '',
  base_salary: '25000',
  salary_type: 'monthly',
  attendance_mode: 'both',
  is_active: true,
};

export default function UsersPanel({ currentUser, canViewSalary }: UsersPanelProps) {
  const [users, setUsers] = useState<UserProfile[]>([]);
  const [branches, setBranches] = useState<Branch[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState<'all' | UserRole>('all');

  const [modalOpen, setModalOpen] = useState(false);
  const [editingUser, setEditingUser] = useState<UserProfile | null>(null);
  const [form, setForm] = useState<UserFormState>(DEFAULT_FORM);
  const [showPassword, setShowPassword] = useState(false);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const isAdmin = currentUser.role === 'admin';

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

  const openAddModal = () => {
    setEditingUser(null);
    setForm({
      ...DEFAULT_FORM,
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

    const cleanedPhone = form.phone.trim().replace(/[\s\-()]/g, '');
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
          role: isAdmin ? form.role : editingUser.role,
          branch_id: form.branch_id || null,
          salary_type: form.salary_type,
          attendance_mode: form.attendance_mode,
          is_active: form.is_active,
        };

        if (canViewSalary || isAdmin) {
          updatePayload.base_salary = numericSalary;
        }

        const { error: updateErr } = await supabase
          .from('users')
          .update(updatePayload)
          .eq('id', editingUser.id);

        if (updateErr) throw updateErr;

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
          role: assignedRole,
          branch_id: form.branch_id || null,
          base_salary: numericSalary,
          salary_type: form.salary_type,
          attendance_mode: form.attendance_mode,
          is_active: true,
        });

        if (insertError) {
          throw new Error(
            `Auth account created, but profile insert failed: ${insertError.message}`
          );
        }

        setFeedback(
          `Created ${assignedRole} account for ${form.full_name.trim()} (${form.email.trim()}). Your session remained active.`
        );
        setModalOpen(false);
        await loadData();
      }
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Unable to save user.');
    } finally {
      setSaving(false);
    }
  };

  const filteredUsers = users.filter((u) => {
    const matchesRole = roleFilter === 'all' || u.role === roleFilter;
    const q = search.trim().toLowerCase();
    const matchesQuery =
      !q ||
      u.full_name.toLowerCase().includes(q) ||
      u.email.toLowerCase().includes(q) ||
      (u.phone || '').toLowerCase().includes(q);
    return matchesRole && matchesQuery;
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-slate-900">Staff &amp; User Directory</h2>
          <p className="text-sm text-slate-500 mt-0.5">
            Provision employee accounts, branch assignments, salary rates, and attendance modes
          </p>
        </div>
        <button
          type="button"
          onClick={openAddModal}
          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-[#0F5132] hover:bg-[#15803D] text-white text-xs font-semibold transition-colors whitespace-nowrap shrink-0 self-start sm:self-auto"
        >
          <UserPlus className="w-4 h-4" />
          <span>Add New User</span>
        </button>
      </div>

      {feedback && (
        <div className="flex items-center gap-2.5 p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-sm text-emerald-800">
          <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600" />
          <span>{feedback}</span>
        </div>
      )}

      {error && (
        <div className="flex items-center gap-2.5 p-3.5 rounded-xl bg-red-50 border border-red-200 text-sm text-red-700">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Filter Toolbar */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by name, email, or phone..."
            className="w-full pl-9 pr-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-[#15803D]"
          />
        </div>

        <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg self-start sm:self-auto">
          {(['all', 'admin', 'manager', 'staff'] as const).map((role) => (
            <button
              key={role}
              type="button"
              onClick={() => setRoleFilter(role)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md capitalize transition-colors whitespace-nowrap ${
                roleFilter === role
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {role}
            </button>
          ))}
        </div>
      </div>

      {/* Users Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        {loading ? (
          <div className="p-6 space-y-3">
            {[1, 2, 3, 4].map((row) => (
              <div key={row} className="h-11 bg-slate-100 rounded-lg animate-pulse" />
            ))}
          </div>
        ) : filteredUsers.length === 0 ? (
          <div className="p-10 text-center">
            <p className="text-sm font-medium text-slate-700">No matching users found</p>
            <p className="text-xs text-slate-500 mt-1">
              Add a new employee or adjust your search filter.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-500">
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
              <tbody className="divide-y divide-slate-200">
                {filteredUsers.map((u) => {
                  const canEditRow = isAdmin || u.role !== 'admin';
                  return (
                    <tr key={u.id} className="hover:bg-slate-50/80 transition-colors">
                      <td className="px-5 py-3.5">
                        <p className="font-semibold text-slate-900">{u.full_name}</p>
                        <p className="text-xs text-slate-500">
                          {u.email}
                          {u.phone ? ` · ${u.phone}` : ''}
                        </p>
                      </td>
                      <td className="px-5 py-3.5 text-xs">
                        <span className="font-medium text-slate-800 capitalize">{u.role}</span>
                        <span className="text-slate-300 mx-1.5">·</span>
                        <span className={u.is_active ? 'text-emerald-700 font-medium' : 'text-red-600 font-medium'}>
                          {u.is_active ? 'Active' : 'Inactive'}
                        </span>
                      </td>
                      <td className="px-5 py-3.5 text-xs text-slate-700">
                        {u.branches?.name || 'Unassigned'}
                      </td>
                      <td className="px-5 py-3.5 text-xs text-slate-600 capitalize">
                        {u.attendance_mode.replace('_', ' ')}
                      </td>
                      {(canViewSalary || isAdmin) && (
                        <td className="px-5 py-3.5 text-right font-mono tabular-nums text-xs text-slate-900">
                          {formatCurrency(Number(u.base_salary || 0))}
                          <span className="text-slate-400 ml-1">
                            /{u.salary_type === 'hourly' ? 'hr' : 'mo'}
                          </span>
                        </td>
                      )}
                      <td className="px-5 py-3.5 text-right">
                        {canEditRow && (
                          <button
                            type="button"
                            onClick={() => openEditModal(u)}
                            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-200 hover:bg-slate-100 text-slate-700 text-xs font-medium transition-colors"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                            <span>Edit</span>
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Add / Edit User Modal */}
      {modalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-sm p-4 overflow-y-auto"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-xl shadow-xl my-8">
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200">
              <h3 className="text-base font-semibold text-slate-900">
                {editingUser ? `Edit User — ${editingUser.full_name}` : 'Add New User Account'}
              </h3>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="p-2 rounded-lg text-slate-500 hover:bg-slate-100"
                aria-label="Close modal"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="p-6 space-y-4">
              {formError && (
                <div className="flex items-start gap-2 p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{formError}</span>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Full Name
                  </label>
                  <input
                    type="text"
                    required
                    value={form.full_name}
                    onChange={(e) => setForm((f) => ({ ...f, full_name: e.target.value }))}
                    placeholder="e.g. Aarav Patel"
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-[#15803D]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Phone Number (with country code)
                  </label>
                  <input
                    type="tel"
                    value={form.phone}
                    onChange={(e) => setForm((f) => ({ ...f, phone: e.target.value }))}
                    placeholder="+919876543210"
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-[#15803D]"
                  />
                  <p className="text-[11px] text-slate-400 mt-1">
                    Required in E.164 format (+91...) for Mobile SMS / WhatsApp OTP login
                  </p>
                </div>
              </div>

              {!editingUser && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Email Address
                    </label>
                    <input
                      type="email"
                      required
                      value={form.email}
                      onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))}
                      placeholder="staff@company.com"
                      className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-[#15803D]"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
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
                        className="w-full px-3 py-2 pr-9 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-[#15803D]"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((p) => !p)}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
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
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Role
                  </label>
                  <select
                    value={form.role}
                    disabled={!isAdmin}
                    onChange={(e) => setForm((f) => ({ ...f, role: e.target.value as UserRole }))}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white disabled:bg-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-[#15803D]"
                  >
                    <option value="staff">Staff</option>
                    {isAdmin && <option value="manager">Manager</option>}
                    {isAdmin && <option value="admin">Admin</option>}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Assigned Branch / Outlet
                  </label>
                  <select
                    value={form.branch_id}
                    onChange={(e) => setForm((f) => ({ ...f, branch_id: e.target.value }))}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-[#15803D]"
                  >
                    <option value="">Unassigned</option>
                    {branches.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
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
                    className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-200 rounded-lg disabled:bg-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-[#15803D]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Salary Type
                  </label>
                  <select
                    value={form.salary_type}
                    onChange={(e) =>
                      setForm((f) => ({ ...f, salary_type: e.target.value as SalaryType }))
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-[#15803D]"
                  >
                    <option value="monthly">Monthly</option>
                    <option value="hourly">Hourly</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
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
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-[#15803D]"
                  >
                    <option value="both">Selfie + GPS Location</option>
                    <option value="selfie_only">Selfie Only</option>
                    <option value="location_only">Location Only</option>
                  </select>
                </div>
              </div>

              {editingUser && (
                <div className="flex items-center justify-between pt-2 border-t border-slate-200">
                  <div>
                    <p className="text-xs font-semibold text-slate-700">Account Active Status</p>
                    <p className="text-[11px] text-slate-500">
                      Inactive employees cannot sign in or punch attendance
                    </p>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={form.is_active}
                    onClick={() => setForm((f) => ({ ...f, is_active: !f.is_active }))}
                    className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors ${
                      form.is_active ? 'bg-emerald-600' : 'bg-slate-300'
                    }`}
                  >
                    <span
                      className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                        form.is_active ? 'translate-x-6' : 'translate-x-1'
                      }`}
                    />
                  </button>
                </div>
              )}

              <div className="pt-4 border-t border-slate-200 flex items-center justify-end gap-3">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="px-4 py-2 text-xs font-medium rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-lg bg-[#0F5132] hover:bg-[#15803D] disabled:bg-slate-400 text-white transition-colors"
                >
                  {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>{editingUser ? 'Save Changes' : 'Create User Account'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
