'use client';

import React, { useState } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import {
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
      openApp();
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
    openApp();
  };

  return (
    <div className="min-h-screen bg-[#06110C] flex flex-col items-center justify-center p-5 relative overflow-hidden">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-24 -left-20 w-72 h-72 rounded-full bg-[#4D7C3E]/15 blur-3xl"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -bottom-24 -right-20 w-72 h-72 rounded-full bg-[#A31C1B]/12 blur-3xl"
      />

      <motion.div
        initial={prefersReducedMotion ? { opacity: 1 } : { opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.25, ease: [0.16, 1, 0.3, 1] }}
        className="relative w-full max-w-sm bg-[#171717] border border-white/[0.08] rounded-3xl shadow-[0_16px_48px_rgba(0,0,0,0.55)] p-7 sm:p-8 text-center space-y-7"
      >
        {/* Brand Logo & Subtitle */}
        <div className="space-y-3.5">
          <div className="inline-flex items-center justify-center rounded-2xl bg-[#F5F5F0] px-4 py-2.5 shadow-md ring-1 ring-white/15">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/assets/aistudio/1000392896-removebg-preview_e41dcb37.png"
              alt="Tulsi Greens"
              className="h-12 sm:h-14 w-auto object-contain"
            />
          </div>
          <div className="space-y-1">
            <h1 className="font-serif text-lg font-semibold text-[#F5F5F0]">
              Tulsi Greens
            </h1>
            <p className="text-xs text-[#9CA3AF]">Smart Workforce Attendance &amp; Payroll</p>
          </div>
        </div>

        {/* Install State Machine CTA: idle -> installing -> installed */}
        <div className="space-y-3.5">
          {installState === 'installing' ? (
            <button
              type="button"
              disabled
              className="w-full min-h-[52px] px-5 py-3.5 rounded-2xl bg-[#A31C1B]/80 text-[#F5F5F0] text-sm font-semibold inline-flex items-center justify-center gap-2.5 shadow-sm opacity-90 cursor-not-allowed whitespace-nowrap"
            >
              <Loader2 className="w-4 h-4 animate-spin shrink-0" />
              <span>Installing...</span>
            </button>
          ) : installState === 'installed' ? (
            <div className="space-y-3">
              <div className="px-4 py-2.5 rounded-2xl bg-[#0D261B] border border-[#4D7C3E]/45 text-[#86EFAC] text-xs font-semibold inline-flex items-center justify-center gap-2 w-full">
                <CheckCircle2 className="w-4 h-4 text-[#4D7C3E] shrink-0" />
                <span>App installed successfully</span>
              </div>
              <button
                type="button"
                onClick={handleOpenInstalledApp}
                className="w-full min-h-[52px] px-5 py-3.5 rounded-2xl bg-[#A31C1B] hover:bg-[#B92423] active:scale-[0.99] text-[#F5F5F0] text-sm font-semibold inline-flex items-center justify-center gap-2 shadow-md transition-all whitespace-nowrap"
              >
                <span>Open App</span>
                <ArrowRight className="w-4 h-4 shrink-0" />
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={handleInstallClick}
              className="w-full min-h-[52px] px-5 py-3.5 rounded-2xl bg-[#A31C1B] hover:bg-[#B92423] active:scale-[0.99] text-[#F5F5F0] text-sm font-semibold inline-flex items-center justify-center gap-2.5 shadow-md transition-all whitespace-nowrap"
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
                className="min-h-[40px] px-3 py-1.5 text-xs font-medium text-[#9CA3AF] hover:text-[#F5F5F0] hover:underline underline-offset-4 transition-colors"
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
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/75 backdrop-blur-sm sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="install-sheet-title"
        >
          <div className="bg-[#171717] w-full max-w-sm rounded-t-3xl sm:rounded-2xl border border-white/[0.08] shadow-2xl overflow-hidden">
            <div className="w-10 h-1 bg-white/20 rounded-full mx-auto mt-3 sm:hidden" />

            <div className="px-5 py-4 border-b border-[#F5F5F0]/14 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Smartphone className="w-4 h-4 text-[#FCA5A5]" />
                <h2 id="install-sheet-title" className="text-sm font-bold text-[#F5F5F0]">
                  {isIOS ? 'Install Tulsi Greens on iOS' : 'Install Tulsi Greens App'}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setGuideOpen(false)}
                aria-label="Close install instructions"
                className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl text-[#9CA3AF] hover:bg-white/[0.06] hover:text-[#F5F5F0]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-5">
              {isIOS ? (
                <ol className="space-y-4 text-xs text-[#9CA3AF]">
                  <li className="flex items-start gap-3">
                    <div className="w-9 h-9 rounded-xl bg-[#0D261B] border border-[#4D7C3E]/35 text-[#86EFAC] flex items-center justify-center shrink-0">
                      <Share className="w-4 h-4" />
                    </div>
                    <div>
                      <p className="text-sm font-semibold text-[#F5F5F0]">Step 1: Tap Share</p>
                      <p className="mt-0.5 leading-relaxed">
                        Tap the <strong className="text-[#F5F5F0]">Share</strong> icon in your Safari toolbar at the bottom of
                        the screen.
                      </p>
                    </div>
                  </li>
                  <li className="flex items-start gap-3">
                    <div className="w-9 h-9 rounded-xl bg-[#0D261B] border border-[#4D7C3E]/35 text-[#86EFAC] flex items-center justify-center shrink-0">
                      <PlusSquare className="w-4 h-4" />
                    </div>
                    <div>
                      <p className="text-sm font-semibold text-[#F5F5F0]">
                        Step 2: Add to Home Screen
                      </p>
                      <p className="mt-0.5 leading-relaxed">
                        Scroll down, tap <strong className="text-[#F5F5F0]">Add to Home Screen</strong>, and tap{' '}
                        <strong className="text-[#F5F5F0]">Add</strong> in the top-right corner.
                      </p>
                    </div>
                  </li>
                </ol>
              ) : (
                <ol className="space-y-4 text-xs text-[#9CA3AF]">
                  <li className="flex items-start gap-3">
                    <div className="w-9 h-9 rounded-xl bg-[#0D261B] border border-[#4D7C3E]/35 text-[#86EFAC] flex items-center justify-center shrink-0">
                      <Download className="w-4 h-4" />
                    </div>
                    <div>
                      <p className="text-sm font-semibold text-[#F5F5F0]">
                        Step 1: Open Browser Menu
                      </p>
                      <p className="mt-0.5 leading-relaxed">
                        Tap the browser menu icon or the <strong className="text-[#F5F5F0]">Install</strong> button in the
                        address bar.
                      </p>
                    </div>
                  </li>
                  <li className="flex items-start gap-3">
                    <div className="w-9 h-9 rounded-xl bg-[#0D261B] border border-[#4D7C3E]/35 text-[#86EFAC] flex items-center justify-center shrink-0">
                      <PlusSquare className="w-4 h-4" />
                    </div>
                    <div>
                      <p className="text-sm font-semibold text-[#F5F5F0]">
                        Step 2: Install Tulsi Greens
                      </p>
                      <p className="mt-0.5 leading-relaxed">
                        Select <strong className="text-[#F5F5F0]">Install App</strong> or <strong className="text-[#F5F5F0]">Add to Home Screen</strong>{' '}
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
                  className="flex-1 min-h-[44px] rounded-xl border border-[#F5F5F0]/14 text-xs font-semibold text-[#F5F5F0] hover:bg-white/[0.06] transition-colors"
                >
                  Close
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setGuideOpen(false);
                    onContinueWeb();
                  }}
                  className="flex-1 min-h-[44px] rounded-xl bg-[#A31C1B] hover:bg-[#B92423] text-[#F5F5F0] text-xs font-semibold transition-colors"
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
