'use client';

import { useEffect, useState, useSyncExternalStore } from 'react';

export interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

export type PWAInstallState = 'idle' | 'installing' | 'installed';

interface PWAStoreSnapshot {
  deferredPrompt: BeforeInstallPromptEvent | null;
  installState: PWAInstallState;
}

// Module-level store so beforeinstallprompt, installing, and appinstalled stay synced across all components
let storeSnapshot: PWAStoreSnapshot = {
  deferredPrompt: null,
  installState: 'idle',
};

let fallbackInstalledTimer: ReturnType<typeof setTimeout> | null = null;
const storeListeners = new Set<() => void>();

function notifyStoreListeners() {
  storeListeners.forEach((fn) => fn());
}

function updateStore(partial: Partial<PWAStoreSnapshot>) {
  storeSnapshot = {
    ...storeSnapshot,
    ...partial,
  };
  notifyStoreListeners();
}

function clearFallbackTimer() {
  if (fallbackInstalledTimer !== null) {
    clearTimeout(fallbackInstalledTimer);
    fallbackInstalledTimer = null;
  }
}

let globalBound = false;
function bindGlobalInstallListeners() {
  if (typeof window === 'undefined' || globalBound) return;
  globalBound = true;

  window.addEventListener('beforeinstallprompt', (e: Event) => {
    e.preventDefault();
    clearFallbackTimer();
    updateStore({
      deferredPrompt: e as BeforeInstallPromptEvent,
      installState: storeSnapshot.installState === 'installed' ? 'installed' : 'idle',
    });
  });

  window.addEventListener('appinstalled', () => {
    clearFallbackTimer();
    updateStore({
      deferredPrompt: null,
      installState: 'installed',
    });
  });
}

function subscribeStore(callback: () => void) {
  bindGlobalInstallListeners();
  storeListeners.add(callback);
  return () => {
    storeListeners.delete(callback);
  };
}

function getStoreSnapshot(): PWAStoreSnapshot {
  return storeSnapshot;
}

const SERVER_SNAPSHOT: PWAStoreSnapshot = {
  deferredPrompt: null,
  installState: 'idle',
};

function getServerStoreSnapshot(): PWAStoreSnapshot {
  return SERVER_SNAPSHOT;
}

export function detectStandaloneMode(): boolean {
  if (typeof window === 'undefined') return false;
  const mediaStandalone = window.matchMedia('(display-mode: standalone)').matches;
  const iosStandalone =
    (window.navigator as unknown as { standalone?: boolean }).standalone === true;
  return mediaStandalone || iosStandalone;
}

export function detectIOSDevice(): boolean {
  if (typeof window === 'undefined') return false;
  const ua = window.navigator.userAgent.toLowerCase();
  return /iphone|ipad|ipod/.test(ua);
}

export function usePWAInstall() {
  const { deferredPrompt, installState } = useSyncExternalStore(
    subscribeStore,
    getStoreSnapshot,
    getServerStoreSnapshot
  );

  const [isStandalone, setIsStandalone] = useState(false);
  const [isIOS, setIsIOS] = useState(false);

  useEffect(() => {
    bindGlobalInstallListeners();

    const syncEnv = () => {
      const standalone = detectStandaloneMode();
      setIsStandalone(standalone);
      setIsIOS(detectIOSDevice());
      if (standalone && storeSnapshot.installState !== 'installed') {
        updateStore({ deferredPrompt: null, installState: 'installed' });
      }
    };

    const raf = window.requestAnimationFrame(syncEnv);

    const mediaQuery = window.matchMedia('(display-mode: standalone)');
    const handleDisplayChange = () => {
      const standalone = detectStandaloneMode();
      setIsStandalone(standalone);
      if (standalone) {
        clearFallbackTimer();
        updateStore({ deferredPrompt: null, installState: 'installed' });
      }
    };

    mediaQuery.addEventListener('change', handleDisplayChange);

    return () => {
      window.cancelAnimationFrame(raf);
      mediaQuery.removeEventListener('change', handleDisplayChange);
    };
  }, []);

  const install = async (): Promise<'accepted' | 'dismissed' | 'unavailable'> => {
    const activePrompt = storeSnapshot.deferredPrompt;
    if (!activePrompt || storeSnapshot.installState !== 'idle') {
      return 'unavailable';
    }

    try {
      await activePrompt.prompt();
      const { outcome } = await activePrompt.userChoice;

      if (outcome === 'accepted') {
        updateStore({
          deferredPrompt: null,
          installState: 'installing',
        });

        // Fallback in case the browser delays or omits the appinstalled event
        clearFallbackTimer();
        fallbackInstalledTimer = setTimeout(() => {
          fallbackInstalledTimer = null;
          if (storeSnapshot.installState === 'installing') {
            updateStore({
              deferredPrompt: null,
              installState: 'installed',
            });
          }
        }, 4500);

        return 'accepted';
      }

      // Prompt was dismissed by the user; reset to idle and clear consumed prompt
      updateStore({
        deferredPrompt: null,
        installState: 'idle',
      });
      return 'dismissed';
    } catch {
      updateStore({
        deferredPrompt: null,
        installState: 'idle',
      });
      return 'unavailable';
    }
  };

  const openApp = () => {
    if (typeof window === 'undefined') return;
    try {
      window.sessionStorage.setItem('tg_continue_web', '1');
      window.sessionStorage.setItem('tg_pwa_open_toast', '1');
    } catch {
      // Ignore storage restrictions
    }
    window.location.href = '/?source=pwa';
  };

  return {
    isInstallable: Boolean(deferredPrompt),
    isInstalled: isStandalone || installState === 'installed',
    isStandalone,
    installState,
    isIOS,
    install,
    openApp,
  };
}

export function useOnlineStatus(): boolean {
  return useSyncExternalStore(
    (callback) => {
      if (typeof window === 'undefined') return () => {};
      window.addEventListener('online', callback);
      window.addEventListener('offline', callback);
      return () => {
        window.removeEventListener('online', callback);
        window.removeEventListener('offline', callback);
      };
    },
    () => (typeof navigator !== 'undefined' ? navigator.onLine : true),
    () => true
  );
}
