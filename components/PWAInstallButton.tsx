'use client';

import React, { useState } from 'react';
import {
  Download,
  Share,
  PlusSquare,
  X,
  Smartphone,
  Loader2,
  CheckCircle2,
  ArrowRight,
} from 'lucide-react';
import { usePWAInstall } from '@/hooks/usePWAInstall';

interface PWAInstallButtonProps {
  variant?: 'compact' | 'full';
  theme?: 'dark' | 'light';
}

export default function PWAInstallButton({
  variant = 'compact',
  theme = 'dark',
}: PWAInstallButtonProps) {
  const { isInstallable, isStandalone, installState, isIOS, install, openApp } = usePWAInstall();
  const [guideOpen, setGuideOpen] = useState(false);
  const isLight = theme === 'light';

  // Hide completely when already running inside installed standalone PWA
  if (isStandalone) return null;

  const handleInstallClick = async () => {
    if (installState === 'installing') return;
    if (installState === 'installed') {
      openApp();
      return;
    }

    if (isInstallable) {
      await install();
      return;
    }

    // Browsers without beforeinstallprompt (e.g. iOS Safari) show local Add to Home Screen steps
    setGuideOpen(true);
  };

  if (installState === 'installing') {
    return variant === 'full' ? (
      <button
        type="button"
        disabled
        className="w-full min-h-[48px] px-4 py-3 rounded-2xl bg-[#0D261B] border border-[#4D7C3E]/40 text-[#86EFAC] text-sm font-semibold inline-flex items-center justify-center gap-2 opacity-85 cursor-not-allowed"
      >
        <Loader2 className="w-4 h-4 animate-spin" />
        <span>Installing...</span>
      </button>
    ) : (
      <button
        type="button"
        disabled
        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#A31C1B]/80 text-white text-xs font-semibold opacity-85 cursor-not-allowed whitespace-nowrap shrink-0"
      >
        <Loader2 className="w-3.5 h-3.5 animate-spin" />
        <span>Installing...</span>
      </button>
    );
  }

  if (installState === 'installed') {
    return variant === 'full' ? (
      <div className="w-full rounded-2xl bg-[#0D261B] border border-[#4D7C3E]/40 p-3.5 space-y-2.5">
        <div className="flex items-center justify-center gap-1.5 text-xs font-semibold text-[#86EFAC]">
          <CheckCircle2 className="w-4 h-4 text-[#4D7C3E] shrink-0" />
          <span>App installed successfully</span>
        </div>
        <button
          type="button"
          onClick={openApp}
          className="w-full min-h-[44px] px-4 py-2.5 rounded-xl bg-[#A31C1B] hover:bg-[#B92423] text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors"
        >
          <span>Open App</span>
          <ArrowRight className="w-4 h-4" />
        </button>
      </div>
    ) : (
      <div className="inline-flex items-center gap-2 shrink-0">
        <span
          className={`hidden md:inline-flex items-center gap-1 text-[11px] font-semibold whitespace-nowrap ${
            isLight ? 'text-[#15803D]' : 'text-[#86EFAC]'
          }`}
        >
          <CheckCircle2 className={`w-3 h-3 ${isLight ? 'text-[#15803D]' : 'text-[#4D7C3E]'}`} />
          <span>App installed</span>
        </span>
        <button
          type="button"
          onClick={openApp}
          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#A31C1B] hover:bg-[#B92423] text-white text-xs font-semibold transition-colors whitespace-nowrap shrink-0"
        >
          <span>Open App</span>
          <ArrowRight className="w-3.5 h-3.5" />
        </button>
      </div>
    );
  }

  return (
    <>
      {variant === 'full' ? (
        <button
          type="button"
          onClick={handleInstallClick}
          className="w-full min-h-[48px] px-4 py-3 rounded-2xl bg-[#0D261B] border border-[#4D7C3E]/40 text-[#F5F5F0] hover:bg-[#143828] text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors"
        >
          <Download className="w-4 h-4 text-[#86EFAC]" />
          <span>Install App</span>
        </button>
      ) : (
        <button
          type="button"
          onClick={handleInstallClick}
          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#A31C1B] hover:bg-[#B92423] text-white text-xs font-semibold transition-colors whitespace-nowrap shrink-0"
        >
          <Download className="w-3.5 h-3.5" />
          <span>Install App</span>
        </button>
      )}

      {guideOpen && (
        <div
          className={`fixed inset-0 z-50 flex items-end sm:items-center justify-center backdrop-blur-sm sm:p-4 ${
            isLight ? 'bg-slate-900/50' : 'bg-black/75'
          }`}
          role="dialog"
          aria-modal="true"
          aria-labelledby="pwa-install-guide-title"
        >
          <div
            className={`w-full max-w-sm rounded-t-3xl sm:rounded-2xl shadow-2xl overflow-hidden border ${
              isLight
                ? 'bg-white border-slate-200 text-slate-900'
                : 'bg-[#171717] border-white/[0.08] text-[#F5F5F0]'
            }`}
          >
            <div
              className={`w-10 h-1 rounded-full mx-auto mt-3 sm:hidden ${
                isLight ? 'bg-slate-200' : 'bg-white/20'
              }`}
            />
            <div
              className={`px-5 py-4 border-b flex items-center justify-between ${
                isLight ? 'border-slate-200' : 'border-[#F5F5F0]/14'
              }`}
            >
              <div className="flex items-center gap-2">
                <Smartphone
                  className={`w-4 h-4 ${isLight ? 'text-[#A31C1B]' : 'text-[#FCA5A5]'}`}
                />
                <h3
                  id="pwa-install-guide-title"
                  className={`text-sm font-bold ${isLight ? 'text-slate-900' : 'text-[#F5F5F0]'}`}
                >
                  {isIOS ? 'Install on iPhone / iPad' : 'Install Tulsi Greens App'}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setGuideOpen(false)}
                aria-label="Close install instructions"
                className={`min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl ${
                  isLight
                    ? 'text-slate-500 hover:bg-slate-100 hover:text-slate-900'
                    : 'text-[#9CA3AF] hover:bg-white/[0.06] hover:text-[#F5F5F0]'
                }`}
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4">
              {isIOS ? (
                <ol className={`space-y-3 text-xs ${isLight ? 'text-slate-600' : 'text-[#9CA3AF]'}`}>
                  <li className="flex items-start gap-3">
                    <div
                      className={`w-8 h-8 rounded-xl border flex items-center justify-center shrink-0 ${
                        isLight
                          ? 'bg-emerald-50 border-emerald-200 text-[#15803D]'
                          : 'bg-[#0D261B] border-[#4D7C3E]/35 text-[#86EFAC]'
                      }`}
                    >
                      <Share className="w-4 h-4" />
                    </div>
                    <div>
                      <p className={`font-semibold ${isLight ? 'text-slate-900' : 'text-[#F5F5F0]'}`}>
                        1. Tap Share in Safari
                      </p>
                      <p className="mt-0.5">
                        Tap the Share icon at the bottom of your Safari browser bar.
                      </p>
                    </div>
                  </li>
                  <li className="flex items-start gap-3">
                    <div
                      className={`w-8 h-8 rounded-xl border flex items-center justify-center shrink-0 ${
                        isLight
                          ? 'bg-emerald-50 border-emerald-200 text-[#15803D]'
                          : 'bg-[#0D261B] border-[#4D7C3E]/35 text-[#86EFAC]'
                      }`}
                    >
                      <PlusSquare className="w-4 h-4" />
                    </div>
                    <div>
                      <p className={`font-semibold ${isLight ? 'text-slate-900' : 'text-[#F5F5F0]'}`}>
                        2. Add to Home Screen
                      </p>
                      <p className="mt-0.5">
                        Scroll down and tap{' '}
                        <strong className={isLight ? 'text-slate-900' : 'text-[#F5F5F0]'}>
                          Add to Home Screen
                        </strong>
                        , then tap{' '}
                        <strong className={isLight ? 'text-slate-900' : 'text-[#F5F5F0]'}>
                          Add
                        </strong>
                        .
                      </p>
                    </div>
                  </li>
                </ol>
              ) : (
                <div
                  className={`space-y-2.5 text-xs leading-relaxed ${
                    isLight ? 'text-slate-600' : 'text-[#9CA3AF]'
                  }`}
                >
                  <p>
                    Open your browser menu (or click the{' '}
                    <strong className={isLight ? 'text-slate-900' : 'text-[#F5F5F0]'}>Install</strong>{' '}
                    icon in the address bar) and select{' '}
                    <strong className={isLight ? 'text-slate-900' : 'text-[#F5F5F0]'}>
                      Install Tulsi Greens
                    </strong>{' '}
                    or{' '}
                    <strong className={isLight ? 'text-slate-900' : 'text-[#F5F5F0]'}>
                      Add to Home Screen
                    </strong>
                    .
                  </p>
                  <p>
                    Once installed, Tulsi Greens launches full-screen directly to your Login screen.
                  </p>
                </div>
              )}

              <button
                type="button"
                onClick={() => setGuideOpen(false)}
                className="w-full min-h-[44px] rounded-xl bg-[#A31C1B] hover:bg-[#B92423] text-white text-xs font-semibold transition-colors"
              >
                Got It
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
