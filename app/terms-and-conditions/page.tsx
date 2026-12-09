'use client';

import React from 'react';
import Link from 'next/link';
import { ArrowLeft, Scale, ShieldCheck, FileText, AlertCircle } from 'lucide-react';

export default function TermsAndConditionsPage() {
  return (
    <div className="min-h-screen bg-[#06110C] text-[#F5F5F0] py-10 px-4 sm:px-6 lg:px-8">
      <div className="max-w-4xl mx-auto space-y-8">
        {/* Header Navigation */}
        <div className="flex items-center justify-between border-b border-white/[0.08] pb-5">
          <div className="flex items-center gap-3">
            <div className="inline-flex items-center justify-center rounded-xl bg-[#F5F5F0] px-3 py-1.5 shadow-sm ring-1 ring-white/15">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src="/assets/aistudio/1000392896-removebg-preview_e41dcb37.png"
                alt="Tulsi Greens"
                className="h-8 w-auto object-contain"
              />
            </div>
            <h1 className="sr-only">Tulsi Greens</h1>
            <p className="text-xs text-[#9CA3AF] hidden sm:block">
              Workforce Attendance &amp; Payroll Suite
            </p>
          </div>
          <Link
            href="/login"
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-white/[0.08] bg-[#171717] hover:bg-white/[0.06] text-xs font-semibold text-[#F5F5F0] transition-colors"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Back to Sign In</span>
          </Link>
        </div>

        {/* Content Card */}
        <div className="bg-[#171717] border border-white/[0.08] rounded-2xl shadow-[0_16px_40px_rgba(0,0,0,0.45)] p-6 sm:p-10 space-y-8">
          <div className="space-y-2 border-b border-white/[0.08] pb-6">
            <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#0D261B] border border-[#4D7C3E]/40 text-[11px] font-semibold text-[#86EFAC]">
              <Scale className="w-3.5 h-3.5" />
              <span>Terms of Service</span>
            </div>
            <h2 className="font-serif text-2xl sm:text-3xl font-bold text-[#F5F5F0] tracking-tight">
              Terms &amp; Conditions
            </h2>
            <p className="text-xs text-[#9CA3AF] font-mono">
              Last updated: December 3, 2026 · Tulsi Greens / YADDE TECHNOLOGIES
            </p>
          </div>

          <div className="space-y-6 text-sm text-[#9CA3AF] leading-relaxed">
            <section className="space-y-3">
              <h3 className="text-base font-bold text-[#F5F5F0] flex items-center gap-2">
                <FileText className="w-4 h-4 text-[#86EFAC]" />
                1. Acceptance of Terms
              </h3>
              <p>
                Welcome to Tulsi Greens, operated by YADDE TECHNOLOGIES (<code className="font-mono text-[#F5F5F0]">yaddetechnologies.in</code> / <code className="font-mono text-[#F5F5F0]">tulsi.qjass.in</code>). By accessing or using our workforce attendance, geofencing, advance payment, and payroll platform, you agree to be bound by these Terms &amp; Conditions and our Privacy Policy. If you are using the platform on behalf of an organization, you represent that you have the authority to bind that entity.
              </p>
            </section>

            <section className="space-y-3">
              <h3 className="text-base font-bold text-[#F5F5F0] flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-[#86EFAC]" />
                2. Acceptable Use &amp; Authorized Accounts
              </h3>
              <p>
                Users must provide accurate, verifiable registration information and maintain the confidentiality of their account credentials. You agree that:
              </p>
              <ul className="list-disc pl-5 space-y-2">
                <li>Accounts are personal and bound to your authorized mobile number and registered device.</li>
                <li>Falsifying GPS coordinates, bypassing geofencing boundaries, or submitting fraudulent selfie verification images is strictly prohibited.</li>
                <li>Administrative and manager privileges must be exercised in strict compliance with corporate HR policies and employment guidelines.</li>
                <li>Self-registered accounts remain pending until approved by an authorized administrator.</li>
              </ul>
            </section>

            <section className="space-y-3">
              <h3 className="text-base font-bold text-[#F5F5F0] flex items-center gap-2">
                <AlertCircle className="w-4 h-4 text-[#86EFAC]" />
                3. WhatsApp OTP &amp; Device Lock Policy
              </h3>
              <p>
                Authentication relies on secure WhatsApp OTP verification and single-device binding. If you attempt to log in from a new device, your account will trigger a device mismatch security lock and require administrative approval via a device change request. You agree not to attempt to circumvent device security locks or share OTP verification codes.
              </p>
            </section>

            <section className="space-y-3">
              <h3 className="text-base font-bold text-[#F5F5F0]">4. Attendance, Advances &amp; Payroll Accuracy</h3>
              <p>
                Attendance logs, shift timings, staff advance payments, and salary calculations are generated based on system entries and managerial approvals. Employers and staff are responsible for reviewing payroll summaries and reporting discrepancies to HR prior to salary disbursement.
              </p>
            </section>

            <section className="space-y-3">
              <h3 className="text-base font-bold text-[#F5F5F0]">5. Intellectual Property</h3>
              <p>
                All software code, UI design systems, trademarks, logos, and documentation associated with Tulsi Greens and YADDE TECHNOLOGIES are proprietary intellectual property. Unauthorized copying, modification, reverse engineering, or redistribution is strictly prohibited.
              </p>
            </section>

            <section className="space-y-3">
              <h3 className="text-base font-bold text-[#F5F5F0]">6. Limitation of Liability</h3>
              <p>
                Tulsi Greens and YADDE TECHNOLOGIES provide the platform on an &ldquo;as is&rdquo; and &ldquo;as available&rdquo; basis. We do not guarantee uninterrupted, error-free service during network outages, telecommunication carrier failures, or third-party API downtime (such as WhatsApp gateway or Supabase cloud infrastructure). In no event shall our liability exceed the subscription fees paid for the service.
              </p>
            </section>

            <section className="space-y-3">
              <h3 className="text-base font-bold text-[#F5F5F0]">7. Governing Law &amp; Jurisdiction</h3>
              <p>
                These Terms &amp; Conditions shall be governed by and construed in accordance with the laws of India. Any disputes arising out of or in connection with these terms shall be subject to the exclusive jurisdiction of the courts in Maharashtra, India.
              </p>
            </section>

            <section className="space-y-3">
              <h3 className="text-base font-bold text-[#F5F5F0]">8. Contact Information</h3>
              <p>
                For questions regarding these Terms &amp; Conditions, please contact us at{' '}
                <a href="mailto:support@yaddetechnologies.in" className="text-[#86EFAC] font-semibold hover:underline">
                  support@yaddetechnologies.in
                </a>{' '}
                or visit{' '}
                <a href="https://tulsi.qjass.in" target="_blank" rel="noreferrer" className="text-[#86EFAC] font-semibold hover:underline">
                  tulsi.qjass.in
                </a>.
              </p>
            </section>
          </div>
        </div>
      </div>
    </div>
  );
}
