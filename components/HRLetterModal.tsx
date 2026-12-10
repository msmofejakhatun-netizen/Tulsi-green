'use client';

import React, { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { X, Printer, Mail, Phone, MapPin } from 'lucide-react';
import { formatCurrency } from '@/lib/payroll';
import {
  DEFAULT_COMPANY_SETTINGS,
  LETTER_TYPE_LABELS,
  isSafeHttpUrl,
} from '@/lib/hr-letters';
import type { CompanySettings, GeneratedLetter } from '@/types/database';

interface HRLetterModalProps {
  letter: GeneratedLetter | null;
  companySettings?: CompanySettings | null;
  onClose: () => void;
  theme?: 'dark' | 'light';
}

function formatReadableDate(isoDate?: string | null): string {
  if (!isoDate) return '—';
  const parsed = new Date(`${isoDate.slice(0, 10)}T00:00:00`);
  if (Number.isNaN(parsed.getTime())) return isoDate;
  return parsed.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'long',
    year: 'numeric',
  });
}

export default function HRLetterModal({
  letter,
  companySettings,
  onClose,
  theme = 'dark',
}: HRLetterModalProps) {
  const articleRef = useRef<HTMLElement | null>(null);
  const isLight = theme === 'light';

  useEffect(() => {
    if (!letter) return;
    document.body.classList.add('printing-hr-letter');
    return () => {
      document.body.classList.remove('printing-hr-letter');
    };
  }, [letter]);

  if (!letter || typeof document === 'undefined') return null;

  const company = companySettings || DEFAULT_COMPANY_SETTINGS;
  const data = letter.content_json;
  const letterTitle = LETTER_TYPE_LABELS[letter.letter_type] || 'Official HR Letter';
  const hasLogo = isSafeHttpUrl(company.logo_url);
  const hasSignature = isSafeHttpUrl(company.signature_url);

  const handlePrint = async () => {
    // Ensure high-resolution logo & signature images are decoded before printing/PDF export
    const imgs = articleRef.current?.querySelectorAll('img');
    if (imgs && imgs.length > 0) {
      await Promise.all(
        Array.from(imgs).map((img) => {
          if (img.complete && img.naturalWidth > 0) {
            return typeof img.decode === 'function' ? img.decode().catch(() => {}) : Promise.resolve();
          }
          return new Promise<void>((resolve) => {
            const done = () => resolve();
            img.addEventListener('load', done, { once: true });
            img.addEventListener('error', done, { once: true });
            window.setTimeout(done, 1500);
          });
        })
      );
    }

    const previousTitle = document.title;
    const safeFileTitle = `${letterTitle} - ${data.employee_name} (${data.reference_no})`
      .replace(/[\\/:*?"<>|]+/g, ' ')
      .trim();
    document.title = safeFileTitle;

    const restoreTitle = () => {
      document.title = previousTitle;
    };
    window.addEventListener('afterprint', restoreTitle, { once: true });
    window.print();
    window.setTimeout(restoreTitle, 1000);
  };

  return createPortal(
    <div
      className={`fixed inset-0 z-50 flex items-start justify-center p-3 sm:p-6 overflow-y-auto print-letter-portal ${
        isLight
          ? 'bg-slate-900/50 backdrop-blur-xs'
          : 'bg-[#06110C]/85 backdrop-blur-sm'
      }`}
      role="dialog"
      aria-modal="true"
      aria-labelledby="hr-letter-modal-title"
    >
      <div
        className={`bg-white rounded-2xl w-full max-w-[820px] my-2 overflow-hidden print-only-letter ${
          isLight
            ? 'border border-slate-200 shadow-2xl'
            : 'border border-white/[0.12] shadow-[0_16px_44px_rgba(0,0,0,0.65)]'
        }`}
      >
        {/* Top Action Bar (hidden in print) */}
        <div
          className={`flex items-center justify-between px-5 sm:px-6 py-4 no-print sticky top-0 rounded-t-2xl z-10 ${
            isLight
              ? 'border-b border-slate-200 bg-white'
              : 'border-b border-white/[0.08] bg-[#171717]'
          }`}
        >
          <div className="min-w-0">
            <h2
              id="hr-letter-modal-title"
              className={`font-serif text-sm sm:text-base font-bold truncate ${
                isLight ? 'text-slate-900' : 'text-[#F5F5F0]'
              }`}
            >
              {letterTitle}
            </h2>
            <p
              className={`text-xs font-mono tabular-nums ${
                isLight ? 'text-slate-500' : 'text-[#9CA3AF]'
              }`}
            >
              Ref: {data.reference_no} · Issued {formatReadableDate(letter.issue_date)}
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => void handlePrint()}
              className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg bg-[#A31C1B] hover:bg-[#B92423] text-white text-xs font-semibold transition-colors whitespace-nowrap"
            >
              <Printer className="w-4 h-4" />
              <span>Download PDF / Print</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className={`p-2 rounded-lg transition-colors ${
                isLight
                  ? 'text-slate-500 hover:text-slate-900 hover:bg-slate-100'
                  : 'text-[#9CA3AF] hover:text-[#F5F5F0] hover:bg-white/[0.08]'
              }`}
              aria-label="Close letter preview"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Official A4 Letterhead Body */}
        <article
          ref={articleRef}
          className="p-6 sm:p-11 print:p-0 text-slate-800 space-y-6 print:space-y-5 text-sm leading-relaxed"
        >
          {/* Full-Width Professional Corporate Letterhead Header */}
          <header className="print-avoid-break">
            <div className="flex flex-col sm:flex-row print:flex-row sm:items-center print:items-center justify-between gap-5 sm:gap-8 print:gap-6">
              {/* Left: Large Uncropped Company Logo */}
              <div className="shrink-0 flex items-center">
                {hasLogo && company.logo_url ? (
                  /* eslint-disable-next-line @next/next/no-img-element */
                  <img
                    src={company.logo_url}
                    alt={company.company_name}
                    loading="eager"
                    decoding="sync"
                    className="h-24 sm:h-[104px] print:h-[96px] w-auto max-w-[260px] sm:max-w-[300px] print:max-w-[260px] object-contain object-left block"
                  />
                ) : (
                  /* eslint-disable-next-line @next/next/no-img-element */
                  <img
                    src="/assets/aistudio/1000392896-removebg-preview_e41dcb37.png"
                    alt={company.company_name}
                    loading="eager"
                    decoding="sync"
                    className="h-16 sm:h-20 print:h-18 w-auto max-w-[240px] object-contain object-left block"
                  />
                )}
              </div>

              {/* Right: Company Name & Registered Corporate Contact Details */}
              <div className="flex-1 min-w-0 text-left sm:text-right print:text-right space-y-1.5">
                <h1 className="text-xl sm:text-2xl print:text-[22px] font-extrabold text-[#166534] tracking-tight leading-snug">
                  {company.company_name}
                </h1>
                {company.address && (
                  <p className="text-xs text-slate-600 leading-relaxed flex sm:justify-end print:justify-end items-start gap-1.5 max-w-md sm:ml-auto print:ml-auto">
                    <MapPin className="w-3.5 h-3.5 text-[#166534]/70 shrink-0 mt-0.5" />
                    <span>{company.address}</span>
                  </p>
                )}
                {(company.phone || company.email) && (
                  <div className="flex flex-wrap sm:justify-end print:justify-end items-center gap-x-4 gap-y-1 text-xs text-slate-700 pt-0.5">
                    {company.phone && (
                      <span className="inline-flex items-center gap-1.5 font-mono tabular-nums">
                        <Phone className="w-3.5 h-3.5 text-[#166534]/75 shrink-0" />
                        <span>{company.phone}</span>
                      </span>
                    )}
                    {company.email && (
                      <span className="inline-flex items-center gap-1.5">
                        <Mail className="w-3.5 h-3.5 text-[#166534]/75 shrink-0" />
                        <span>{company.email}</span>
                      </span>
                    )}
                  </div>
                )}
                {company.gst_cin && (
                  <p className="text-[11px] font-mono tracking-wide text-slate-500">
                    GSTIN / CIN: {company.gst_cin}
                  </p>
                )}
              </div>
            </div>

            {/* Dual-Rule Corporate Brand Divider (#166534 primary + warm gold accent) */}
            <div className="mt-5 pt-[3px] border-t-[2.5px] border-[#166534]">
              <div className="border-t border-[#C5A059]" />
            </div>
          </header>

          {/* Reference & Date Row */}
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-700">
            <p>
              <span className="font-semibold text-slate-900">Ref No:</span>{' '}
              <span className="font-mono tabular-nums">{data.reference_no}</span>
            </p>
            <p>
              <span className="font-semibold text-slate-900">Date:</span>{' '}
              <span>{formatReadableDate(letter.issue_date)}</span>
            </p>
          </div>

          {/* Addressee Block */}
          <div className="space-y-0.5 text-xs sm:text-sm print-avoid-break">
            <p className="font-semibold text-slate-900">To,</p>
            <p className="font-bold text-slate-900 text-base">{data.employee_name}</p>
            <p className="text-slate-600">
              Employee Code:{' '}
              <span className="font-mono font-semibold text-slate-800">{data.emp_code}</span>
            </p>
            <p className="text-slate-600">
              {data.designation} · {data.department} ({data.branch_name})
            </p>
            {data.employee_address && (
              <p className="text-slate-600">{data.employee_address}</p>
            )}
            <p className="text-slate-600">{data.employee_email}</p>
          </div>

          {/* Document Heading */}
          <div className="text-center py-2.5 border-y border-slate-200 bg-[#166534]/[0.04] print-avoid-break">
            <h2 className="text-sm sm:text-base font-bold uppercase tracking-[0.14em] text-[#166534]">
              {letterTitle}
            </h2>
          </div>

          {/* Dynamic Letter Body by Type */}
          {letter.letter_type === 'offer' && (
            <div className="space-y-4">
              <p>
                Dear <strong className="text-slate-900">{data.employee_name}</strong>,
              </p>
              <p>
                We are pleased to extend this formal offer of employment with{' '}
                <strong className="text-slate-900">{company.company_name}</strong> for the
                position of <strong className="text-slate-900">{data.designation}</strong> in the{' '}
                <strong className="text-slate-900">{data.department}</strong> department, based at{' '}
                <strong className="text-slate-900">{data.branch_name}</strong>.
              </p>
              <div className="border border-slate-200 rounded-lg overflow-hidden print-avoid-break">
                <table className="w-full text-xs sm:text-sm">
                  <tbody className="divide-y divide-slate-200">
                    <tr>
                      <td className="px-4 py-2.5 bg-slate-50 font-medium text-slate-600 w-48">
                        Position / Designation
                      </td>
                      <td className="px-4 py-2.5 font-semibold text-slate-900">
                        {data.designation}
                      </td>
                    </tr>
                    <tr>
                      <td className="px-4 py-2.5 bg-slate-50 font-medium text-slate-600">
                        Work Location / Branch
                      </td>
                      <td className="px-4 py-2.5 font-semibold text-slate-900">
                        {data.branch_name}
                      </td>
                    </tr>
                    <tr>
                      <td className="px-4 py-2.5 bg-slate-50 font-medium text-slate-600">
                        Proposed Date of Joining
                      </td>
                      <td className="px-4 py-2.5 font-semibold text-slate-900">
                        {formatReadableDate(data.joining_date)}
                      </td>
                    </tr>
                    <tr>
                      <td className="px-4 py-2.5 bg-slate-50 font-medium text-slate-600">
                        Reporting Manager
                      </td>
                      <td className="px-4 py-2.5 font-semibold text-slate-900">
                        {data.reporting_manager}
                      </td>
                    </tr>
                    <tr>
                      <td className="px-4 py-2.5 bg-slate-50 font-medium text-slate-600">
                        Offered Monthly Gross
                      </td>
                      <td className="px-4 py-2.5 font-mono tabular-nums font-bold text-[#0F5132]">
                        {formatCurrency(data.monthly_gross)}{' '}
                        <span className="font-sans text-xs font-normal text-slate-500">
                          (Annual CTC: {formatCurrency(data.annual_ctc)})
                        </span>
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
              <p>
                Your employment will be governed by standard company policies, confidentiality
                guidelines, and shift schedules communicated by your reporting manager. Please
                ensure all KYC documents remain verified in your employee document vault.
              </p>
              {data.custom_remarks && (
                <p className="text-slate-700 bg-slate-50 border border-slate-200 rounded-lg p-3 text-xs">
                  <strong className="text-slate-900">Special Notes:</strong> {data.custom_remarks}
                </p>
              )}
              <p>
                We look forward to welcoming you aboard and building a rewarding journey together
                at <strong className="text-slate-900">{company.company_name}</strong>.
              </p>
            </div>
          )}

          {letter.letter_type === 'appointment' && (
            <div className="space-y-4">
              <p>
                Dear <strong className="text-slate-900">{data.employee_name}</strong>,
              </p>
              <p>
                Further to your acceptance of our offer, we are pleased to formally appoint you as{' '}
                <strong className="text-slate-900">{data.designation}</strong> ({data.department})
                at <strong className="text-slate-900">{company.company_name}</strong>, assigned to{' '}
                <strong className="text-slate-900">{data.branch_name}</strong>, effective{' '}
                <strong className="text-slate-900">{formatReadableDate(data.joining_date)}</strong>.
              </p>

              {/* Terms & Conditions */}
              <div className="space-y-2">
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-900">
                  1. Key Terms of Employment
                </h3>
                <ul className="list-disc pl-5 space-y-1.5 text-slate-700 text-xs sm:text-sm">
                  <li>
                    <strong>Probation Period:</strong> You will be on probation for{' '}
                    <span className="font-mono font-semibold">{data.probation_days} days</span>{' '}
                    from your joining date, following which confirmation will be subject to
                    satisfactory performance review.
                  </li>
                  <li>
                    <strong>Working Hours &amp; Attendance:</strong> {data.working_hours}. Daily
                    attendance must be logged via the official company attendance platform.
                  </li>
                  <li>
                    <strong>Reporting Authority:</strong> You will report to{' '}
                    <strong>{data.reporting_manager}</strong> and comply with operational roster
                    assignments.
                  </li>
                  <li>
                    <strong>Confidentiality &amp; Code of Conduct:</strong> You shall maintain
                    strict confidentiality of company records, customer data, and operational
                    procedures during and after employment.
                  </li>
                </ul>
              </div>

              {/* Structured Compensation Breakup */}
              <div className="space-y-2 print-avoid-break">
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-900">
                  2. Compensation &amp; Salary Breakup ({data.salary_type === 'hourly' ? 'Estimated Monthly Equivalent' : 'Monthly Structure'})
                </h3>
                <div className="border border-slate-200 rounded-lg overflow-hidden">
                  <table className="w-full text-xs sm:text-sm">
                    <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                      <tr>
                        <th className="text-left font-semibold px-4 py-2">Salary Component</th>
                        <th className="text-right font-semibold px-4 py-2">Monthly (INR)</th>
                        <th className="text-right font-semibold px-4 py-2">Annual (INR)</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200">
                      <tr>
                        <td className="px-4 py-2 text-slate-700">Basic Salary (50%)</td>
                        <td className="px-4 py-2 text-right font-mono tabular-nums">
                          {formatCurrency(data.basic_salary)}
                        </td>
                        <td className="px-4 py-2 text-right font-mono tabular-nums">
                          {formatCurrency(data.basic_salary * 12)}
                        </td>
                      </tr>
                      <tr>
                        <td className="px-4 py-2 text-slate-700">House Rent Allowance — HRA (25%)</td>
                        <td className="px-4 py-2 text-right font-mono tabular-nums">
                          {formatCurrency(data.hra)}
                        </td>
                        <td className="px-4 py-2 text-right font-mono tabular-nums">
                          {formatCurrency(data.hra * 12)}
                        </td>
                      </tr>
                      <tr>
                        <td className="px-4 py-2 text-slate-700">Special &amp; Conveyance Allowance (25%)</td>
                        <td className="px-4 py-2 text-right font-mono tabular-nums">
                          {formatCurrency(data.special_allowance)}
                        </td>
                        <td className="px-4 py-2 text-right font-mono tabular-nums">
                          {formatCurrency(data.special_allowance * 12)}
                        </td>
                      </tr>
                    </tbody>
                    <tfoot>
                      <tr className="bg-slate-50 border-t border-slate-200 font-bold text-slate-900">
                        <td className="px-4 py-2.5">Total Gross Compensation (CTC)</td>
                        <td className="px-4 py-2.5 text-right font-mono tabular-nums text-[#0F5132]">
                          {formatCurrency(data.monthly_gross)}
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono tabular-nums text-[#0F5132]">
                          {formatCurrency(data.annual_ctc)}
                        </td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
              </div>

              {data.custom_remarks && (
                <p className="text-slate-700 bg-slate-50 border border-slate-200 rounded-lg p-3 text-xs">
                  <strong className="text-slate-900">Additional Clauses:</strong>{' '}
                  {data.custom_remarks}
                </p>
              )}
            </div>
          )}

          {letter.letter_type === 'joining' && (
            <div className="space-y-4">
              <p>
                Dear <strong className="text-slate-900">{data.employee_name}</strong>,
              </p>
              <p>
                This letter formally confirms that you have successfully completed your onboarding
                and KYC verification and have joined{' '}
                <strong className="text-slate-900">{company.company_name}</strong> on{' '}
                <strong className="text-slate-900">{formatReadableDate(data.joining_date)}</strong>.
              </p>

              <div className="border border-slate-200 rounded-lg overflow-hidden print-avoid-break">
                <table className="w-full text-xs sm:text-sm">
                  <tbody className="divide-y divide-slate-200">
                    <tr>
                      <td className="px-4 py-2.5 bg-slate-50 font-medium text-slate-600 w-48">
                        Employee Code
                      </td>
                      <td className="px-4 py-2.5 font-mono font-bold text-slate-900">
                        {data.emp_code}
                      </td>
                    </tr>
                    <tr>
                      <td className="px-4 py-2.5 bg-slate-50 font-medium text-slate-600">
                        Confirmed Designation
                      </td>
                      <td className="px-4 py-2.5 font-semibold text-slate-900">
                        {data.designation} ({data.department})
                      </td>
                    </tr>
                    <tr>
                      <td className="px-4 py-2.5 bg-slate-50 font-medium text-slate-600">
                        Assigned Branch
                      </td>
                      <td className="px-4 py-2.5 font-semibold text-slate-900">
                        {data.branch_name}
                      </td>
                    </tr>
                    <tr>
                      <td className="px-4 py-2.5 bg-slate-50 font-medium text-slate-600">
                        Reporting Manager
                      </td>
                      <td className="px-4 py-2.5 font-semibold text-slate-900">
                        {data.reporting_manager}
                      </td>
                    </tr>
                    <tr>
                      <td className="px-4 py-2.5 bg-slate-50 font-medium text-slate-600">
                        Working Schedule
                      </td>
                      <td className="px-4 py-2.5 font-semibold text-slate-900">
                        {data.working_hours}
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>

              <p>
                Your official Digital Employee ID Card and attendance access are now active. Please
                use your registered credentials to log daily check-ins, track shift schedules, and
                download monthly payslips.
              </p>

              {data.custom_remarks && (
                <p className="text-slate-700 bg-slate-50 border border-slate-200 rounded-lg p-3 text-xs">
                  <strong className="text-slate-900">Onboarding Note:</strong> {data.custom_remarks}
                </p>
              )}

              <p>Welcome to the team! We wish you great success in your role.</p>
            </div>
          )}

          {letter.letter_type === 'experience' && (
            <div className="space-y-4">
              <p className="font-semibold text-slate-900">To Whomsoever It May Concern,</p>
              <p>
                This is to certify that{' '}
                <strong className="text-slate-900">{data.employee_name}</strong> (Employee Code:{' '}
                <strong className="font-mono text-slate-900">{data.emp_code}</strong>) was
                employed with <strong className="text-slate-900">{company.company_name}</strong>{' '}
                from{' '}
                <strong className="text-slate-900">{formatReadableDate(data.joining_date)}</strong>{' '}
                to{' '}
                <strong className="text-slate-900">
                  {formatReadableDate(data.relieving_date || letter.issue_date)}
                </strong>
                .
              </p>
              <p>
                At the time of relieving, {data.employee_name} held the position of{' '}
                <strong className="text-slate-900">{data.designation}</strong> in the{' '}
                <strong className="text-slate-900">{data.department}</strong> department at our{' '}
                <strong className="text-slate-900">{data.branch_name}</strong> branch.
              </p>
              <p>
                During their tenure with us, {data.employee_name} demonstrated professionalism,
                dedication, and strong teamwork. All company assets and handover responsibilities
                have been duly cleared, and they stand relieved from their duties effective{' '}
                <strong className="text-slate-900">
                  {formatReadableDate(data.relieving_date || letter.issue_date)}
                </strong>
                .
              </p>
              {data.custom_remarks && (
                <p className="text-slate-700 bg-slate-50 border border-slate-200 rounded-lg p-3 text-xs">
                  <strong className="text-slate-900">HR Remarks:</strong> {data.custom_remarks}
                </p>
              )}
              <p>We thank them for their contributions and wish them every success in future endeavors.</p>
            </div>
          )}

          {/* Signatory & Acceptance Footer (kept together across page breaks) */}
          <div className="print-avoid-break pt-6 mt-6 border-t border-slate-200 space-y-5">
            <footer className="grid grid-cols-1 sm:grid-cols-2 print:grid-cols-2 gap-8 items-end">
              <div className="space-y-2">
                <p className="text-xs font-semibold text-slate-600">
                  For {company.company_name}
                </p>
                {hasSignature && company.signature_url ? (
                  <div className="h-16 flex items-end">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={company.signature_url}
                      alt="Authorized Signature"
                      loading="eager"
                      decoding="sync"
                      className="max-h-16 max-w-[190px] w-auto object-contain object-left block"
                    />
                  </div>
                ) : (
                  <div className="h-14 border-b border-dashed border-slate-300 w-48" />
                )}
                <div>
                  <p className="text-sm font-bold text-slate-900">{company.hr_name}</p>
                  <p className="text-xs text-slate-500">{company.hr_designation}</p>
                </div>
              </div>

              {letter.letter_type !== 'experience' && (
                <div className="space-y-2 sm:text-right print:text-right">
                  <p className="text-xs font-semibold text-slate-600">
                    Employee Acknowledgement
                  </p>
                  <div className="h-14 border-b border-dashed border-slate-300 w-48 sm:ml-auto print:ml-auto" />
                  <div>
                    <p className="text-sm font-bold text-slate-900">{data.employee_name}</p>
                    <p className="text-xs text-slate-500 font-mono">{data.emp_code}</p>
                  </div>
                </div>
              )}
            </footer>

            <p className="text-[11px] text-slate-400 text-center pt-4 border-t border-slate-100">
              This is an official digitally generated HR document from {company.company_name}.
            </p>
          </div>
        </article>
      </div>
    </div>,
    document.body
  );
}
