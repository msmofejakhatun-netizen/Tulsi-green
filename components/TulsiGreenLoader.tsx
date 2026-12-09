'use client';

import React from 'react';
import { motion, useReducedMotion } from 'motion/react';

interface TulsiGreenLoaderProps {
  message?: string;
  fullScreen?: boolean;
}

export default function TulsiGreenLoader({
  message = 'Loading Tulsi Greens...',
  fullScreen = true,
}: TulsiGreenLoaderProps) {
  const prefersReducedMotion = useReducedMotion();

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.25, ease: [0.16, 1, 0.3, 1] }}
      role="status"
      aria-live="polite"
      className={
        fullScreen
          ? 'min-h-screen bg-[#06110C] flex flex-col items-center justify-center p-6'
          : 'py-12 flex flex-col items-center justify-center p-6'
      }
    >
      <div className="relative flex items-center justify-center w-20 h-20 mb-4">
        {/* Soft forest aura ring */}
        <motion.div
          aria-hidden="true"
          animate={
            prefersReducedMotion
              ? undefined
              : { scale: [1, 1.12, 1], opacity: [0.3, 0.65, 0.3] }
          }
          transition={{ duration: 2.2, repeat: Infinity, ease: 'easeInOut' }}
          className="absolute inset-0 rounded-full bg-[#4D7C3E]/20"
        />

        {/* Rotating botanical shimmer arc */}
        <motion.div
          aria-hidden="true"
          animate={prefersReducedMotion ? undefined : { rotate: 360 }}
          transition={{ duration: 1.6, repeat: Infinity, ease: 'linear' }}
          className="absolute inset-1 rounded-full border-2 border-white/[0.1] border-t-[#4D7C3E] border-r-[#A31C1B]"
        />

        {/* Center Twin-Leaf Emblem */}
        <motion.div
          animate={
            prefersReducedMotion
              ? undefined
              : { scale: [1, 1.06, 1] }
          }
          transition={{ duration: 1.8, repeat: Infinity, ease: 'easeInOut' }}
          className="relative w-12 h-12 rounded-2xl bg-[#F5F5F0] border border-white/15 flex items-center justify-center shadow-lg p-2"
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src="/tulsi-leaf-mark.png"
            alt="Tulsi Greens"
            className="w-full h-full object-contain"
          />
        </motion.div>
      </div>

      <div className="inline-flex items-center justify-center rounded-xl bg-[#F5F5F0] px-3.5 py-1.5 shadow-md">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src="/assets/aistudio/1000392896-removebg-preview_e41dcb37.png"
          alt="Tulsi Greens"
          className="h-8 w-auto object-contain"
        />
      </div>
      <p className="text-xs font-medium text-[#9CA3AF] mt-2.5">
        {message}
      </p>
    </motion.div>
  );
}
