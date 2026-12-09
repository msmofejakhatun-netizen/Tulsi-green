'use client';

import React, { useEffect, useRef, useState, useCallback } from 'react';
import { Camera, X, RotateCcw, Check, Loader2, AlertCircle, MapPin, ShieldCheck } from 'lucide-react';
import { supabase } from '@/lib/supabase';

export interface SelfieGeoStamp {
  latitude: number;
  longitude: number;
  accuracy?: number | null;
}

interface SelfieCameraModalProps {
  open: boolean;
  modeLabel: 'Punch In' | 'Punch Out';
  userId: string;
  employeeName: string;
  branchName: string;
  coords: SelfieGeoStamp | null;
  onClose: () => void;
  onCaptured: (publicUrl: string) => Promise<void> | void;
}

function isMobileTouchDevice(): boolean {
  if (typeof navigator === 'undefined') return false;
  return /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
}

function extractErrorMessage(err: unknown, fallback: string): string {
  if (err instanceof Error && err.message) return err.message;
  if (typeof err === 'string' && err.trim()) return err.trim();
  if (err && typeof err === 'object') {
    const obj = err as { message?: unknown; details?: unknown; hint?: unknown; error?: unknown };
    const base =
      typeof obj.message === 'string' && obj.message.trim()
        ? obj.message.trim()
        : typeof obj.error === 'string' && obj.error.trim()
          ? obj.error.trim()
          : '';
    const details =
      typeof obj.details === 'string' && obj.details.trim() ? ` (${obj.details.trim()})` : '';
    const hint = typeof obj.hint === 'string' && obj.hint.trim() ? ` — ${obj.hint.trim()}` : '';
    if (base) return `${base}${details}${hint}`;
  }
  return fallback;
}

function dataUrlToJpegBlob(dataUrl: string): Blob | null {
  try {
    const parts = dataUrl.split(',');
    if (parts.length < 2) return null;
    const binary = atob(parts[1]);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
    return new Blob([bytes], { type: 'image/jpeg' });
  } catch {
    return null;
  }
}

export default function SelfieCameraModal({
  open,
  modeLabel,
  userId,
  employeeName,
  branchName,
  coords,
  onClose,
  onCaptured,
}: SelfieCameraModalProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const nativeCameraInputRef = useRef<HTMLInputElement | null>(null);

  const [cameraReady, setCameraReady] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [useMobileCaptureFallback, setUseMobileCaptureFallback] = useState(false);
  const [capturedPreviewUrl, setCapturedPreviewUrl] = useState<string | null>(null);
  const [capturedBlob, setCapturedBlob] = useState<Blob | null>(null);
  const [uploading, setUploading] = useState(false);
  const [liveTime, setLiveTime] = useState<string>('');

  const stopTracks = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
  }, []);

  const burnWatermarkAndFinalize = useCallback(
    (
      source: HTMLVideoElement | HTMLImageElement,
      width: number,
      height: number,
      mirrorHorizontally: boolean
    ) => {
      const canvas = canvasRef.current;
      if (!canvas) return;

      canvas.width = width;
      canvas.height = height;

      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      ctx.save();
      if (mirrorHorizontally) {
        ctx.translate(width, 0);
        ctx.scale(-1, 1);
      }
      ctx.drawImage(source, 0, 0, width, height);
      ctx.restore();

      // Burn high-contrast watermark panel directly onto the captured image
      const padX = Math.max(14, Math.round(width * 0.025));
      const titleSize = Math.max(14, Math.round(width * 0.027));
      const metaSize = Math.max(12, Math.round(width * 0.021));
      const lineGap = Math.round(metaSize * 1.42);
      const barHeight = Math.max(106, Math.round(titleSize + lineGap * 3 + 28));
      const topY = height - barHeight;
      const maxTextWidth = width - padX * 2;

      ctx.fillStyle = 'rgba(15, 23, 42, 0.86)';
      ctx.fillRect(0, topY, width, barHeight);

      // Subtle emerald top accent rule on watermark band
      ctx.fillStyle = '#22C55E';
      ctx.fillRect(0, topY, width, Math.max(2, Math.round(height * 0.004)));

      const timestampText = new Date().toLocaleString('en-IN', {
        dateStyle: 'medium',
        timeStyle: 'medium',
      });
      const accuracyLabel =
        coords && typeof coords.accuracy === 'number' && Number.isFinite(coords.accuracy)
          ? ` ±${Math.round(coords.accuracy)}m`
          : '';
      const gpsText = coords
        ? `GPS: ${coords.latitude.toFixed(6)}, ${coords.longitude.toFixed(6)}${accuracyLabel}`
        : 'GPS: Selfie Verification Mode';

      ctx.textBaseline = 'top';

      ctx.fillStyle = '#FFFFFF';
      ctx.font = `700 ${titleSize}px sans-serif`;
      ctx.fillText(`${employeeName} · ${modeLabel} · Tulsi Greens`, padX, topY + 12, maxTextWidth);

      ctx.fillStyle = '#E2E8F0';
      ctx.font = `600 ${metaSize}px monospace`;
      ctx.fillText(`Time: ${timestampText}`, padX, topY + 12 + titleSize + 8, maxTextWidth);

      ctx.fillStyle = '#CBD5E1';
      ctx.font = `500 ${metaSize}px monospace`;
      ctx.fillText(
        `Branch: ${branchName}`,
        padX,
        topY + 12 + titleSize + 8 + lineGap,
        maxTextWidth
      );

      ctx.fillStyle = '#86EFAC';
      ctx.font = `600 ${metaSize}px monospace`;
      ctx.fillText(
        gpsText,
        padX,
        topY + 12 + titleSize + 8 + lineGap * 2,
        maxTextWidth
      );

      const finalizeBlob = (blob: Blob | null) => {
        const resolvedBlob =
          blob && blob.size > 0
            ? blob.type === 'image/jpeg'
              ? blob
              : new Blob([blob], { type: 'image/jpeg' })
            : dataUrlToJpegBlob(canvas.toDataURL('image/jpeg', 0.85));

        if (!resolvedBlob || resolvedBlob.size === 0) {
          setCameraError('Could not encode captured selfie image as JPEG. Please retake.');
          return;
        }

        setCapturedBlob(resolvedBlob);
        const objectUrl = URL.createObjectURL(resolvedBlob);
        setCapturedPreviewUrl(objectUrl);
        stopTracks();
        setCameraReady(false);
      };

      if (typeof canvas.toBlob === 'function') {
        canvas.toBlob((blob) => finalizeBlob(blob), 'image/jpeg', 0.85);
      } else {
        finalizeBlob(null);
      }
    },
    [branchName, coords, employeeName, modeLabel, stopTracks]
  );

  const startCamera = useCallback(async () => {
    await Promise.resolve();
    setCameraError(null);
    setCameraReady(false);
    setUseMobileCaptureFallback(false);
    setCapturedPreviewUrl(null);
    setCapturedBlob(null);

    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      if (isMobileTouchDevice()) {
        setUseMobileCaptureFallback(true);
        return;
      }
      setCameraError('Live front-camera capture is required and not supported in this browser.');
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: { ideal: 'user' },
          width: { ideal: 720 },
          height: { ideal: 720 },
        },
        audio: false,
      });

      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
        setCameraReady(true);
      }
    } catch (err) {
      if (isMobileTouchDevice()) {
        setUseMobileCaptureFallback(true);
      }
      const message =
        err instanceof Error
          ? err.message
          : 'Camera access was denied. Enable live front-camera permissions to mark attendance.';
      setCameraError(message);
    }
  }, []);

  useEffect(() => {
    if (!open) {
      stopTracks();
      return;
    }

    let active = true;
    void Promise.resolve().then(() => {
      if (active) return startCamera();
    });

    const updateClock = () => {
      setLiveTime(
        new Date().toLocaleString('en-IN', {
          dateStyle: 'medium',
          timeStyle: 'medium',
        })
      );
    };

    const initTimeout = setTimeout(updateClock, 0);
    const timer = setInterval(updateClock, 1000);

    return () => {
      active = false;
      clearTimeout(initTimeout);
      clearInterval(timer);
      stopTracks();
    };
  }, [open, startCamera, stopTracks]);

  const handleTakePhoto = () => {
    const video = videoRef.current;
    if (!video) return;

    const width = video.videoWidth || 720;
    const height = video.videoHeight || 720;
    burnWatermarkAndFinalize(video, width, height, true);
  };

  // Strict live-camera-only mobile fallback (`capture="user"`, never shown on desktop / no gallery upload)
  const handleNativeCameraCapture = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    // Reject stale gallery images if OS somehow returned a file older than 90 seconds
    if (file.lastModified && Date.now() - file.lastModified > 90_000) {
      setCameraError(
        'Gallery or old photos are not allowed. Please capture a fresh live selfie using your front camera.'
      );
      return;
    }

    const tempUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const maxDim = 960;
      const scale = Math.min(1, maxDim / Math.max(img.naturalWidth || 720, img.naturalHeight || 720));
      const width = Math.max(320, Math.round((img.naturalWidth || 720) * scale));
      const height = Math.max(320, Math.round((img.naturalHeight || 720) * scale));
      burnWatermarkAndFinalize(img, width, height, false);
      URL.revokeObjectURL(tempUrl);
    };
    img.onerror = () => {
      URL.revokeObjectURL(tempUrl);
      setCameraError('Unable to process live camera photo. Please try again.');
    };
    img.src = tempUrl;
  };

  const handleRetake = () => {
    if (capturedPreviewUrl) {
      URL.revokeObjectURL(capturedPreviewUrl);
    }
    void startCamera();
  };

  const handleConfirmUpload = async () => {
    if (!capturedBlob || capturedBlob.size === 0) {
      setCameraError('No selfie image captured. Please capture a live photo first.');
      return;
    }
    setUploading(true);
    setCameraError(null);

    try {
      // 1. Verify an active authenticated Supabase session exists before Storage upload
      const {
        data: { user: authUser },
        error: authError,
      } = await supabase.auth.getUser();

      if (authError) {
        throw new Error(`Authentication check failed: ${authError.message}`);
      }
      if (!authUser) {
        throw new Error(
          'Your login session has expired. Please sign in again before marking attendance.'
        );
      }

      // 2. Ensure JPEG Blob and upload to 'attendance-selfies' under authenticated auth.uid() folder
      const jpegBlob =
        capturedBlob.type === 'image/jpeg'
          ? capturedBlob
          : new Blob([capturedBlob], { type: 'image/jpeg' });

      const today = new Date().toISOString().slice(0, 10);
      const actionSlug = modeLabel === 'Punch In' ? 'in' : 'out';
      const ownerFolder = authUser.id || userId;
      const filePath = `${ownerFolder}/${today}_${actionSlug}_${Date.now()}.jpg`;

      const { error: uploadError } = await supabase.storage
        .from('attendance-selfies')
        .upload(filePath, jpegBlob, {
          contentType: 'image/jpeg',
          upsert: true,
        });

      if (uploadError) {
        console.error('[SelfieCameraModal] Storage upload error:', uploadError);
        throw new Error(`Selfie upload failed: ${uploadError.message}`);
      }

      const { data: urlData } = supabase.storage
        .from('attendance-selfies')
        .getPublicUrl(filePath);

      await onCaptured(urlData.publicUrl);
      if (capturedPreviewUrl) {
        URL.revokeObjectURL(capturedPreviewUrl);
      }
      stopTracks();
      setCameraReady(false);
    } catch (err) {
      console.error('[SelfieCameraModal] Punch confirmation failed:', err);
      setCameraError(extractErrorMessage(err, 'Unable to upload attendance selfie.'));
    } finally {
      setUploading(false);
    }
  };

  if (!open) return null;

  const accuracyBadge =
    coords && typeof coords.accuracy === 'number' && Number.isFinite(coords.accuracy)
      ? `±${Math.round(coords.accuracy)}m`
      : null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#06110C]/85 backdrop-blur-sm p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="selfie-modal-title"
    >
      <div className="bg-[#171717] border border-white/[0.08] rounded-2xl w-full max-w-md overflow-hidden shadow-[0_16px_44px_rgba(0,0,0,0.65)]">
        <div className="flex items-center justify-between px-5 py-4 border-b border-white/[0.08]">
          <div>
            <h2 id="selfie-modal-title" className="font-serif text-base font-semibold text-[#F5F5F0]">
              Live Selfie Verification — {modeLabel}
            </h2>
            <p className="text-xs text-[#9CA3AF] mt-0.5 inline-flex items-center gap-1">
              <ShieldCheck className="w-3.5 h-3.5 text-[#86EFAC] shrink-0" />
              <span>Live camera only · Timestamp, Branch &amp; GPS watermarked</span>
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              stopTracks();
              setCameraReady(false);
              onClose();
            }}
            className="p-2 rounded-lg text-[#9CA3AF] hover:text-[#F5F5F0] hover:bg-white/[0.06] transition-colors"
            aria-label="Cancel selfie capture"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          {cameraError && (
            <div className="flex items-start gap-2.5 p-3 rounded-xl bg-[#A31C1B]/15 border border-[#A31C1B]/45 text-xs text-[#FCA5A5]">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{cameraError}</span>
            </div>
          )}

          <div className="relative aspect-square w-full rounded-xl overflow-hidden bg-[#06110C] border border-white/[0.08]">
            {capturedPreviewUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={capturedPreviewUrl}
                alt="Captured attendance selfie preview"
                className="w-full h-full object-cover"
                referrerPolicy="no-referrer"
              />
            ) : (
              <>
                <video
                  ref={videoRef}
                  autoPlay
                  playsInline
                  muted
                  className="w-full h-full object-cover scale-x-[-1]"
                />
                {!cameraReady && !cameraError && !useMobileCaptureFallback && (
                  <div className="absolute inset-0 flex flex-col items-center justify-center text-[#F5F5F0]/80 gap-2">
                    <Loader2 className="w-6 h-6 animate-spin" />
                    <span className="text-xs">Starting front camera...</span>
                  </div>
                )}
                {useMobileCaptureFallback && !cameraReady && (
                  <div className="absolute inset-0 flex flex-col items-center justify-center text-[#F5F5F0]/90 gap-3 p-6 text-center">
                    <Camera className="w-9 h-9 text-[#86EFAC]" />
                    <p className="text-xs leading-relaxed text-[#D1D5DB]">
                      Tap below to open your front camera directly. Gallery uploads are disabled.
                    </p>
                  </div>
                )}
                {cameraReady && (
                  <div className="absolute inset-x-0 bottom-0 p-3 bg-gradient-to-t from-[#06110C]/95 via-[#06110C]/75 to-transparent text-[#F5F5F0] space-y-0.5">
                    <p className="text-xs font-semibold truncate">
                      {employeeName} · {modeLabel}
                    </p>
                    <p className="text-[11px] font-mono tabular-nums text-[#D1D5DB]">
                      {liveTime}
                    </p>
                    <p className="text-[11px] font-mono tabular-nums text-[#86EFAC] flex items-center gap-1">
                      <MapPin className="w-3 h-3 shrink-0" />
                      <span className="truncate">
                        {coords
                          ? `${coords.latitude.toFixed(6)}, ${coords.longitude.toFixed(6)}${
                              accuracyBadge ? ` (${accuracyBadge})` : ''
                            } · ${branchName}`
                          : branchName}
                      </span>
                    </p>
                  </div>
                )}
              </>
            )}
            <canvas ref={canvasRef} className="hidden" />
            {useMobileCaptureFallback && (
              <input
                ref={nativeCameraInputRef}
                type="file"
                accept="image/*"
                capture="user"
                onChange={handleNativeCameraCapture}
                className="hidden"
              />
            )}
          </div>

          <div className="flex items-center gap-3">
            {!capturedPreviewUrl ? (
              useMobileCaptureFallback && !cameraReady ? (
                <button
                  type="button"
                  onClick={() => nativeCameraInputRef.current?.click()}
                  className="w-full min-h-[46px] inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-[#1F5E3B] hover:bg-[#277349] border border-[#4D7C3E]/40 text-[#F5F5F0] text-sm font-semibold transition-colors"
                >
                  <Camera className="w-4 h-4" />
                  <span>Open Front Camera</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={handleTakePhoto}
                  disabled={!cameraReady}
                  className="w-full min-h-[46px] inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-[#1F5E3B] hover:bg-[#277349] border border-[#4D7C3E]/40 disabled:bg-white/10 disabled:border-transparent disabled:text-[#6B7280] text-[#F5F5F0] text-sm font-semibold transition-colors"
                >
                  <Camera className="w-4 h-4" />
                  <span>Capture Live Selfie</span>
                </button>
              )
            ) : (
              <>
                <button
                  type="button"
                  onClick={handleRetake}
                  disabled={uploading}
                  className="flex-1 min-h-[46px] inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl border border-white/[0.08] bg-white/[0.04] hover:bg-white/[0.08] text-[#D1D5DB] text-sm font-medium transition-colors"
                >
                  <RotateCcw className="w-4 h-4" />
                  <span>Retake</span>
                </button>
                <button
                  type="button"
                  onClick={handleConfirmUpload}
                  disabled={uploading}
                  className="flex-1 min-h-[46px] inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-[#A31C1B] hover:bg-[#B92423] disabled:bg-white/10 disabled:text-[#6B7280] text-[#F5F5F0] text-sm font-semibold transition-colors"
                >
                  {uploading ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>Submitting...</span>
                    </>
                  ) : (
                    <>
                      <Check className="w-4 h-4" />
                      <span>Confirm {modeLabel}</span>
                    </>
                  )}
                </button>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
