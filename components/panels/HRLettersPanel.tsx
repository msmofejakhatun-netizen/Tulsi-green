'use client';

import React, { useEffect, useState, useCallback, useMemo } from 'react';
import {
  FileBadge,
  Plus,
  Search,
  Printer,
  Trash2,
  Loader2,
  AlertCircle,
  CheckCircle2,
  X,
  FileText,
} from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { getTodayLocalDate } from '@/lib/payroll';
import {
  DEFAULT_COMPANY_SETTINGS,
  LETTER_TYPE_LABELS,
  buildLetterContentJson,
  getDisplayEmpCode,
} from '@/lib/hr-letters';
import HRLetterModal from '@/components/HRLetterModal';
import type {
  CompanySettings,
  GeneratedLetter,
  HrLetterType,
  UserProfile,
} from '@/types/database';

interface HRLettersPanelProps {
  currentUser: UserProfile;
  canManageLetters?: boolean;
}

const LETTER_TYPES: HrLetterType[] = ['offer', 'appointment', 'joining', 'experience'];

export default function HRLettersPanel({
  currentUser,
  canManageLetters = true,
}: HRLettersPanelProps) {
  const [letters, setLetters] = useState<GeneratedLetter[]>([]);
  const [employees, setEmployees] = useState<UserProfile[]>([]);
  const [companySettings, setCompanySettings] = useState<CompanySettings>(
    DEFAULT_COMPANY_SETTINGS
  );
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  // Filters
  const [searchQuery, setSearchQuery] = useState('');
  const [typeFilter, setTypeFilter] = useState<'all' | HrLetterType>('all');

  // Preview Modal
  const [previewLetter, setPreviewLetter] = useState<GeneratedLetter | null>(null);

  // Generate Letter Modal
  const [createOpen, setCreateOpen] = useState(false);
  const [selectedUserId, setSelectedUserId] = useState('');
  const [letterType, setLetterType] = useState<HrLetterType>('offer');
  const [issueDate, setIssueDate] = useState(getTodayLocalDate());
  const [reportingManager, setReportingManager] = useState('Branch Operations Manager');
  const [probationDays, setProbationDays] = useState('90');
  const [workingHours, setWorkingHours] = useState('9 hours/day (as per shift roster)');
  const [relievingDate, setRelievingDate] = useState(getTodayLocalDate());
  const [customRemarks, setCustomRemarks] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    await Promise.resolve();
    setLoading(true);
    setError(null);
    try {
      const [lettersRes, usersRes, companyRes] = await Promise.all([
        supabase
          .from('generated_letters')
          .select(
            '*, users!generated_letters_user_id_fkey(id, emp_code, full_name, email, designation, department, role)'
          )
          .order('created_at', { ascending: false }),
        supabase
          .from('users')
          .select('*, branches(*)')
          .order('full_name', { ascending: true }),
        supabase.from('company_settings').select('*').eq('id', 1).maybeSingle(),
      ]);

      if (lettersRes.error) {
        throw new Error(
          `Unable to load generated_letters (${lettersRes.error.message}). Run the latest supabase/migration.sql.`
        );
      }
      if (usersRes.error) throw usersRes.error;

      const empList = ((usersRes.data as UserProfile[]) ?? []).filter(
        (u) => u.onboarding_status !== 'rejected'
      );
      setEmployees(empList);
      setLetters((lettersRes.data as GeneratedLetter[]) ?? []);
      if (companyRes.data) {
        setCompanySettings(companyRes.data as CompanySettings);
      }
      if (!selectedUserId && empList.length > 0) {
        setSelectedUserId(empList[0].id);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load HR letters.');
    } finally {
      setLoading(false);
    }
  }, [selectedUserId]);

  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => {
      if (active) return loadData();
    });
    return () => {
      active = false;
    };
  }, [loadData]);

  const filteredLetters = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return letters.filter((item) => {
      if (typeFilter !== 'all' && item.letter_type !== typeFilter) return false;
      if (!q) return true;
      const empName = (
        item.content_json?.employee_name ||
        item.users?.full_name ||
        ''
      ).toLowerCase();
      const empCode = (item.content_json?.emp_code || item.users?.emp_code || '').toLowerCase();
      const refNo = (item.content_json?.reference_no || '').toLowerCase();
      return empName.includes(q) || empCode.includes(q) || refNo.includes(q);
    });
  }, [letters, searchQuery, typeFilter]);

  const handleGenerateLetter = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setFeedback(null);

    const emp = employees.find((u) => u.id === selectedUserId);
    if (!emp) {
      setError('Select an employee first.');
      return;
    }

    setSubmitting(true);
    try {
      const contentJson = buildLetterContentJson(emp, letterType, {
        reportingManager,
        probationDays: Number(probationDays) || 90,
        workingHours,
        relievingDate: letterType === 'experience' ? relievingDate : undefined,
        customRemarks,
        branchName: emp.branches?.name || 'Head Office',
      });

      const { data: inserted, error: insertErr } = await supabase
        .from('generated_letters')
        .insert({
          organization_id: emp.organization_id || currentUser.organization_id || null,
          user_id: emp.id,
          letter_type: letterType,
          issue_date: issueDate || getTodayLocalDate(),
          content_json: contentJson,
          issued_by: currentUser.id,
        })
        .select(
          '*, users!generated_letters_user_id_fkey(id, emp_code, full_name, email, designation, department, role)'
        )
        .single();

      if (insertErr) throw insertErr;

      setCreateOpen(false);
      setCustomRemarks('');
      setFeedback(`${LETTER_TYPE_LABELS[letterType]} generated for ${emp.full_name}.`);
      await loadData();
      if (inserted) {
        setPreviewLetter(inserted as GeneratedLetter);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to generate HR letter.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDeleteLetter = async (id: string) => {
    setDeletingId(id);
    setError(null);
    setFeedback(null);
    try {
      const { error: delErr } = await supabase
        .from('generated_letters')
        .delete()
        .eq('id', id);
      if (delErr) throw delErr;
      setLetters((prev) => prev.filter((l) => l.id !== id));
      setFeedback('HR letter removed.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to delete letter.');
    } finally {
      setDeletingId(null);
    }
  };

  const counts = useMemo(() => {
    return {
      offer: letters.filter((l) => l.letter_type === 'offer').length,
      appointment: letters.filter((l) => l.letter_type === 'appointment').length,
      joining: letters.filter((l) => l.letter_type === 'joining').length,
      experience: letters.filter((l) => l.letter_type === 'experience').length,
    };
  }, [letters]);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-serif text-xl font-bold text-[#F5F5F0]">Automated HR Letters</h1>
          <p className="text-xs text-[#9CA3AF] mt-0.5">
            Generate, preview, and export official A4 Offer, Appointment, Joining, and Experience Letters on your company letterhead
          </p>
        </div>
        {canManageLetters && (
          <button
            type="button"
            onClick={() => {
              setError(null);
              setFeedback(null);
              setCreateOpen(true);
            }}
            className="min-h-[42px] px-4 py-2 rounded-xl bg-[#A31C1B] hover:bg-[#B92423] text-[#F5F5F0] text-xs font-semibold inline-flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 self-start sm:self-auto"
          >
            <Plus className="w-4 h-4" />
            <span>Generate New Letter</span>
          </button>
        )}
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {LETTER_TYPES.map((type) => (
          <div
            key={type}
            className="bg-[#171717] border border-white/[0.08] rounded-xl p-4 flex items-center justify-between shadow-[0_10px_28px_rgba(0,0,0,0.4)]"
          >
            <div>
              <p className="text-xs text-[#9CA3AF] font-medium">{LETTER_TYPE_LABELS[type]}</p>
              <p className="text-2xl font-bold font-mono tabular-nums text-[#F5F5F0] mt-1">
                {counts[type]}
              </p>
            </div>
            <div className="w-9 h-9 rounded-lg bg-[#0F3322] border border-[#4D7C3E]/40 text-[#6EE7B7] flex items-center justify-center shrink-0">
              <FileBadge className="w-4 h-4" />
            </div>
          </div>
        ))}
      </div>

      {feedback && (
        <div className="flex items-center gap-2 p-3.5 rounded-xl bg-[#0F3322] border border-[#4D7C3E]/40 text-xs text-[#86EFAC]">
          <CheckCircle2 className="w-4 h-4 text-[#6EE7B7] shrink-0" />
          <span>{feedback}</span>
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="flex items-start gap-2 p-3.5 rounded-xl bg-[#A31C1B]/20 border border-[#A31C1B]/45 text-xs text-[#FCA5A5]"
        >
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}

      {/* Search & Filter Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-[#6B7280] absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search by employee name, EMP code, or reference no..."
            className="w-full pl-10 pr-3.5 py-2.5 text-xs bg-[#0D1410] border border-[#F5F5F0]/14 text-[#F5F5F0] placeholder:text-[#6B7280] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#4D7C3E]/30 focus:border-[#4D7C3E]"
          />
        </div>
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1 sm:pb-0">
          {(['all', ...LETTER_TYPES] as const).map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => setTypeFilter(t)}
              className={`px-3 py-2 rounded-lg text-xs font-semibold whitespace-nowrap transition-colors ${
                typeFilter === t
                  ? 'bg-[#A31C1B] text-[#F5F5F0]'
                  : 'bg-[#171717] border border-white/[0.08] text-[#9CA3AF] hover:bg-white/[0.05] hover:text-[#F5F5F0]'
              }`}
            >
              {t === 'all' ? 'All Letters' : LETTER_TYPE_LABELS[t].replace(' Letter', '')}
            </button>
          ))}
        </div>
      </div>

      {/* Letters Table */}
      <div className="bg-[#171717] border border-white/[0.08] rounded-xl overflow-hidden shadow-[0_10px_28px_rgba(0,0,0,0.4)]">
        {loading ? (
          <div className="p-6 space-y-3">
            {[1, 2, 3].map((i) => (
              <div key={i} className="h-14 bg-white/[0.05] rounded-lg animate-pulse" />
            ))}
          </div>
        ) : filteredLetters.length === 0 ? (
          <div className="p-10 text-center space-y-2">
            <FileText className="w-8 h-8 text-[#6B7280] mx-auto" />
            <p className="text-sm font-semibold text-[#F5F5F0]">No HR letters generated yet</p>
            <p className="text-xs text-[#9CA3AF]">
              Generate Offer, Appointment, Joining, or Experience letters using the button above or
              by approving pending employee onboarding applications.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#0D1410] border-b border-white/[0.08] text-[#9CA3AF]">
                <tr>
                  <th className="px-4 py-3 font-semibold">Employee</th>
                  <th className="px-4 py-3 font-semibold">Letter Type</th>
                  <th className="px-4 py-3 font-semibold">Reference No.</th>
                  <th className="px-4 py-3 font-semibold">Issue Date</th>
                  <th className="px-4 py-3 font-semibold text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.06]">
                {filteredLetters.map((item) => (
                  <tr key={item.id} className="hover:bg-white/[0.03] transition-colors">
                    <td className="px-4 py-3">
                      <p className="font-semibold text-[#F5F5F0]">
                        {item.content_json?.employee_name || item.users?.full_name || 'Employee'}
                      </p>
                      <p className="text-[11px] font-mono text-[#9CA3AF]">
                        {item.content_json?.emp_code || item.users?.emp_code || '—'} ·{' '}
                        {item.content_json?.designation || item.users?.designation || 'Staff'}
                      </p>
                    </td>
                    <td className="px-4 py-3 font-semibold text-[#86EFAC]">
                      {LETTER_TYPE_LABELS[item.letter_type]}
                    </td>
                    <td className="px-4 py-3 font-mono tabular-nums text-[#D1D5DB]">
                      {item.content_json?.reference_no || '—'}
                    </td>
                    <td className="px-4 py-3 font-mono tabular-nums text-[#9CA3AF]">
                      {item.issue_date}
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex items-center justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => setPreviewLetter(item)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0F3322] border border-[#4D7C3E]/40 hover:bg-[#1F5E3B] text-[#6EE7B7] hover:text-[#F5F5F0] font-semibold transition-colors whitespace-nowrap"
                        >
                          <Printer className="w-3.5 h-3.5" />
                          <span>Preview / PDF</span>
                        </button>
                        {canManageLetters && (
                          <button
                            type="button"
                            disabled={deletingId === item.id}
                            onClick={() => handleDeleteLetter(item.id)}
                            className="p-1.5 rounded-lg text-[#9CA3AF] hover:text-[#FCA5A5] hover:bg-[#A31C1B]/20 transition-colors"
                            aria-label="Delete letter"
                          >
                            {deletingId === item.id ? (
                              <Loader2 className="w-4 h-4 animate-spin" />
                            ) : (
                              <Trash2 className="w-4 h-4" />
                            )}
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Generate New Letter Modal */}
      {createOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4 overflow-y-auto"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-[#171717] border border-white/[0.08] rounded-2xl w-full max-w-lg shadow-[0_12px_36px_rgba(0,0,0,0.6)] overflow-hidden">
            <div className="px-6 py-4 border-b border-white/[0.08] flex items-center justify-between">
              <h2 className="font-serif text-base font-bold text-[#F5F5F0]">Generate Official HR Letter</h2>
              <button
                type="button"
                onClick={() => setCreateOpen(false)}
                className="p-1.5 rounded-lg text-[#9CA3AF] hover:bg-white/[0.06] hover:text-[#F5F5F0]"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleGenerateLetter} className="p-6 space-y-4">
              <div>
                <label className="block text-xs font-semibold text-[#D1D5DB] mb-1">
                  Select Employee
                </label>
                <select
                  required
                  value={selectedUserId}
                  onChange={(e) => setSelectedUserId(e.target.value)}
                  className="w-full px-3.5 py-2.5 text-sm bg-[#0D1410] border border-[#F5F5F0]/14 text-[#F5F5F0] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#4D7C3E]/30 focus:border-[#4D7C3E]"
                >
                  {employees.map((emp) => (
                    <option key={emp.id} value={emp.id} className="bg-[#171717] text-[#F5F5F0]">
                      {emp.full_name} ({getDisplayEmpCode(emp)}) — {emp.designation || emp.role}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-[#D1D5DB] mb-1">
                    Letter Type
                  </label>
                  <select
                    value={letterType}
                    onChange={(e) => setLetterType(e.target.value as HrLetterType)}
                    className="w-full px-3.5 py-2.5 text-sm bg-[#0D1410] border border-[#F5F5F0]/14 text-[#F5F5F0] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#4D7C3E]/30 focus:border-[#4D7C3E]"
                  >
                    {LETTER_TYPES.map((t) => (
                      <option key={t} value={t} className="bg-[#171717] text-[#F5F5F0]">
                        {LETTER_TYPE_LABELS[t]}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#D1D5DB] mb-1">
                    Issue Date
                  </label>
                  <input
                    type="date"
                    required
                    value={issueDate}
                    onChange={(e) => setIssueDate(e.target.value)}
                    className="w-full px-3.5 py-2.5 text-sm font-mono bg-[#0D1410] border border-[#F5F5F0]/14 text-[#F5F5F0] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#4D7C3E]/30 focus:border-[#4D7C3E]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-[#D1D5DB] mb-1">
                    Reporting Manager
                  </label>
                  <input
                    type="text"
                    value={reportingManager}
                    onChange={(e) => setReportingManager(e.target.value)}
                    className="w-full px-3.5 py-2.5 text-sm bg-[#0D1410] border border-[#F5F5F0]/14 text-[#F5F5F0] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#4D7C3E]/30 focus:border-[#4D7C3E]"
                  />
                </div>

                {letterType === 'experience' ? (
                  <div>
                    <label className="block text-xs font-semibold text-[#D1D5DB] mb-1">
                      Last Working / Relieving Date
                    </label>
                    <input
                      type="date"
                      required
                      value={relievingDate}
                      onChange={(e) => setRelievingDate(e.target.value)}
                      className="w-full px-3.5 py-2.5 text-sm font-mono bg-[#0D1410] border border-[#F5F5F0]/14 text-[#F5F5F0] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#4D7C3E]/30 focus:border-[#4D7C3E]"
                    />
                  </div>
                ) : (
                  <div>
                    <label className="block text-xs font-semibold text-[#D1D5DB] mb-1">
                      Probation Period (Days)
                    </label>
                    <input
                      type="number"
                      min={0}
                      max={365}
                      value={probationDays}
                      onChange={(e) => setProbationDays(e.target.value)}
                      className="w-full px-3.5 py-2.5 text-sm font-mono bg-[#0D1410] border border-[#F5F5F0]/14 text-[#F5F5F0] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#4D7C3E]/30 focus:border-[#4D7C3E]"
                    />
                  </div>
                )}
              </div>

              {letterType !== 'experience' && (
                <div>
                  <label className="block text-xs font-semibold text-[#D1D5DB] mb-1">
                    Working Hours &amp; Shift Terms
                  </label>
                  <input
                    type="text"
                    value={workingHours}
                    onChange={(e) => setWorkingHours(e.target.value)}
                    className="w-full px-3.5 py-2.5 text-sm bg-[#0D1410] border border-[#F5F5F0]/14 text-[#F5F5F0] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#4D7C3E]/30 focus:border-[#4D7C3E]"
                  />
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold text-[#D1D5DB] mb-1">
                  Additional HR Remarks / Clauses (Optional)
                </label>
                <textarea
                  rows={2}
                  value={customRemarks}
                  onChange={(e) => setCustomRemarks(e.target.value)}
                  placeholder="Optional custom note printed on the official letter..."
                  className="w-full px-3.5 py-2 text-sm bg-[#0D1410] border border-[#F5F5F0]/14 text-[#F5F5F0] placeholder:text-[#6B7280] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#4D7C3E]/30 focus:border-[#4D7C3E]"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setCreateOpen(false)}
                  className="px-4 py-2 rounded-xl border border-white/[0.08] bg-white/[0.05] text-xs font-semibold text-[#D1D5DB] hover:bg-white/[0.1]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="min-h-[40px] px-4 py-2 rounded-xl bg-[#A31C1B] hover:bg-[#B92423] disabled:opacity-50 text-[#F5F5F0] text-xs font-semibold inline-flex items-center gap-2"
                >
                  {submitting ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <FileBadge className="w-4 h-4" />
                  )}
                  <span>Generate &amp; Preview</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Official Letterhead Preview & Print Modal */}
      <HRLetterModal
        letter={previewLetter}
        companySettings={companySettings}
        onClose={() => setPreviewLetter(null)}
      />
    </div>
  );
}
