'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Camera,
  Upload,
  X,
  Check,
  RotateCcw,
  ExternalLink,
  AlertCircle,
  Image as ImageIcon,
} from 'lucide-react';
import { formatCurrency, formatMonthLabel } from '@/lib/payroll';
import { isSafeHttpUrl } from '@/lib/hr-letters';
import {
  formatAdvanceDate,
  getAdvanceStatusStyle,
  getPaymentModeStyle,
  validateAdvanceImage,
} from '@/lib/advances';
import type { StaffAdvance } from '@/types/database';

interface AdvanceProofCaptureFieldProps {
  file: File | Blob | null;
  previewUrl: string | null;
  onChange: (file: File | Blob | null, previewUrl: string | null) => void;
  label?: string;
  requiredHint?: string;
  theme?: 'dark' | 'light';
}

export function AdvanceProofCaptureField({
  file,
  previewUrl,
  onChange,
  label = 'Photo Proof (Cash Handover / Voucher / UPI Screenshot)',
  requiredHint = 'Optional — JPEG, PNG or WebP up to 5 MB',
  theme = 'dark',
}: AdvanceProofCaptureFieldProps) {
  const isLight = theme === 'light';
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const mobileCamInputRef = useRef<HTMLInputElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const [cameraOpen, setCameraOpen] = useState(false);
  const [cameraReady, setCameraReady] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const stopCamera = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setCameraReady(false);
  }, []);

  useEffect(() => {
    return () => {
      stopCamera();
    };
  }, [stopCamera]);

  const handleSelectedFile = (selected: File | null) => {
    setError(null);
    if (!selected) return;
    const validation = validateAdvanceImage(selected);
    if (!validation.valid) {
      setError(validation.error || 'Invalid image selected.');
      return;
    }
    if (previewUrl && previewUrl.startsWith('blob:')) {
      URL.revokeObjectURL(previewUrl);
    }
    const nextUrl = URL.createObjectURL(selected);
    onChange(selected, nextUrl);
  };

  const handleOpenLiveCamera = async () => {
    setError(null);
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      setError('Live camera is unavailable in this browser. Use Upload Photo instead.');
      return;
    }
    setCameraOpen(true);
    try {
      let stream: MediaStream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 960 } },
          audio: false,
        });
      } catch {
        stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
      }
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
        setCameraReady(true);
      }
    } catch (err) {
      setCameraOpen(false);
      setError(
        err instanceof Error
          ? err.message
          : 'Camera permission was denied. Upload an image file instead.'
      );
    }
  };

  const handleSnapLivePhoto = () => {
    const video = videoRef.current;
    const canvas = canvasRef.current;
    if (!video || !canvas) return;

    const width = video.videoWidth || 960;
    const height = video.videoHeight || 720;
    canvas.width = width;
    canvas.height = height;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.drawImage(video, 0, 0, width, height);

    // Timestamp watermark on proof capture
    const barH = Math.max(40, Math.round(height * 0.08));
    ctx.fillStyle = 'rgba(15, 23, 42, 0.78)';
    ctx.fillRect(0, height - barH, width, barH);
    ctx.fillStyle = '#FFFFFF';
    ctx.font = `600 ${Math.max(13, Math.round(width * 0.022))}px monospace`;
    ctx.fillText(
      `Tulsi Greens Advance Proof · ${new Date().toLocaleString('en-IN', {
        dateStyle: 'medium',
        timeStyle: 'short',
      })}`,
      14,
      height - Math.round(barH / 2) + 5
    );

    canvas.toBlob(
      (blob) => {
        if (!blob) return;
        const validation = validateAdvanceImage(blob);
        if (!validation.valid) {
          setError(validation.error || 'Captured image exceeded 5 MB.');
          return;
        }
        if (previewUrl && previewUrl.startsWith('blob:')) {
          URL.revokeObjectURL(previewUrl);
        }
        const objUrl = URL.createObjectURL(blob);
        onChange(blob, objUrl);
        stopCamera();
        setCameraOpen(false);
      },
      'image/jpeg',
      0.86
    );
  };

  const handleClear = () => {
    setError(null);
    if (previewUrl && previewUrl.startsWith('blob:')) {
      URL.revokeObjectURL(previewUrl);
    }
    onChange(null, null);
  };

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <label className={`block text-xs font-medium ${isLight ? 'text-slate-700' : 'text-[#D1D5DB]'}`}>
          {label}
        </label>
        <span className={`text-[11px] ${isLight ? 'text-slate-500' : 'text-[#9CA3AF]'}`}>
          {requiredHint}
        </span>
      </div>

      {/* Hidden inputs: one with capture="environment" for mobile camera, one standard file picker */}
      <input
        ref={mobileCamInputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        capture="environment"
        className="hidden"
        onChange={(e) => {
          handleSelectedFile(e.target.files?.[0] || null);
          e.target.value = '';
        }}
      />
      <input
        ref={fileInputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        className="hidden"
        onChange={(e) => {
          handleSelectedFile(e.target.files?.[0] || null);
          e.target.value = '';
        }}
      />

      {error && (
        <div
          className={`flex items-center gap-2 px-3 py-2 rounded-lg text-xs border ${
            isLight
              ? 'bg-red-50 border-red-200 text-[#A31C1B]'
              : 'bg-[#A31C1B]/15 border-[#A31C1B]/45 text-[#FCA5A5]'
          }`}
        >
          <AlertCircle className="w-3.5 h-3.5 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {cameraOpen ? (
        <div
          className={`rounded-xl border overflow-hidden space-y-2 p-2 ${
            isLight ? 'border-slate-200 bg-slate-50' : 'border-white/[0.12] bg-[#06110C]'
          }`}
        >
          <div className="relative aspect-[4/3] w-full rounded-lg overflow-hidden bg-black">
            <video
              ref={videoRef}
              playsInline
              muted
              autoPlay
              className="w-full h-full object-cover"
            />
            {!cameraReady && (
              <div className="absolute inset-0 flex items-center justify-center text-xs text-[#9CA3AF]">
                Starting camera...
              </div>
            )}
          </div>
          <canvas ref={canvasRef} className="hidden" />
          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => {
                stopCamera();
                setCameraOpen(false);
              }}
              className={`px-3 py-1.5 rounded-lg border text-xs font-medium ${
                isLight
                  ? 'border-slate-200 bg-white text-slate-700 hover:bg-slate-100'
                  : 'border-white/[0.12] text-[#D1D5DB] hover:bg-white/[0.08]'
              }`}
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={!cameraReady}
              onClick={handleSnapLivePhoto}
              className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold ${
                isLight
                  ? 'bg-[#15803D] hover:bg-[#166534] disabled:bg-slate-200 disabled:text-slate-400 text-white'
                  : 'bg-[#1F5E3B] hover:bg-[#277349] border border-[#4D7C3E]/40 disabled:bg-white/10 disabled:border-transparent text-[#F5F5F0]'
              }`}
            >
              <Check className="w-3.5 h-3.5" />
              <span>Capture Photo</span>
            </button>
          </div>
        </div>
      ) : previewUrl ? (
        <div
          className={`rounded-xl border p-2.5 flex items-center gap-3 ${
            isLight
              ? 'border-emerald-200 bg-emerald-50/60'
              : 'border-[#4D7C3E]/40 bg-[#0F3322]/45'
          }`}
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={previewUrl}
            alt="Advance proof preview"
            className={`w-16 h-16 rounded-lg object-cover border shrink-0 ${
              isLight ? 'border-slate-200 bg-white' : 'border-white/[0.12] bg-[#06110C]'
            }`}
          />
          <div className="min-w-0 flex-1">
            <p className={`text-xs font-semibold truncate ${isLight ? 'text-slate-900' : 'text-[#F5F5F0]'}`}>
              {file instanceof File ? file.name : 'Captured Camera Proof'}
            </p>
            <p className={`text-[11px] font-mono mt-0.5 ${isLight ? 'text-slate-600' : 'text-[#9CA3AF]'}`}>
              {file ? `${(file.size / 1024).toFixed(0)} KB · Ready to upload` : 'Ready'}
            </p>
            <div className="flex items-center gap-2 mt-1.5">
              <button
                type="button"
                onClick={handleOpenLiveCamera}
                className={`inline-flex items-center gap-1 text-[11px] font-semibold hover:underline ${
                  isLight ? 'text-[#15803D]' : 'text-[#86EFAC]'
                }`}
              >
                <RotateCcw className="w-3 h-3" />
                <span>Retake</span>
              </button>
              <span className={isLight ? 'text-slate-300' : 'text-white/20'}>·</span>
              <button
                type="button"
                onClick={handleClear}
                className={`text-[11px] font-semibold hover:underline ${
                  isLight ? 'text-[#A31C1B]' : 'text-[#FCA5A5]'
                }`}
              >
                Remove
              </button>
            </div>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
          <button
            type="button"
            onClick={handleOpenLiveCamera}
            className={`min-h-[42px] px-3 py-2 rounded-xl border text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors ${
              isLight
                ? 'border-slate-200 bg-slate-50 hover:bg-emerald-50 hover:border-emerald-200 text-slate-700 hover:text-[#15803D]'
                : 'border-white/[0.08] bg-[#0D1410] hover:bg-[#0F3322]/60 hover:border-[#4D7C3E]/45 text-[#D1D5DB] hover:text-[#86EFAC]'
            }`}
          >
            <Camera className="w-3.5 h-3.5" />
            <span>Live Camera</span>
          </button>
          <button
            type="button"
            onClick={() => mobileCamInputRef.current?.click()}
            className={`min-h-[42px] px-3 py-2 rounded-xl border text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors ${
              isLight
                ? 'border-slate-200 bg-slate-50 hover:bg-emerald-50 hover:border-emerald-200 text-slate-700 hover:text-[#15803D]'
                : 'border-white/[0.08] bg-[#0D1410] hover:bg-[#0F3322]/60 hover:border-[#4D7C3E]/45 text-[#D1D5DB] hover:text-[#86EFAC]'
            }`}
          >
            <ImageIcon className="w-3.5 h-3.5" />
            <span>Device Camera</span>
          </button>
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className={`min-h-[42px] px-3 py-2 rounded-xl border text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors ${
              isLight
                ? 'border-slate-200 bg-slate-50 hover:bg-emerald-50 hover:border-emerald-200 text-slate-700 hover:text-[#15803D]'
                : 'border-white/[0.08] bg-[#0D1410] hover:bg-[#0F3322]/60 hover:border-[#4D7C3E]/45 text-[#D1D5DB] hover:text-[#86EFAC]'
            }`}
          >
            <Upload className="w-3.5 h-3.5" />
            <span>Upload Image</span>
          </button>
        </div>
      )}
    </div>
  );
}

interface AdvancePhotoViewerModalProps {
  advance: StaffAdvance | null;
  onClose: () => void;
  theme?: 'dark' | 'light';
}

export function AdvancePhotoViewerModal({
  advance,
  onClose,
  theme = 'dark',
}: AdvancePhotoViewerModalProps) {
  if (!advance) return null;

  const isLight = theme === 'light';
  const hasValidPhoto = isSafeHttpUrl(advance.photo_url);
  const statusMeta = getAdvanceStatusStyle(advance.status, theme);
  const modeClass = getPaymentModeStyle(advance.payment_mode, theme);

  return (
    <div
      className={`fixed inset-0 z-50 flex items-center justify-center p-4 ${
        isLight ? 'bg-slate-900/50 backdrop-blur-xs' : 'bg-[#06110C]/85 backdrop-blur-sm'
      }`}
      role="dialog"
      aria-modal="true"
      aria-labelledby="advance-proof-viewer-title"
    >
      <div
        className={`rounded-2xl w-full max-w-lg overflow-hidden flex flex-col max-h-[90vh] border ${
          isLight
            ? 'bg-white border-slate-200 shadow-2xl'
            : 'bg-[#171717] border-white/[0.08] shadow-[0_16px_44px_rgba(0,0,0,0.65)]'
        }`}
      >
        <div
          className={`px-5 py-4 border-b flex items-center justify-between gap-3 ${
            isLight ? 'border-slate-200' : 'border-white/[0.08]'
          }`}
        >
          <div className="min-w-0">
            <h3
              id="advance-proof-viewer-title"
              className={`font-serif text-base font-bold truncate ${
                isLight ? 'text-slate-900' : 'text-[#F5F5F0]'
              }`}
            >
              Advance Photo Proof
            </h3>
            <p className={`text-xs mt-0.5 truncate ${isLight ? 'text-slate-500' : 'text-[#9CA3AF]'}`}>
              {advance.users?.full_name || 'Staff Advance'} ·{' '}
              {formatAdvanceDate(advance.advance_date)}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close photo proof viewer"
            className={`p-2 rounded-lg ${
              isLight
                ? 'text-slate-500 hover:text-slate-900 hover:bg-slate-100'
                : 'text-[#9CA3AF] hover:text-[#F5F5F0] hover:bg-white/[0.06]'
            }`}
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 overflow-y-auto space-y-4">
          <div
            className={`flex flex-wrap items-center justify-between gap-2 border rounded-xl p-3.5 ${
              isLight ? 'bg-slate-50 border-slate-200' : 'bg-[#0D1410] border-white/[0.08]'
            }`}
          >
            <div>
              <p className={`text-[11px] ${isLight ? 'text-slate-500' : 'text-[#9CA3AF]'}`}>
                Advance Amount
              </p>
              <p
                className={`text-lg font-bold font-mono tabular-nums ${
                  isLight ? 'text-slate-900' : 'text-[#F5F5F0]'
                }`}
              >
                {formatCurrency(Number(advance.amount || 0))}
              </p>
            </div>
            <div className="flex items-center gap-2 flex-wrap">
              <span
                className={`text-[11px] font-semibold px-2.5 py-0.5 rounded-full border ${modeClass}`}
              >
                {advance.payment_mode}
              </span>
              <span
                className={`text-[11px] font-semibold px-2.5 py-0.5 rounded-full border ${statusMeta.badgeClass}`}
              >
                {statusMeta.label}
              </span>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3 text-xs">
            <div
              className={`p-3 rounded-xl border ${
                isLight ? 'border-slate-200 bg-slate-50' : 'border-white/[0.08] bg-[#0D1410]'
              }`}
            >
              <p className={isLight ? 'text-slate-500' : 'text-[#9CA3AF]'}>Advance Date</p>
              <p
                className={`font-semibold font-mono mt-0.5 ${
                  isLight ? 'text-slate-900' : 'text-[#F5F5F0]'
                }`}
              >
                {formatAdvanceDate(advance.advance_date)}
              </p>
            </div>
            <div
              className={`p-3 rounded-xl border ${
                isLight ? 'border-slate-200 bg-slate-50' : 'border-white/[0.08] bg-[#0D1410]'
              }`}
            >
              <p className={isLight ? 'text-slate-500' : 'text-[#9CA3AF]'}>Deduction Month</p>
              <p
                className={`font-semibold font-mono mt-0.5 ${
                  isLight ? 'text-slate-900' : 'text-[#F5F5F0]'
                }`}
              >
                {formatMonthLabel(advance.deduct_month)}
              </p>
            </div>
          </div>

          {advance.reason && (
            <div
              className={`p-3 rounded-xl border text-xs ${
                isLight ? 'border-slate-200 bg-slate-50' : 'border-white/[0.08] bg-[#0D1410]'
              }`}
            >
              <p className={`mb-0.5 ${isLight ? 'text-slate-500' : 'text-[#9CA3AF]'}`}>
                Reason / Note
              </p>
              <p className={isLight ? 'text-slate-900' : 'text-[#F5F5F0]'}>{advance.reason}</p>
            </div>
          )}

          {hasValidPhoto && advance.photo_url ? (
            <div className="space-y-2">
              <div
                className={`rounded-xl border overflow-hidden ${
                  isLight ? 'border-slate-200 bg-slate-100' : 'border-white/[0.08] bg-[#06110C]'
                }`}
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={advance.photo_url}
                  alt="Advance payment proof"
                  className="w-full max-h-[380px] object-contain mx-auto"
                />
              </div>
              <div className="flex justify-end">
                <a
                  href={advance.photo_url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={`inline-flex items-center gap-1.5 text-xs font-semibold hover:underline ${
                    isLight ? 'text-[#0E68B3]' : 'text-[#86EFAC]'
                  }`}
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  <span>Open Full Image</span>
                </a>
              </div>
            </div>
          ) : (
            <div
              className={`p-8 rounded-xl border border-dashed text-center text-xs ${
                isLight
                  ? 'border-slate-200 bg-slate-50 text-slate-500'
                  : 'border-white/[0.12] bg-[#0D1410]/60 text-[#9CA3AF]'
              }`}
            >
              No photo proof attached to this advance entry.
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
