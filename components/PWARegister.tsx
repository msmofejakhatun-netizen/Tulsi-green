'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { CheckCircle2, RefreshCw, WifiOff, X } from 'lucide-react';
import { detectStandaloneMode, useOnlineStatus, usePWAInstall } from '@/hooks/usePWAInstall';

const PWA_OPEN_TOAST_KEY = 'tg_pwa_open_toast';
const UPDATE_CHECK_INTERVAL_MS = 60_000;

export default function PWARegister() {
  // Ensures global beforeinstallprompt and appinstalled listeners bind on initial page load
  const { isStandalone } = usePWAInstall();
  const isOnline = useOnlineStatus();
  const [showOpenToast, setShowOpenToast] = useState(false);
  const [updateAvailable, setUpdateAvailable] = useState(false);
  const [reloading, setReloading] = useState(false);
  const registrationRef = useRef<ServiceWorkerRegistration | null>(null);
  const lastCheckAtRef = useRef<number>(0);

  useEffect(() => {
    if (typeof window === 'undefined' || !('serviceWorker' in navigator)) return;

    let isMounted = true;
    const hadControllerAtLoad = Boolean(navigator.serviceWorker.controller);
    let activeRegistration: ServiceWorkerRegistration | null = null;

    const markUpdateReady = () => {
      if (isMounted) {
        setUpdateAvailable(true);
      }
    };

    const handleControllerChange = () => {
      if (hadControllerAtLoad) {
        markUpdateReady();
      }
    };

    const handleUpdateFound = () => {
      const installingWorker = activeRegistration?.installing;
      if (!installingWorker) return;

      installingWorker.addEventListener('statechange', () => {
        if (
          (installingWorker.state === 'installed' || installingWorker.state === 'activated') &&
          (hadControllerAtLoad || Boolean(navigator.serviceWorker.controller))
        ) {
          markUpdateReady();
        }
      });
    };

    const checkForUpdates = () => {
      const reg = registrationRef.current;
      if (!reg) return;
      const now = Date.now();
      if (now - lastCheckAtRef.current < UPDATE_CHECK_INTERVAL_MS) return;
      lastCheckAtRef.current = now;
      reg.update().catch(() => undefined);
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        checkForUpdates();
      }
    };

    const registerSw = async () => {
      try {
        const registration = await navigator.serviceWorker.register('/sw.js', {
          scope: '/',
          updateViaCache: 'none',
        });

        if (!isMounted) return;

        activeRegistration = registration;
        registrationRef.current = registration;
        lastCheckAtRef.current = Date.now();

        // If a newer Service Worker is already waiting on load, prompt user to refresh
        if (registration.waiting && navigator.serviceWorker.controller) {
          markUpdateReady();
        }

        registration.addEventListener('updatefound', handleUpdateFound);

        // Immediately check once in background for newer deployments
        registration.update().catch(() => undefined);
      } catch {
        // Ignore service worker registration failures in restricted preview frames
      }
    };

    navigator.serviceWorker.addEventListener('controllerchange', handleControllerChange);
    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('focus', checkForUpdates);

    void registerSw();

    return () => {
      isMounted = false;
      navigator.serviceWorker.removeEventListener('controllerchange', handleControllerChange);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('focus', checkForUpdates);
      if (activeRegistration) {
        activeRegistration.removeEventListener('updatefound', handleUpdateFound);
      }
    };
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

  const handleRefreshNow = useCallback(() => {
    if (reloading) return;
    setReloading(true);

    // Activate any waiting SW cleanly without clearing localStorage or device IDs
    const waiting = registrationRef.current?.waiting;
    if (waiting) {
      try {
        waiting.postMessage({ type: 'SKIP_WAITING' });
      } catch {
        // Proceed with reload regardless
      }
    }

    window.location.reload();
  }, [reloading]);

  const showToast = showOpenToast && !isStandalone && !updateAvailable;

  if (isOnline && !showToast && !updateAvailable) return null;

  return (
    <>
      {updateAvailable && (
        <div
          role="status"
          aria-live="polite"
          className="fixed top-3 left-1/2 -translate-x-1/2 z-[60] w-[calc(100%-1.5rem)] max-w-md flex items-center justify-between gap-2.5 rounded-2xl bg-[#171717]/95 backdrop-blur-md text-[#F5F5F0] px-3.5 py-2.5 text-xs font-medium shadow-[0_12px_32px_rgba(0,0,0,0.65)] border border-[#4D7C3E]/45"
        >
          <div className="flex items-center gap-2 min-w-0">
            <span className="w-7 h-7 rounded-xl bg-[#0D261B] border border-[#4D7C3E]/40 text-[#86EFAC] flex items-center justify-center shrink-0">
              <RefreshCw className={`w-3.5 h-3.5 ${reloading ? 'animate-spin' : ''}`} />
            </span>
            <span className="font-semibold text-[#F5F5F0] truncate">New app update available</span>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              disabled={reloading}
              onClick={handleRefreshNow}
              className="px-3 py-1.5 rounded-xl bg-[#A31C1B] hover:bg-[#B92423] active:scale-[0.98] disabled:opacity-70 text-[#F5F5F0] text-[11px] font-bold transition-all whitespace-nowrap shadow-sm shadow-[#A31C1B]/30"
            >
              {reloading ? 'Refreshing...' : 'Refresh Now'}
            </button>
            <button
              type="button"
              onClick={() => setUpdateAvailable(false)}
              aria-label="Dismiss update notification"
              className="w-7 h-7 rounded-lg text-[#9CA3AF] hover:text-[#F5F5F0] hover:bg-white/[0.08] flex items-center justify-center transition-colors"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {showToast && (
        <div
          role="status"
          aria-live="polite"
          className="fixed top-4 left-1/2 -translate-x-1/2 z-50 w-[calc(100%-2rem)] max-w-md flex items-start justify-between gap-2.5 rounded-2xl bg-[#0D261B] text-[#F5F5F0] px-4 py-3 text-xs font-medium shadow-xl border border-[#4D7C3E]/45"
        >
          <div className="flex items-start gap-2.5">
            <CheckCircle2 className="w-4 h-4 text-[#86EFAC] shrink-0 mt-0.5" />
            <span className="leading-relaxed">
              App installed! You can also launch Tulsi Greens anytime from your phone&apos;s Home
              Screen icon.
            </span>
          </div>
          <button
            type="button"
            onClick={() => setShowOpenToast(false)}
            aria-label="Dismiss notification"
            className="text-[#86EFAC]/80 hover:text-[#F5F5F0] p-0.5 shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {!isOnline && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-4 left-4 z-50 flex items-center gap-2 rounded-xl bg-[#171717] border border-amber-500/40 px-3.5 py-2 text-xs font-semibold text-amber-300 shadow-lg"
        >
          <WifiOff className="w-3.5 h-3.5 shrink-0" />
          <span>Offline Mode — Reconnect to sync live data.</span>
        </div>
      )}
    </>
  );
}
