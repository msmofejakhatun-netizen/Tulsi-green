'use client';

import React, { useEffect, useState } from 'react';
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
import {
  DOC_TYPE_LABELS,
  resolveEmployeeDocSignedUrls,
  uploadEmployeeDocumentToVault,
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
  const [signedUrls, setSignedUrls] = useState<Record<string, string>>({});

  useEffect(() => {
    if (!open) return;
    let active = true;
    void resolveEmployeeDocSignedUrls(documents, 3600).then((map) => {
      if (active) setSignedUrls(map);
    });
    return () => {
      active = false;
    };
  }, [open, documents]);

  if (!open) return null;

  const handleFileUpload = async (file: File | null) => {
    if (!file) return;
    setError(null);
    setSuccess(null);
    setUploading(true);

    try {
      await uploadEmployeeDocumentToVault({
        file,
        employeeId: profile.id,
        preferredOrgId: profile.organization_id,
        docType,
        docNumber,
        verifiedByAdmin: false,
        allowedMimeTypes: KYC_MIME_TYPES,
        maxMb: 5,
      });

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
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-[#06110C]/80 backdrop-blur-sm sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="doc-vault-title"
    >
      <div className="bg-[#171717] w-full max-w-md rounded-t-3xl sm:rounded-2xl border border-white/[0.08] shadow-[0_12px_36px_rgba(0,0,0,0.6)] overflow-hidden max-h-[88vh] flex flex-col">
        {/* Header */}
        <div className="px-5 py-4 border-b border-white/[0.08] flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-[#0F3322] border border-[#4D7C3E]/35 text-[#86EFAC] flex items-center justify-center">
              <FolderOpen className="w-4 h-4" />
            </div>
            <div>
              <h2 id="doc-vault-title" className="font-serif text-sm font-bold text-[#F5F5F0]">
                My Document Vault
              </h2>
              <p className="text-[11px] text-[#9CA3AF]">
                KYC proofs, ID photo &amp; HR uploaded records
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close document vault"
            className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl text-[#9CA3AF] hover:bg-white/[0.06] hover:text-[#F5F5F0]"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="p-4 space-y-4 overflow-y-auto">
          {error && (
            <div className="flex items-start gap-2 p-3 rounded-xl bg-[#A31C1B]/15 border border-[#A31C1B]/45 text-xs text-[#FCA5A5]">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {success && (
            <div className="flex items-start gap-2 p-3 rounded-xl bg-[#0F3322] border border-[#4D7C3E]/40 text-xs text-[#6EE7B7]">
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-[#86EFAC]" />
              <span>{success}</span>
            </div>
          )}

          {/* Upload New Document Box */}
          <div className="p-3.5 rounded-2xl bg-[#0D1410] border border-white/[0.08] space-y-2.5">
            <p className="text-xs font-bold text-[#F5F5F0]">Upload Missing KYC Document</p>
            <div className="grid grid-cols-2 gap-2">
              <select
                value={docType}
                onChange={(e) => setDocType(e.target.value as EmployeeDocType)}
                className="px-2.5 py-2 text-xs border border-[#F5F5F0]/14 rounded-xl bg-[#171717] text-[#F5F5F0] focus:outline-none focus:border-[#4D7C3E]"
              >
                <option value="aadhaar" className="bg-[#171717] text-[#F5F5F0]">Aadhaar / ID</option>
                <option value="pan" className="bg-[#171717] text-[#F5F5F0]">PAN Card</option>
                <option value="resume" className="bg-[#171717] text-[#F5F5F0]">Resume / Cert.</option>
                <option value="photo" className="bg-[#171717] text-[#F5F5F0]">Profile Photo</option>
                <option value="other" className="bg-[#171717] text-[#F5F5F0]">Other Document</option>
              </select>
              <input
                type="text"
                value={docNumber}
                onChange={(e) => setDocNumber(e.target.value)}
                placeholder="ID / Ref No."
                className="px-2.5 py-2 text-xs font-mono border border-[#F5F5F0]/14 rounded-xl bg-[#171717] text-[#F5F5F0] placeholder:text-[#6B7280] focus:outline-none focus:border-[#4D7C3E]"
              />
            </div>
            <label className="w-full min-h-[42px] px-3.5 py-2 rounded-xl bg-[#A31C1B] hover:bg-[#B92423] text-[#F5F5F0] text-xs font-semibold inline-flex items-center justify-center gap-2 cursor-pointer transition-colors">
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
                onChange={(e) => {
                  const selected = e.target.files?.[0] || null;
                  e.target.value = '';
                  void handleFileUpload(selected);
                }}
                className="hidden"
              />
            </label>
          </div>

          {/* Documents List */}
          {documents.length === 0 ? (
            <div className="p-8 text-center space-y-2 border border-dashed border-white/[0.12] rounded-2xl bg-[#0D1410]/60">
              <FileText className="w-8 h-8 text-[#6B7280] mx-auto" />
              <p className="text-sm font-semibold text-[#F5F5F0]">No documents in your vault yet</p>
              <p className="text-xs text-[#9CA3AF]">
                Upload your Aadhaar, PAN, or Resume above for HR verification.
              </p>
            </div>
          ) : (
            <div className="space-y-2.5">
              {documents.map((doc) => {
                const signedUrl = signedUrls[doc.id];
                return (
                  <div
                    key={doc.id}
                    className="p-3.5 rounded-2xl border border-white/[0.08] bg-[#0D1410] flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0 space-y-0.5">
                      <p className="text-xs font-bold text-[#F5F5F0] truncate">
                        {DOC_TYPE_LABELS[doc.doc_type] || doc.doc_type}
                      </p>
                      <p className="text-[11px] text-[#9CA3AF] truncate">
                        {doc.doc_number ? `${doc.doc_number} · ` : ''}
                        {doc.file_name || 'Uploaded File'}
                      </p>
                      <p
                        className={`inline-flex items-center gap-1 text-[11px] font-semibold ${
                          doc.verified_by_admin ? 'text-[#6EE7B7]' : 'text-amber-300'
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

                    {signedUrl && (
                      <a
                        href={signedUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="min-h-[38px] px-3 py-1.5 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.08] text-[#F5F5F0] text-xs font-semibold inline-flex items-center gap-1.5 shrink-0"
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
