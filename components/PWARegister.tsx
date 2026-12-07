'use client';

import React, { useEffect, useState } from 'react';
import { CheckCircle2, WifiOff, X } from 'lucide-react';
import { detectStandaloneMode, useOnlineStatus, usePWAInstall } from '@/hooks/usePWAInstall';

const PWA_OPEN_TOAST_KEY = 'tg_pwa_open_toast';

export default function PWARegister() {
  // Ensures global beforeinstallprompt and appinstalled listeners bind on initial page load
  const { isStandalone } = usePWAInstall();
  const isOnline = useOnlineStatus();
  const [showOpenToast, setShowOpenToast] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined' || !('serviceWorker' in navigator)) return;

    const registerSw = async () => {
      try {
        await navigator.serviceWorker.register('/sw.js', {
          scope: '/',
          updateViaCache: 'none',
        });
      } catch {
        // Ignore service worker registration failures in restricted preview frames
      }
    };

    void registerSw();
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (detectStandaloneMode()) return;

    let hideTimer: ReturnType<typeof setTimeout> | null = null;
    const raf = window.requestAnimationFrame(() => {
      try {
        if (window.sessionStorage.getItem(PWA_OPEN_TOAST_KEY) === '1') {
          window.sessionStorage.removeItem(PWA_OPEN_TOAST_KEY);
          setShowOpenToast(true);
          hideTimer = setTimeout(() => {
            setShowOpenToast(false);
          }, 7000);
        }
      } catch {
        // Ignore storage restrictions
      }
    });

    return () => {
      window.cancelAnimationFrame(raf);
      if (hideTimer !== null) clearTimeout(hideTimer);
    };
  }, []);

  const showToast = showOpenToast && !isStandalone;

  if (isOnline && !showToast) return null;

  return (
    <>
      {showToast && (
        <div
          role="status"
          aria-live="polite"
          className="fixed top-4 left-1/2 -translate-x-1/2 z-50 w-[calc(100%-2rem)] max-w-md flex items-start justify-between gap-2.5 rounded-2xl bg-[#0F5132] text-white px-4 py-3 text-xs font-medium shadow-xl border border-emerald-700/40"
        >
          <div className="flex items-start gap-2.5">
            <CheckCircle2 className="w-4 h-4 text-emerald-300 shrink-0 mt-0.5" />
            <span className="leading-relaxed">
              App installed! You can also launch Tulsi Greens anytime from your phone&apos;s Home
              Screen icon.
            </span>
          </div>
          <button
            type="button"
            onClick={() => setShowOpenToast(false)}
            aria-label="Dismiss notification"
            className="text-emerald-200 hover:text-white p-0.5 shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {!isOnline && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-4 left-4 z-50 flex items-center gap-2 rounded-xl bg-amber-600 px-3.5 py-2 text-xs font-semibold text-white shadow-lg"
        >
          <WifiOff className="w-3.5 h-3.5 shrink-0" />
          <span>Offline Mode — Reconnect to sync live data.</span>
        </div>
      )}
    </>
  );
}
