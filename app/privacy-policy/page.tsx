'use client';

import React from 'react';
import Link from 'next/link';
import { ArrowLeft, Shield, Lock, Database, Eye, FileText } from 'lucide-react';

export default function PrivacyPolicyPage() {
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
              <Shield className="w-3.5 h-3.5" />
              <span>Legal &amp; Privacy Compliance</span>
            </div>
            <h2 className="font-serif text-2xl sm:text-3xl font-bold text-[#F5F5F0] tracking-tight">
              Privacy Policy
            </h2>
            <p className="text-xs text-[#9CA3AF] font-mono">
              Last updated: December 3, 2026 · Tulsi Greens / YADDE TECHNOLOGIES
            </p>
          </div>

          <div className="space-y-6 text-sm text-[#9CA3AF] leading-relaxed">
            <section className="space-y-3">
              <h3 className="text-base font-bold text-[#F5F5F0] flex items-center gap-2">
                <FileText className="w-4 h-4 text-[#86EFAC]" />
                1. Introduction &amp; Overview
              </h3>
              <p>
                Tulsi Greens (&ldquo;we,&rdquo; &ldquo;our,&rdquo; or &ldquo;us&rdquo;), operated in
                partnership with YADDE TECHNOLOGIES (<code className="font-mono text-[#F5F5F0]">yaddetechnologies.in</code> /{' '}
                <code className="font-mono text-[#F5F5F0]">tulsi.qjass.in</code>), provides a comprehensive workforce
                attendance, geofenced punch-in, advance payments, and automated payroll management
                platform. We respect your privacy and are committed to protecting the personal and
                operational data entrusted to us by employers, managers, and staff members.
              </p>
            </section>

            <section className="space-y-3">
              <h3 className="text-base font-bold text-[#F5F5F0] flex items-center gap-2">
                <Database className="w-4 h-4 text-[#86EFAC]" />
                2. Information We Collect
              </h3>
              <p>To provide secure workforce operations, we collect and process the following categories of data:</p>
              <ul className="list-disc pl-5 space-y-2">
                <li>
                  <strong className="text-[#F5F5F0]">Contact &amp; Identity Information:</strong> Full name, mobile phone number (used
                  for WhatsApp OTP authentication), work email address, designation, department, branch
                  assignment, and emergency contact details.
                </li>
                <li>
                  <strong className="text-[#F5F5F0]">Authentication &amp; Device Information:</strong> Browser/PWA device identifier
                  (<code className="font-mono text-[#F5F5F0]">device_id</code>), device label/platform info, and encrypted
                  session tokens to enforce single-device security and prevent unauthorized account access.
                </li>
                <li>
                  <strong className="text-[#F5F5F0]">Operational &amp; Attendance Data:</strong> Geolocation coordinates (latitude &amp;
                  longitude) during punch-in/out to verify branch proximity, WebRTC selfie verification
                  images captured during attendance marking, shift schedules, and leave requests.
                </li>
                <li>
                  <strong className="text-[#F5F5F0]">Payroll &amp; Financial Records:</strong> Bank account numbers, IFSC codes, staff
                  advance payment ledgers, handover/UPI proof photos, and generated salary slips.
                </li>
                <li>
                  <strong className="text-[#F5F5F0]">KYC Verification Documents:</strong> Government ID numbers and uploaded documents
                  (such as Aadhaar, PAN card, or resumes) submitted during staff onboarding and verified by
                  authorized administrators.
                </li>
              </ul>
            </section>

            <section className="space-y-3">
              <h3 className="text-base font-bold text-[#F5F5F0] flex items-center gap-2">
                <Eye className="w-4 h-4 text-[#86EFAC]" />
                3. How We Use Your Information
              </h3>
              <p>Collected data is used strictly for legitimate business and operational purposes, including:</p>
              <ul className="list-disc pl-5 space-y-2">
                <li>Authenticating users securely via WhatsApp OTP or Administrator credentials.</li>
                <li>Verifying physical workplace attendance via GPS geofencing and selfie confirmation.</li>
                <li>Managing shift scheduling, leave approvals, staff advances, and monthly payroll calculation.</li>
                <li>Enforcing device lock controls and administrative review workflows for device change requests.</li>
                <li>Complying with statutory labor record-keeping and corporate governance standards.</li>
              </ul>
            </section>

            <section className="space-y-3">
              <h3 className="text-base font-bold text-[#F5F5F0] flex items-center gap-2">
                <Lock className="w-4 h-4 text-[#86EFAC]" />
                4. Third-Party Services &amp; Infrastructure
              </h3>
              <p>
                To deliver a reliable, secure cloud experience, Tulsi Greens integrates with trusted industry-standard infrastructure providers:
              </p>
              <ul className="list-disc pl-5 space-y-2">
                <li>
                  <strong className="text-[#F5F5F0]">Supabase (PostgreSQL &amp; Storage):</strong> Secure database persistence, Row Level Security (RLS) policies, and encrypted document/image storage buckets.
                </li>
                <li>
                  <strong className="text-[#F5F5F0]">Meta WhatsApp Cloud API / Webhook Gateways:</strong> Delivering official 6-digit WhatsApp OTP verification codes to staff mobile numbers.
                </li>
                <li>
                  <strong className="text-[#F5F5F0]">Google Cloud Platform &amp; Vercel:</strong> High-availability application hosting, edge routing, and serverless compute infrastructure.
                </li>
              </ul>
            </section>

            <section className="space-y-3">
              <h3 className="text-base font-bold text-[#F5F5F0]">5. Data Retention &amp; Security</h3>
              <p>
                We implement robust encryption in transit (HTTPS/TLS) and strict access controls (RLS) to safeguard your information. Personal and operational records are retained for the duration of employment and as required by applicable Indian labor and tax legislation.
              </p>
            </section>

            <section className="space-y-3">
              <h3 className="text-base font-bold text-[#F5F5F0]">6. User Rights &amp; Deletion Requests</h3>
              <p>
                Staff members and administrators have the right to access, correct, or request deletion of their personal information. Because attendance and payroll records are tied to corporate employment obligations, certain historical payroll records must be retained in accordance with company policy and legal requirements.
              </p>
            </section>

            <section className="space-y-3">
              <h3 className="text-base font-bold text-[#F5F5F0]">7. Contact Information</h3>
              <p>
                For any privacy inquiries, data correction requests, or support concerns, please contact Tulsi Greens / YADDE TECHNOLOGIES management at{' '}
                <a href="mailto:support@yaddetechnologies.in" className="text-[#86EFAC] font-semibold hover:underline">
                  support@yaddetechnologies.in
                </a>{' '}
                or visit our portal at{' '}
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
