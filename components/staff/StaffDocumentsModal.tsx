'use client';

import React, { useState } from 'react';
import {
  X,
  FolderOpen,
  FileText,
  ExternalLink,
  Upload,
  CheckCircle2,
  Clock,
  Loader2,
  AlertCircle,
} from 'lucide-react';
import { supabase } from '@/lib/supabase';
import {
  DOC_TYPE_LABELS,
  isSafeHttpUrl,
  validateUploadFile,
} from '@/lib/hr-letters';
import type { EmployeeDocType, EmployeeDocument, UserProfile } from '@/types/database';

interface StaffDocumentsModalProps {
  open: boolean;
  profile: UserProfile;
  documents: EmployeeDocument[];
  onClose: () => void;
  onUploaded: () => Promise<void>;
}

const KYC_MIME_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'];

export default function StaffDocumentsModal({
  open,
  profile,
  documents,
  onClose,
  onUploaded,
}: StaffDocumentsModalProps) {
  const [docType, setDocType] = useState<EmployeeDocType>('aadhaar');
  const [docNumber, setDocNumber] = useState('');
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  if (!open) return null;

  const handleFileUpload = async (file: File | null) => {
    if (!file) return;
    setError(null);
    setSuccess(null);

    const check = validateUploadFile(file, KYC_MIME_TYPES, 5);
    if (!check.valid || !check.safeExt) {
      setError(check.error || 'Unsupported file type or size > 5 MB.');
      return;
    }

    setUploading(true);
    try {
      const path = `${profile.id}/${docType}-${Date.now()}.${check.safeExt}`;
      const { error: uploadErr } = await supabase.storage
        .from('employee-documents')
        .upload(path, file, {
          contentType: file.type,
          upsert: true,
        });

      if (uploadErr) {
        throw new Error(
          `Upload failed (${uploadErr.message}). Ensure the "employee-documents" storage bucket is configured.`
        );
      }

      const { data: pub } = supabase.storage.from('employee-documents').getPublicUrl(path);

      const { error: insertErr } = await supabase.from('employee_documents').insert({
        organization_id: profile.organization_id || null,
        user_id: profile.id,
        doc_type: docType,
        doc_number: docNumber.trim(),
        file_name: file.name,
        file_url: pub.publicUrl,
        verified_by_admin: false,
      });

      if (insertErr) throw insertErr;

      setDocNumber('');
      setSuccess(`${DOC_TYPE_LABELS[docType]} uploaded to your vault.`);
      await onUploaded();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to upload document.');
    } finally {
      setUploading(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-900/55 backdrop-blur-sm sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="doc-vault-title"
    >
      <div className="bg-white w-full max-w-md rounded-t-3xl sm:rounded-2xl border border-slate-200 shadow-xl overflow-hidden max-h-[88vh] flex flex-col">
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-emerald-50 text-[#0F5132] flex items-center justify-center">
              <FolderOpen className="w-4 h-4" />
            </div>
            <div>
              <h2 id="doc-vault-title" className="text-sm font-bold text-slate-900">
                My Document Vault
              </h2>
              <p className="text-[11px] text-slate-500">
                KYC proofs, ID photo &amp; HR uploaded records
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close document vault"
            className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="p-4 space-y-4 overflow-y-auto">
          {error && (
            <div className="flex items-start gap-2 p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {success && (
            <div className="flex items-start gap-2 p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-800">
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-600" />
              <span>{success}</span>
            </div>
          )}

          {/* Upload New Document Box */}
          <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200 space-y-2.5">
            <p className="text-xs font-bold text-slate-800">Upload Missing KYC Document</p>
            <div className="grid grid-cols-2 gap-2">
              <select
                value={docType}
                onChange={(e) => setDocType(e.target.value as EmployeeDocType)}
                className="px-2.5 py-2 text-xs border border-slate-200 rounded-xl bg-white"
              >
                <option value="aadhaar">Aadhaar / ID</option>
                <option value="pan">PAN Card</option>
                <option value="resume">Resume / Cert.</option>
                <option value="photo">Profile Photo</option>
                <option value="other">Other Document</option>
              </select>
              <input
                type="text"
                value={docNumber}
                onChange={(e) => setDocNumber(e.target.value)}
                placeholder="ID / Ref No."
                className="px-2.5 py-2 text-xs font-mono border border-slate-200 rounded-xl bg-white"
              />
            </div>
            <label className="w-full min-h-[42px] px-3.5 py-2 rounded-xl bg-[#0F5132] hover:bg-[#15803D] text-white text-xs font-semibold inline-flex items-center justify-center gap-2 cursor-pointer transition-colors">
              {uploading ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Uploading...</span>
                </>
              ) : (
                <>
                  <Upload className="w-4 h-4" />
                  <span>Choose PDF / Image (Max 5 MB)</span>
                </>
              )}
              <input
                type="file"
                accept=".pdf,image/jpeg,image/png,image/webp"
                disabled={uploading}
                onChange={(e) => handleFileUpload(e.target.files?.[0] || null)}
                className="hidden"
              />
            </label>
          </div>

          {/* Documents List */}
          {documents.length === 0 ? (
            <div className="p-8 text-center space-y-2 border border-dashed border-slate-200 rounded-2xl">
              <FileText className="w-8 h-8 text-slate-300 mx-auto" />
              <p className="text-sm font-semibold text-slate-700">No documents in your vault yet</p>
              <p className="text-xs text-slate-500">
                Upload your Aadhaar, PAN, or Resume above for HR verification.
              </p>
            </div>
          ) : (
            <div className="space-y-2.5">
              {documents.map((doc) => {
                const safeUrl = isSafeHttpUrl(doc.file_url);
                return (
                  <div
                    key={doc.id}
                    className="p-3.5 rounded-2xl border border-slate-200 bg-white flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0 space-y-0.5">
                      <p className="text-xs font-bold text-slate-900 truncate">
                        {DOC_TYPE_LABELS[doc.doc_type] || doc.doc_type}
                      </p>
                      <p className="text-[11px] text-slate-500 truncate">
                        {doc.doc_number ? `${doc.doc_number} · ` : ''}
                        {doc.file_name || 'Uploaded File'}
                      </p>
                      <p
                        className={`inline-flex items-center gap-1 text-[11px] font-semibold ${
                          doc.verified_by_admin ? 'text-emerald-700' : 'text-amber-700'
                        }`}
                      >
                        {doc.verified_by_admin ? (
                          <>
                            <CheckCircle2 className="w-3 h-3" />
                            <span>Verified by HR</span>
                          </>
                        ) : (
                          <>
                            <Clock className="w-3 h-3" />
                            <span>Pending Verification</span>
                          </>
                        )}
                      </p>
                    </div>

                    {safeUrl && (
                      <a
                        href={doc.file_url}
                        target="_blank"
                        rel="noreferrer"
                        className="min-h-[38px] px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-semibold inline-flex items-center gap-1.5 shrink-0"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                        <span>View</span>
                      </a>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
