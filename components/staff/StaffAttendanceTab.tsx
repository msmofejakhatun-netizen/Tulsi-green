'use client';

import React, { useState } from 'react';
import {
  RefreshCw,
  Clock,
  MapPin,
  Camera,
  ExternalLink,
  X,
  CalendarDays,
} from 'lucide-react';
import { calculateWorkedHours } from '@/lib/payroll';
import { getGoogleMapsUrl } from '@/lib/geo';
import { formatReadableDate } from '@/lib/staff-helpers';
import type { AttendanceLog } from '@/types/database';

interface StaffAttendanceTabProps {
  logs: AttendanceLog[];
  loading: boolean;
  refreshing: boolean;
  onRefresh: () => void;
}

export default function StaffAttendanceTab({
  logs,
  loading,
  refreshing,
  onRefresh,
}: StaffAttendanceTabProps) {
  const [previewSelfie, setPreviewSelfie] = useState<{
    url: string;
    label: string;
  } | null>(null);

  const now = new Date();
  const currentMonthPrefix = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  const thisMonthLogs = logs.filter((l) => l.date.startsWith(currentMonthPrefix));

  const presentCount = thisMonthLogs.filter(
    (l) => l.status === 'present' && l.approval_status !== 'rejected'
  ).length;
  const lateOrHalfCount = thisMonthLogs.filter(
    (l) => (l.status === 'late' || l.status === 'half_day') && l.approval_status !== 'rejected'
  ).length;
  const totalHoursMonth = Number(
    thisMonthLogs
      .reduce((acc, l) => acc + calculateWorkedHours(l.punch_in_time, l.punch_out_time), 0)
      .toFixed(1)
  );

  return (
    <div className="space-y-4">
      {/* Sticky Top App Bar */}
      <header className="sticky top-0 z-20 bg-white/95 backdrop-blur-md border-b border-slate-200 px-4 h-14 flex items-center justify-between">
        <div>
          <h1 className="text-base font-bold text-slate-900">Attendance</h1>
          <p className="text-[11px] text-slate-500">Live punch history, selfies &amp; GPS</p>
        </div>
        <button
          type="button"
          onClick={onRefresh}
          disabled={refreshing}
          aria-label="Refresh attendance logs"
          className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl text-slate-600 hover:bg-slate-100 transition-colors"
        >
          <RefreshCw className={`w-4 h-4 ${refreshing ? 'animate-spin' : ''}`} />
        </button>
      </header>

      <div className="px-4 space-y-4">
        {/* Monthly Summary Strip */}
        <section className="bg-white border border-slate-200/90 rounded-2xl p-4 grid grid-cols-3 divide-x divide-slate-100">
          <div className="text-center pr-2">
            <p className="text-xl font-bold font-mono tabular-nums text-[#0F5132]">
              {presentCount}
            </p>
            <p className="text-[11px] font-medium text-slate-500 mt-0.5">Present (Mo)</p>
          </div>
          <div className="text-center px-2">
            <p className="text-xl font-bold font-mono tabular-nums text-amber-700">
              {lateOrHalfCount}
            </p>
            <p className="text-[11px] font-medium text-slate-500 mt-0.5">Late / Half</p>
          </div>
          <div className="text-center pl-2">
            <p className="text-xl font-bold font-mono tabular-nums text-slate-900">
              {totalHoursMonth}h
            </p>
            <p className="text-[11px] font-medium text-slate-500 mt-0.5">Logged Hrs</p>
          </div>
        </section>

        {/* Attendance Logs Feed */}
        <section className="space-y-3">
          <div className="flex items-center justify-between px-1">
            <h2 className="text-sm font-bold text-slate-900">Recent Logs</h2>
            <span className="text-xs font-mono tabular-nums text-slate-500">
              {logs.length} records
            </span>
          </div>

          {loading ? (
            <div className="space-y-3">
              {[1, 2, 3].map((idx) => (
                <div key={idx} className="h-24 bg-white border border-slate-200 rounded-2xl animate-pulse" />
              ))}
            </div>
          ) : logs.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-2xl p-8 text-center space-y-2">
              <Clock className="w-8 h-8 text-slate-300 mx-auto" />
              <p className="text-sm font-semibold text-slate-800">No attendance logs yet</p>
              <p className="text-xs text-slate-500">
                Clock in from the Home screen to record your first verified attendance entry.
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {logs.map((log) => {
                const hrs = calculateWorkedHours(log.punch_in_time, log.punch_out_time);
                const statusColor =
                  log.status === 'present'
                    ? 'text-emerald-700'
                    : log.status === 'late' || log.status === 'half_day'
                      ? 'text-amber-700'
                      : 'text-red-600';
                const approvalColor =
                  log.approval_status === 'approved'
                    ? 'text-emerald-700'
                    : log.approval_status === 'rejected'
                      ? 'text-red-600'
                      : 'text-amber-700';

                return (
                  <article
                    key={log.id}
                    className="bg-white border border-slate-200/90 rounded-2xl p-4 space-y-3"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
                          <CalendarDays className="w-3.5 h-3.5 text-[#15803D]" />
                          <span>{formatReadableDate(log.date)}</span>
                        </p>
                        <p className="text-xs text-slate-500 mt-0.5">
                          {log.branches?.name || 'Assigned Branch'}
                        </p>
                      </div>
                      <div className="text-right text-xs">
                        <p className={`font-semibold capitalize ${statusColor}`}>
                          {log.status.replace('_', ' ')}
                        </p>
                        <p className={`text-[11px] font-medium capitalize mt-0.5 ${approvalColor}`}>
                          {log.approval_status}
                        </p>
                      </div>
                    </div>

                    <div className="grid grid-cols-3 gap-2 pt-2.5 border-t border-slate-100 text-xs">
                      <div>
                        <p className="text-[11px] text-slate-400">Clock In</p>
                        <p className="font-mono tabular-nums font-semibold text-slate-900 mt-0.5">
                          {log.punch_in_time
                            ? new Date(log.punch_in_time).toLocaleTimeString('en-IN', {
                                hour: '2-digit',
                                minute: '2-digit',
                                hour12: true,
                              })
                            : '—'}
                        </p>
                      </div>
                      <div>
                        <p className="text-[11px] text-slate-400">Clock Out</p>
                        <p className="font-mono tabular-nums font-semibold text-slate-900 mt-0.5">
                          {log.punch_out_time
                            ? new Date(log.punch_out_time).toLocaleTimeString('en-IN', {
                                hour: '2-digit',
                                minute: '2-digit',
                                hour12: true,
                              })
                            : 'Active'}
                        </p>
                      </div>
                      <div className="text-right">
                        <p className="text-[11px] text-slate-400">Duration</p>
                        <p className="font-mono tabular-nums font-semibold text-[#0F5132] mt-0.5">
                          {hrs > 0 ? `${hrs}h` : '—'}
                        </p>
                      </div>
                    </div>

                    {(log.punch_in_selfie_url ||
                      log.punch_out_selfie_url ||
                      (log.punch_in_lat !== null && log.punch_in_lng !== null)) && (
                      <div className="flex flex-wrap items-center gap-2 pt-2.5 border-t border-slate-100">
                        {log.punch_in_selfie_url && (
                          <button
                            type="button"
                            onClick={() =>
                              setPreviewSelfie({
                                url: log.punch_in_selfie_url!,
                                label: `Clock-In Selfie · ${formatReadableDate(log.date)}`,
                              })
                            }
                            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-emerald-50 text-xs font-medium text-slate-700 hover:text-[#0F5132] transition-colors"
                          >
                            <Camera className="w-3.5 h-3.5" />
                            <span>In Selfie</span>
                          </button>
                        )}
                        {log.punch_out_selfie_url && (
                          <button
                            type="button"
                            onClick={() =>
                              setPreviewSelfie({
                                url: log.punch_out_selfie_url!,
                                label: `Clock-Out Selfie · ${formatReadableDate(log.date)}`,
                              })
                            }
                            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-emerald-50 text-xs font-medium text-slate-700 hover:text-[#0F5132] transition-colors"
                          >
                            <Camera className="w-3.5 h-3.5" />
                            <span>Out Selfie</span>
                          </button>
                        )}
                        {log.punch_in_lat !== null && log.punch_in_lng !== null && (
                          <a
                            href={getGoogleMapsUrl(log.punch_in_lat, log.punch_in_lng)}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-emerald-50 text-xs font-medium text-slate-700 hover:text-[#0F5132] transition-colors ml-auto"
                          >
                            <MapPin className="w-3.5 h-3.5" />
                            <span>GPS Map</span>
                            <ExternalLink className="w-3 h-3" />
                          </a>
                        )}
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
          )}
        </section>
      </div>

      {/* Selfie Preview Lightbox */}
      {previewSelfie && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/80 backdrop-blur-sm p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-white rounded-2xl overflow-hidden max-w-sm w-full shadow-2xl">
            <div className="px-4 py-3 border-b border-slate-100 flex items-center justify-between">
              <p className="text-xs font-semibold text-slate-900 truncate">{previewSelfie.label}</p>
              <button
                type="button"
                onClick={() => setPreviewSelfie(null)}
                aria-label="Close selfie preview"
                className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="bg-slate-950 aspect-[4/3] relative flex items-center justify-center">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={previewSelfie.url}
                alt={previewSelfie.label}
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover"
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
