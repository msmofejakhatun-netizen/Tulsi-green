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
      className="p-4 rounded-xl bg-amber-50 border border-amber-200 space-y-3 text-xs text-amber-950"
    >
      <div className="flex items-start gap-2.5">
        <div className="w-8 h-8 rounded-lg bg-amber-100 text-amber-800 flex items-center justify-center shrink-0">
          <ShieldAlert className="w-4 h-4" />
        </div>
        <div className="space-y-1 min-w-0">
          <p className="font-bold text-amber-950 text-sm">
            Device Changed — Admin Approval Required
          </p>
          <p className="text-amber-900 leading-relaxed">
            {deviceLock.message ||
              'Your device has changed. Admin approval is required to log in on this new device.'}
          </p>
        </div>
      </div>

      <div className="rounded-lg bg-white/85 border border-amber-200/80 px-3 py-2.5 space-y-1.5 text-[11px] text-slate-700">
        <p className="flex items-center justify-between gap-2">
          <span className="text-slate-500">Account</span>
          <span className="font-semibold text-slate-900 truncate">{deviceLock.fullName}</span>
        </p>
        <p className="flex items-center justify-between gap-2">
          <span className="text-slate-500">Registered Device</span>
          <span className="font-medium text-slate-800 truncate">
            {deviceLock.currentDeviceLabel}
          </span>
        </p>
        <p className="flex items-center justify-between gap-2">
          <span className="text-slate-500">New Device</span>
          <span className="inline-flex items-center gap-1 font-medium text-[#0F5132] truncate">
            <Smartphone className="w-3 h-3 shrink-0" />
            <span>{newDeviceLabel}</span>
          </span>
        </p>
      </div>

      {requestSubmitted ? (
        <div
          role="status"
          className="flex items-start gap-2 px-3 py-2.5 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 font-medium leading-relaxed"
        >
          <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600 mt-0.5" />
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
          className="w-full min-h-[42px] inline-flex items-center justify-center gap-2 px-3.5 py-2 rounded-lg bg-[#0F5132] hover:bg-[#15803D] disabled:bg-slate-400 text-white text-xs font-semibold transition-colors"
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
