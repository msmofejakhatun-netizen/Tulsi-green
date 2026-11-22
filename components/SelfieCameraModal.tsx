'use client';

import React, { useEffect, useRef, useState, useCallback } from 'react';
import { Camera, X, RotateCcw, Check, Loader2, AlertCircle, MapPin } from 'lucide-react';
import { supabase } from '@/lib/supabase';

interface SelfieCameraModalProps {
  open: boolean;
  modeLabel: 'Punch In' | 'Punch Out';
  userId: string;
  employeeName: string;
  branchName: string;
  coords: { latitude: number; longitude: number } | null;
  onClose: () => void;
  onCaptured: (publicUrl: string) => Promise<void> | void;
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

  const [cameraReady, setCameraReady] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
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

  const startCamera = useCallback(async () => {
    await Promise.resolve();
    setCameraError(null);
    setCameraReady(false);
    setCapturedPreviewUrl(null);
    setCapturedBlob(null);

    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      setCameraError('Live WebRTC camera capture is not supported in this browser.');
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: 'user',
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
      const message =
        err instanceof Error
          ? err.message
          : 'Camera access was denied. Enable camera permissions to mark attendance.';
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
    const canvas = canvasRef.current;
    if (!video || !canvas) return;

    const width = video.videoWidth || 640;
    const height = video.videoHeight || 640;
    canvas.width = width;
    canvas.height = height;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    // Mirror horizontally so front-camera selfie matches natural preview
    ctx.save();
    ctx.translate(width, 0);
    ctx.scale(-1, 1);
    ctx.drawImage(video, 0, 0, width, height);
    ctx.restore();

    // Stamp live timestamp & GPS overlay scrim at the bottom
    const barHeight = Math.max(76, Math.round(height * 0.16));
    ctx.fillStyle = 'rgba(15, 23, 42, 0.82)';
    ctx.fillRect(0, height - barHeight, width, barHeight);

    const timestampText = new Date().toLocaleString('en-IN', {
      dateStyle: 'medium',
      timeStyle: 'medium',
    });
    const gpsText = coords
      ? `GPS: ${coords.latitude.toFixed(5)}, ${coords.longitude.toFixed(5)}`
      : 'GPS: Selfie Verification Mode';

    ctx.fillStyle = '#FFFFFF';
    ctx.font = `600 ${Math.max(14, Math.round(width * 0.028))}px sans-serif`;
    ctx.fillText(`${employeeName} · ${modeLabel}`, 16, height - barHeight + 26);

    ctx.fillStyle = '#CBD5E1';
    ctx.font = `500 ${Math.max(12, Math.round(width * 0.022))}px monospace`;
    ctx.fillText(`${timestampText}`, 16, height - barHeight + 48);
    ctx.fillText(`${branchName} · ${gpsText}`, 16, height - barHeight + 68);

    canvas.toBlob(
      (blob) => {
        if (!blob) return;
        setCapturedBlob(blob);
        const objectUrl = URL.createObjectURL(blob);
        setCapturedPreviewUrl(objectUrl);
        stopTracks();
        setCameraReady(false);
      },
      'image/jpeg',
      0.86
    );
  };

  const handleRetake = () => {
    if (capturedPreviewUrl) {
      URL.revokeObjectURL(capturedPreviewUrl);
    }
    startCamera();
  };

  const handleConfirmUpload = async () => {
    if (!capturedBlob) return;
    setUploading(true);
    setCameraError(null);

    try {
      const today = new Date().toISOString().slice(0, 10);
      const actionSlug = modeLabel === 'Punch In' ? 'in' : 'out';
      const filePath = `${userId}/${today}_${actionSlug}_${Date.now()}.jpg`;

      const { error: uploadError } = await supabase.storage
        .from('attendance-selfies')
        .upload(filePath, capturedBlob, {
          contentType: 'image/jpeg',
          upsert: true,
        });

      if (uploadError) {
        throw new Error(
          `Selfie upload failed: ${uploadError.message}. Verify the 'attendance-selfies' bucket exists and is public.`
        );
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
      setCameraError(
        err instanceof Error ? err.message : 'Unable to upload attendance selfie.'
      );
    } finally {
      setUploading(false);
    }
  };

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 backdrop-blur-sm p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="selfie-modal-title"
    >
      <div className="bg-white border border-slate-200 rounded-2xl w-full max-w-md overflow-hidden shadow-2xl">
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200">
          <div>
            <h2 id="selfie-modal-title" className="text-base font-semibold text-slate-900">
              Live Selfie Verification — {modeLabel}
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Front camera capture only · Timestamp &amp; GPS stamped automatically
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              stopTracks();
              setCameraReady(false);
              onClose();
            }}
            className="p-2 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100 transition-colors"
            aria-label="Cancel selfie capture"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          {cameraError && (
            <div className="flex items-start gap-2.5 p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{cameraError}</span>
            </div>
          )}

          <div className="relative aspect-square w-full rounded-xl overflow-hidden bg-slate-900 border border-slate-200">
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
                {!cameraReady && !cameraError && (
                  <div className="absolute inset-0 flex flex-col items-center justify-center text-white/80 gap-2">
                    <Loader2 className="w-6 h-6 animate-spin" />
                    <span className="text-xs">Starting front camera...</span>
                  </div>
                )}
                {cameraReady && (
                  <div className="absolute inset-x-0 bottom-0 p-3 bg-gradient-to-t from-slate-950/90 via-slate-950/60 to-transparent text-white">
                    <p className="text-xs font-semibold truncate">{employeeName}</p>
                    <p className="text-[11px] font-mono tabular-nums text-slate-200 mt-0.5">
                      {liveTime}
                    </p>
                    <p className="text-[11px] font-mono tabular-nums text-slate-300 flex items-center gap-1 mt-0.5">
                      <MapPin className="w-3 h-3 shrink-0" />
                      <span className="truncate">
                        {coords
                          ? `${coords.latitude.toFixed(5)}, ${coords.longitude.toFixed(5)} · ${branchName}`
                          : branchName}
                      </span>
                    </p>
                  </div>
                )}
              </>
            )}
            <canvas ref={canvasRef} className="hidden" />
          </div>

          <div className="flex items-center gap-3">
            {!capturedPreviewUrl ? (
              <button
                type="button"
                onClick={handleTakePhoto}
                disabled={!cameraReady}
                className="w-full min-h-[46px] inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-[#0F5132] hover:bg-[#15803D] disabled:bg-slate-300 text-white text-sm font-semibold transition-colors"
              >
                <Camera className="w-4 h-4" />
                <span>Capture Live Selfie</span>
              </button>
            ) : (
              <>
                <button
                  type="button"
                  onClick={handleRetake}
                  disabled={uploading}
                  className="flex-1 min-h-[46px] inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-sm font-medium transition-colors"
                >
                  <RotateCcw className="w-4 h-4" />
                  <span>Retake</span>
                </button>
                <button
                  type="button"
                  onClick={handleConfirmUpload}
                  disabled={uploading}
                  className="flex-1 min-h-[46px] inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-[#0F5132] hover:bg-[#15803D] disabled:bg-slate-400 text-white text-sm font-semibold transition-colors"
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
