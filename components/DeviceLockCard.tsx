'use client';

import React from 'react';
import { ShieldAlert, Smartphone, CheckCircle2, Send, Loader2 } from 'lucide-react';
import { getReadableDeviceLabel } from '@/lib/device';

export interface DeviceLockState {
  userId: string;
  fullName: string;
  phone?: string | null;
  email?: string | null;
  currentDeviceLabel: string;
  pendingRequestId: string | null;
  message: string;
}

interface DeviceLockCardProps {
  deviceLock: DeviceLockState;
  sending: boolean;
  onSendRequest: () => void;
}

export default function DeviceLockCard({
  deviceLock,
  sending,
  onSendRequest,
}: DeviceLockCardProps) {
  const newDeviceLabel = getReadableDeviceLabel();
  const requestSubmitted = Boolean(deviceLock.pendingRequestId);

  return (
    <div
      role="alert"
      className="p-4 rounded-xl bg-[#A31C1B]/12 border border-[#A31C1B]/40 space-y-3 text-xs text-[#F5F5F0]"
    >
      <div className="flex items-start gap-2.5">
        <div className="w-8 h-8 rounded-lg bg-[#A31C1B]/25 text-[#FCA5A5] flex items-center justify-center shrink-0">
          <ShieldAlert className="w-4 h-4" />
        </div>
        <div className="space-y-1 min-w-0">
          <p className="font-bold text-[#F5F5F0] text-sm">
            Device Changed — Admin Approval Required
          </p>
          <p className="text-[#D1D5DB] leading-relaxed">
            {deviceLock.message ||
              'Your device has changed. Admin approval is required to log in on this new device.'}
          </p>
        </div>
      </div>

      <div className="rounded-lg bg-[#06110C]/80 border border-white/[0.08] px-3 py-2.5 space-y-1.5 text-[11px] text-[#9CA3AF]">
        <p className="flex items-center justify-between gap-2">
          <span className="text-[#9CA3AF]">Account</span>
          <span className="font-semibold text-[#F5F5F0] truncate">{deviceLock.fullName}</span>
        </p>
        <p className="flex items-center justify-between gap-2">
          <span className="text-[#9CA3AF]">Registered Device</span>
          <span className="font-medium text-[#D1D5DB] truncate">
            {deviceLock.currentDeviceLabel}
          </span>
        </p>
        <p className="flex items-center justify-between gap-2">
          <span className="text-[#9CA3AF]">New Device</span>
          <span className="inline-flex items-center gap-1 font-medium text-[#86EFAC] truncate">
            <Smartphone className="w-3 h-3 shrink-0" />
            <span>{newDeviceLabel}</span>
          </span>
        </p>
      </div>

      {requestSubmitted ? (
        <div
          role="status"
          className="flex items-start gap-2 px-3 py-2.5 rounded-lg bg-[#0D261B] border border-[#4D7C3E]/40 text-[#86EFAC] font-medium leading-relaxed"
        >
          <CheckCircle2 className="w-4 h-4 shrink-0 text-[#4D7C3E] mt-0.5" />
          <span>
            Pending device request recorded for Admin approval. Once approved in the Admin
            panel, you can sign in on this device.
          </span>
        </div>
      ) : (
        <button
          type="button"
          disabled={sending || requestSubmitted}
          onClick={onSendRequest}
          className="w-full min-h-[42px] inline-flex items-center justify-center gap-2 px-3.5 py-2 rounded-lg bg-[#A31C1B] hover:bg-[#B92423] disabled:bg-neutral-700 text-[#F5F5F0] text-xs font-semibold transition-colors"
        >
          {sending ? (
            <>
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
              <span>Sending Request...</span>
            </>
          ) : (
            <>
              <Send className="w-3.5 h-3.5" />
              <span>Send Request to Admin</span>
            </>
          )}
        </button>
      )}
    </div>
  );
}
