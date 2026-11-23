'use client';

import React, { useState } from 'react';
import { Download, Share, PlusSquare, X, Smartphone } from 'lucide-react';
import { usePWAInstall } from '@/hooks/usePWAInstall';

interface PWAInstallButtonProps {
  variant?: 'compact' | 'full';
}

export default function PWAInstallButton({ variant = 'compact' }: PWAInstallButtonProps) {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [guideOpen, setGuideOpen] = useState(false);

  if (isInstalled) return null;

  const handleClick = async () => {
    if (isInstallable) {
      await install();
      return;
    }
    setGuideOpen(true);
  };

  return (
    <>
      {variant === 'full' ? (
        <button
          type="button"
          onClick={handleClick}
          className="w-full min-h-[48px] px-4 py-3 rounded-2xl bg-[#ECFDF5] border border-emerald-200 text-[#0F5132] hover:bg-emerald-100/70 text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors"
        >
          <Download className="w-4 h-4" />
          <span>Install Tulsi Green App</span>
        </button>
      ) : (
        <button
          type="button"
          onClick={handleClick}
          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#0F5132] hover:bg-[#15803D] text-white text-xs font-semibold transition-colors whitespace-nowrap shrink-0"
        >
          <Download className="w-3.5 h-3.5" />
          <span>Install App</span>
        </button>
      )}

      {guideOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-900/55 backdrop-blur-sm sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="pwa-install-guide-title"
        >
          <div className="bg-white w-full max-w-sm rounded-t-3xl sm:rounded-2xl border border-slate-200 shadow-xl overflow-hidden">
            <div className="w-10 h-1 bg-slate-200 rounded-full mx-auto mt-3 sm:hidden" />
            <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Smartphone className="w-4 h-4 text-[#0F5132]" />
                <h3 id="pwa-install-guide-title" className="text-sm font-bold text-slate-900">
                  {isIOS ? 'Install on iPhone / iPad' : 'Install Tulsi Green App'}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setGuideOpen(false)}
                aria-label="Close install instructions"
                className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4">
              {isIOS ? (
                <ol className="space-y-3 text-xs text-slate-700">
                  <li className="flex items-start gap-3">
                    <div className="w-8 h-8 rounded-xl bg-emerald-50 text-[#0F5132] flex items-center justify-center shrink-0">
                      <Share className="w-4 h-4" />
                    </div>
                    <div>
                      <p className="font-semibold text-slate-900">1. Tap Share in Safari</p>
                      <p className="text-slate-500 mt-0.5">
                        Tap the Share icon at the bottom of your Safari browser bar.
                      </p>
                    </div>
                  </li>
                  <li className="flex items-start gap-3">
                    <div className="w-8 h-8 rounded-xl bg-emerald-50 text-[#0F5132] flex items-center justify-center shrink-0">
                      <PlusSquare className="w-4 h-4" />
                    </div>
                    <div>
                      <p className="font-semibold text-slate-900">2. Add to Home Screen</p>
                      <p className="text-slate-500 mt-0.5">
                        Scroll down and tap <strong>Add to Home Screen</strong>, then tap{' '}
                        <strong>Add</strong>.
                      </p>
                    </div>
                  </li>
                </ol>
              ) : (
                <div className="space-y-2.5 text-xs text-slate-600 leading-relaxed">
                  <p>
                    Open your browser menu (or click the <strong>Install</strong> icon in the
                    address bar) and select <strong>Install Tulsi Green</strong> or{' '}
                    <strong>Add to Home Screen</strong>.
                  </p>
                  <p className="text-slate-500">
                    Once installed, Tulsi Green launches full-screen directly to your Login screen.
                  </p>
                </div>
              )}

              <button
                type="button"
                onClick={() => setGuideOpen(false)}
                className="w-full min-h-[44px] rounded-xl bg-[#0F5132] hover:bg-[#15803D] text-white text-xs font-semibold transition-colors"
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
