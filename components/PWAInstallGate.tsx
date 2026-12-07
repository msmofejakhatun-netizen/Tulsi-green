'use client';

import React, { useState } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import {
  Leaf,
  Download,
  Share,
  PlusSquare,
  X,
  CheckCircle2,
  Smartphone,
  Loader2,
  ArrowRight,
} from 'lucide-react';
import { usePWAInstall } from '@/hooks/usePWAInstall';

interface PWAInstallGateProps {
  onContinueWeb: () => void;
}

export default function PWAInstallGate({ onContinueWeb }: PWAInstallGateProps) {
  const prefersReducedMotion = useReducedMotion();
  const { isInstallable, isStandalone, installState, isIOS, install, openApp } = usePWAInstall();

  const [guideOpen, setGuideOpen] = useState(false);

  // Never show install gate when already running inside standalone PWA
  if (isStandalone) return null;

  const handleInstallClick = async () => {
    if (installState === 'installing') return;
    if (installState === 'installed') {
      handleOpenInstalledApp();
      return;
    }

    if (isInstallable) {
      await install();
      return;
    }

    // iOS Safari or browser without native beforeinstallprompt: open local 2-step guide
    setGuideOpen(true);
  };

  const handleOpenInstalledApp = () => {
    try {
      window.sessionStorage.setItem('tg_continue_web', '1');
    } catch {
      // Ignore storage restrictions
    }
    openApp();
  };

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col items-center justify-center p-5">
      <motion.div
        initial={prefersReducedMotion ? { opacity: 1 } : { opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.25, ease: [0.16, 1, 0.3, 1] }}
        className="w-full max-w-sm bg-white border border-slate-200 rounded-3xl shadow-sm p-7 sm:p-8 text-center space-y-7"
      >
        {/* Brand Emblem & Title */}
        <div className="space-y-3.5">
          <div className="w-20 h-20 rounded-2xl bg-[#0F5132] text-emerald-100 flex items-center justify-center mx-auto shadow-md shadow-emerald-950/15 ring-4 ring-emerald-50">
            <Leaf className="w-10 h-10 stroke-[2]" />
          </div>
          <div className="space-y-1">
            <h1 className="text-2xl font-bold text-slate-900 tracking-tight">Tulsi Green</h1>
            <p className="text-sm text-slate-500">Smart Workforce Attendance &amp; Payroll</p>
          </div>
        </div>

        {/* Install State Machine CTA: idle -> installing -> installed */}
        <div className="space-y-3.5">
          {installState === 'installing' ? (
            <button
              type="button"
              disabled
              className="w-full min-h-[52px] px-5 py-3.5 rounded-2xl bg-[#0F5132]/85 text-white text-sm font-semibold inline-flex items-center justify-center gap-2.5 shadow-sm opacity-90 cursor-not-allowed whitespace-nowrap"
            >
              <Loader2 className="w-4 h-4 animate-spin shrink-0" />
              <span>Installing...</span>
            </button>
          ) : installState === 'installed' ? (
            <div className="space-y-3">
              <div className="px-4 py-2.5 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-semibold inline-flex items-center justify-center gap-2 w-full">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                <span>App installed successfully</span>
              </div>
              <button
                type="button"
                onClick={handleOpenInstalledApp}
                className="w-full min-h-[52px] px-5 py-3.5 rounded-2xl bg-[#0F5132] hover:bg-[#15803D] active:scale-[0.99] text-white text-sm font-semibold inline-flex items-center justify-center gap-2 shadow-sm transition-all whitespace-nowrap"
              >
                <span>Open App</span>
                <ArrowRight className="w-4 h-4 shrink-0" />
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={handleInstallClick}
              className="w-full min-h-[52px] px-5 py-3.5 rounded-2xl bg-[#0F5132] hover:bg-[#15803D] active:scale-[0.99] text-white text-sm font-semibold inline-flex items-center justify-center gap-2.5 shadow-sm transition-all whitespace-nowrap"
            >
              <Download className="w-4 h-4 shrink-0" />
              <span>Install App</span>
            </button>
          )}

          {installState !== 'installed' && (
            <div>
              <button
                type="button"
                onClick={onContinueWeb}
                className="min-h-[40px] px-3 py-1.5 text-xs font-medium text-slate-500 hover:text-slate-800 hover:underline underline-offset-4 transition-colors"
              >
                Continue with Web
              </button>
            </div>
          )}
        </div>
      </motion.div>

      {/* Visual 2-Step iOS / Browser Install Sheet */}
      {guideOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-900/55 backdrop-blur-sm sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="install-sheet-title"
        >
          <div className="bg-white w-full max-w-sm rounded-t-3xl sm:rounded-2xl border border-slate-200 shadow-xl overflow-hidden">
            <div className="w-10 h-1 bg-slate-200 rounded-full mx-auto mt-3 sm:hidden" />

            <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Smartphone className="w-4 h-4 text-[#0F5132]" />
                <h2 id="install-sheet-title" className="text-sm font-bold text-slate-900">
                  {isIOS ? 'Install Tulsi Green on iOS' : 'Install Tulsi Green App'}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setGuideOpen(false)}
                aria-label="Close install instructions"
                className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-5">
              {isIOS ? (
                <ol className="space-y-4 text-xs text-slate-600">
                  <li className="flex items-start gap-3">
                    <div className="w-9 h-9 rounded-xl bg-emerald-50 text-[#0F5132] flex items-center justify-center shrink-0">
                      <Share className="w-4 h-4" />
                    </div>
                    <div>
                      <p className="text-sm font-semibold text-slate-900">Step 1: Tap Share</p>
                      <p className="mt-0.5 leading-relaxed">
                        Tap the <strong>Share</strong> icon in your Safari toolbar at the bottom of
                        the screen.
                      </p>
                    </div>
                  </li>
                  <li className="flex items-start gap-3">
                    <div className="w-9 h-9 rounded-xl bg-emerald-50 text-[#0F5132] flex items-center justify-center shrink-0">
                      <PlusSquare className="w-4 h-4" />
                    </div>
                    <div>
                      <p className="text-sm font-semibold text-slate-900">
                        Step 2: Add to Home Screen
                      </p>
                      <p className="mt-0.5 leading-relaxed">
                        Scroll down, tap <strong>Add to Home Screen</strong>, and tap{' '}
                        <strong>Add</strong> in the top-right corner.
                      </p>
                    </div>
                  </li>
                </ol>
              ) : (
                <ol className="space-y-4 text-xs text-slate-600">
                  <li className="flex items-start gap-3">
                    <div className="w-9 h-9 rounded-xl bg-emerald-50 text-[#0F5132] flex items-center justify-center shrink-0">
                      <Download className="w-4 h-4" />
                    </div>
                    <div>
                      <p className="text-sm font-semibold text-slate-900">
                        Step 1: Open Browser Menu
                      </p>
                      <p className="mt-0.5 leading-relaxed">
                        Tap the browser menu icon or the <strong>Install</strong> button in the
                        address bar.
                      </p>
                    </div>
                  </li>
                  <li className="flex items-start gap-3">
                    <div className="w-9 h-9 rounded-xl bg-emerald-50 text-[#0F5132] flex items-center justify-center shrink-0">
                      <PlusSquare className="w-4 h-4" />
                    </div>
                    <div>
                      <p className="text-sm font-semibold text-slate-900">
                        Step 2: Install Tulsi Green
                      </p>
                      <p className="mt-0.5 leading-relaxed">
                        Select <strong>Install App</strong> or <strong>Add to Home Screen</strong>{' '}
                        for one-tap fullscreen access.
                      </p>
                    </div>
                  </li>
                </ol>
              )}

              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => setGuideOpen(false)}
                  className="flex-1 min-h-[44px] rounded-xl border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition-colors"
                >
                  Close
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setGuideOpen(false);
                    onContinueWeb();
                  }}
                  className="flex-1 min-h-[44px] rounded-xl bg-[#0F5132] hover:bg-[#15803D] text-white text-xs font-semibold transition-colors"
                >
                  Continue with Web
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
