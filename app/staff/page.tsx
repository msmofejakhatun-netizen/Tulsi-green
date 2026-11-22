'use client';

import React, { useEffect, useState, useCallback } from 'react';
import {
  LogOut,
  MapPin,
  Camera,
  Clock,
  CheckCircle2,
  AlertCircle,
  Loader2,
  FileText,
  CalendarDays,
  Navigation,
  Leaf,
} from 'lucide-react';
import AuthGuard from '@/components/AuthGuard';
import SelfieCameraModal from '@/components/SelfieCameraModal';
import SalarySlipModal, { type SalarySlipData } from '@/components/SalarySlipModal';
import TulsiGreenLoader from '@/components/TulsiGreenLoader';
import { supabase } from '@/lib/supabase';
import { calculateHaversineDistanceMeters, getCurrentBrowserPosition } from '@/lib/geo';
import {
  calculateWorkedHours,
  formatCurrency,
  formatMonthLabel,
  getTodayLocalDate,
} from '@/lib/payroll';
import type { AttendanceLog, PayrollRecord, UserProfile } from '@/types/database';

function StaffWorkspace({
  profile,
  signOut,
}: {
  profile: UserProfile;
  signOut: () => Promise<void>;
}) {
  const [now, setNow] = useState<Date>(() => new Date());
  const [activeTab, setActiveTab] = useState<'attendance' | 'slips'>('attendance');

  const [todayLog, setTodayLog] = useState<AttendanceLog | null>(null);
  const [recentLogs, setRecentLogs] = useState<AttendanceLog[]>([]);
  const [payrolls, setPayrolls] = useState<PayrollRecord[]>([]);
  const [loading, setLoading] = useState(true);

  const [busyAction, setBusyAction] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  // Camera modal state when selfie_only or both
  const [cameraModalState, setCameraModalState] = useState<{
    open: boolean;
    action: 'Punch In' | 'Punch Out';
    coords: { latitude: number; longitude: number } | null;
  }>({ open: false, action: 'Punch In', coords: null });

  const [activeSlip, setActiveSlip] = useState<SalarySlipData | null>(null);

  useEffect(() => {
    const interval = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(interval);
  }, []);

  const loadStaffData = useCallback(async () => {
    await Promise.resolve();
    setLoading(true);
    const today = getTodayLocalDate();
    try {
      const [logsRes, payrollsRes] = await Promise.all([
        supabase
          .from('attendance_logs')
          .select('*, branches(id, name)')
          .eq('user_id', profile.id)
          .order('date', { ascending: false })
          .limit(30),
        supabase
          .from('payrolls')
          .select('*')
          .eq('user_id', profile.id)
          .order('month_year', { ascending: false }),
      ]);

      if (logsRes.error) throw logsRes.error;
      if (payrollsRes.error) throw payrollsRes.error;

      const allLogs = (logsRes.data as AttendanceLog[]) ?? [];
      setRecentLogs(allLogs);
      setTodayLog(allLogs.find((l) => l.date === today) || null);
      setPayrolls((payrollsRes.data as PayrollRecord[]) ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load attendance records.');
    } finally {
      setLoading(false);
    }
  }, [profile.id]);

  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => {
      if (active) return loadStaffData();
    });
    return () => {
      active = false;
    };
  }, [loadStaffData]);

  const submitAttendanceRecord = async (
    action: 'Punch In' | 'Punch Out',
    coords: { latitude: number; longitude: number } | null,
    selfieUrl: string | null
  ) => {
    const today = getTodayLocalDate();
    const nowIso = new Date().toISOString();

    if (action === 'Punch In') {
      // Standard shift cutoff 09:30 AM local time for late marking
      const current = new Date();
      const isLate =
        current.getHours() > 9 || (current.getHours() === 9 && current.getMinutes() > 30);

      const { error: insertErr } = await supabase.from('attendance_logs').upsert(
        {
          user_id: profile.id,
          branch_id: profile.branch_id,
          date: today,
          punch_in_time: nowIso,
          punch_in_lat: coords?.latitude ?? null,
          punch_in_lng: coords?.longitude ?? null,
          punch_in_selfie_url: selfieUrl,
          status: isLate ? 'late' : 'present',
          approval_status: 'pending',
        },
        { onConflict: 'user_id,date' }
      );

      if (insertErr) throw insertErr;
      setFeedback('Punch In recorded successfully.');
    } else {
      if (!todayLog) {
        throw new Error('Cannot punch out because no Punch In log was found for today.');
      }

      const worked = calculateWorkedHours(todayLog.punch_in_time, nowIso);
      const nextStatus =
        worked > 0 && worked < 4.5 ? 'half_day' : todayLog.status;

      const { error: updateErr } = await supabase
        .from('attendance_logs')
        .update({
          punch_out_time: nowIso,
          punch_out_selfie_url: selfieUrl,
          status: nextStatus,
        })
        .eq('id', todayLog.id);

      if (updateErr) throw updateErr;
      setFeedback(`Punch Out recorded (${worked}h logged today).`);
    }

    await loadStaffData();
  };

  const handlePunchClick = async (action: 'Punch In' | 'Punch Out') => {
    setError(null);
    setFeedback(null);
    setBusyAction(true);

    try {
      const mode = profile.attendance_mode;
      const requiresLocation = mode === 'location_only' || mode === 'both';
      const requiresSelfie = mode === 'selfie_only' || mode === 'both';

      let verifiedCoords: { latitude: number; longitude: number } | null = null;

      if (requiresLocation) {
        if (!profile.branches) {
          throw new Error(
            'No branch location is assigned to your profile. Contact your administrator.'
          );
        }

        const position = await getCurrentBrowserPosition();
        const distance = calculateHaversineDistanceMeters(
          position.latitude,
          position.longitude,
          profile.branches.latitude,
          profile.branches.longitude
        );

        if (distance > profile.branches.radius_meters) {
          const verb = action === 'Punch In' ? 'punch in' : 'punch out';
          throw new Error(
            `You are ${distance} meters away from the branch. Move inside the ${profile.branches.radius_meters}m zone to ${verb}.`
          );
        }

        verifiedCoords = {
          latitude: position.latitude,
          longitude: position.longitude,
        };
      } else {
        // Optional best-effort coordinates for selfie_only audit without blocking
        try {
          const pos = await getCurrentBrowserPosition();
          verifiedCoords = { latitude: pos.latitude, longitude: pos.longitude };
        } catch {
          verifiedCoords = null;
        }
      }

      if (requiresSelfie) {
        setCameraModalState({
          open: true,
          action,
          coords: verifiedCoords,
        });
        setBusyAction(false);
        return;
      }

      // Location-only mode: record immediately
      await submitAttendanceRecord(action, verifiedCoords, null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to mark attendance.');
    } finally {
      setBusyAction(false);
    }
  };

  const hasPunchedIn = Boolean(todayLog?.punch_in_time);
  const hasPunchedOut = Boolean(todayLog?.punch_out_time);

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col">
      {/* Compact Mobile-Friendly Header */}
      <header className="sticky top-0 z-30 h-14 bg-white/95 backdrop-blur-md border-b border-slate-200 px-4 sm:px-6 flex items-center justify-between gap-4">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-lg bg-[#0F5132] text-emerald-100 flex items-center justify-center shrink-0">
            <Leaf className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <p className="text-sm font-bold text-slate-900 truncate">
              {profile.full_name}
            </p>
            <p className="text-[11px] text-slate-500 truncate">
              Tulsi Green · {profile.branches?.name || 'No Branch Assigned'}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={signOut}
          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 hover:bg-slate-50 text-slate-700 text-xs font-medium transition-colors whitespace-nowrap shrink-0"
        >
          <LogOut className="w-3.5 h-3.5" />
          <span>Logout</span>
        </button>
      </header>

      {/* Main Content */}
      <main className="flex-1 w-full max-w-5xl mx-auto p-4 sm:p-6 space-y-6">
        {/* Segmented Tab Switcher */}
        <div className="flex items-center gap-1 p-1 bg-slate-200/70 rounded-xl w-full sm:w-fit">
          <button
            type="button"
            onClick={() => setActiveTab('attendance')}
            className={`flex-1 sm:flex-none inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg text-xs font-semibold transition-colors min-h-[40px] ${
              activeTab === 'attendance'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Clock className="w-4 h-4" />
            <span>Daily Punch &amp; History</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('slips')}
            className={`flex-1 sm:flex-none inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg text-xs font-semibold transition-colors min-h-[40px] ${
              activeTab === 'slips'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <FileText className="w-4 h-4" />
            <span>My Salary Slips</span>
          </button>
        </div>

        {feedback && (
          <div className="flex items-center gap-2.5 p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-sm text-emerald-800">
            <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600" />
            <span>{feedback}</span>
          </div>
        )}

        {error && (
          <div
            role="alert"
            className="flex items-start gap-2.5 p-4 rounded-xl bg-red-50 border border-red-200 text-sm text-red-700"
          >
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        {activeTab === 'attendance' ? (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* Primary Mobile-First Punch Card */}
            <section className="lg:col-span-5 bg-white border border-slate-200 rounded-2xl p-6 space-y-6">
              <div className="text-center space-y-1.5">
                <p className="text-xs font-medium text-slate-500">
                  {now.toLocaleDateString('en-IN', {
                    weekday: 'long',
                    day: 'numeric',
                    month: 'long',
                    year: 'numeric',
                  })}
                </p>
                <div className="text-4xl sm:text-5xl font-bold font-mono tabular-nums tracking-tight text-slate-900">
                  {now.toLocaleTimeString('en-IN', {
                    hour: '2-digit',
                    minute: '2-digit',
                    second: '2-digit',
                  })}
                </div>
              </div>

              {/* Branch & Mode Details */}
              <div className="p-4 rounded-xl bg-slate-50 border border-slate-200/80 space-y-2 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-500 flex items-center gap-1.5">
                    <MapPin className="w-3.5 h-3.5" />
                    Branch Geofence
                  </span>
                  <span className="font-semibold text-slate-900">
                    {profile.branches
                      ? `${profile.branches.name} (${profile.branches.radius_meters}m)`
                      : 'Unassigned'}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-500 flex items-center gap-1.5">
                    {profile.attendance_mode === 'location_only' ? (
                      <Navigation className="w-3.5 h-3.5" />
                    ) : (
                      <Camera className="w-3.5 h-3.5" />
                    )}
                    Verification Mode
                  </span>
                  <span className="font-semibold text-slate-900 capitalize">
                    {profile.attendance_mode === 'both'
                      ? 'Selfie + Live GPS'
                      : profile.attendance_mode.replace('_', ' ')}
                  </span>
                </div>
              </div>

              {/* Today's Shift Summary */}
              {todayLog && (
                <div className="grid grid-cols-2 gap-3 text-xs">
                  <div className="p-3 rounded-xl border border-slate-200">
                    <p className="text-slate-400">Punch In</p>
                    <p className="font-mono tabular-nums font-semibold text-slate-900 mt-0.5">
                      {todayLog.punch_in_time
                        ? new Date(todayLog.punch_in_time).toLocaleTimeString('en-IN', {
                            hour: '2-digit',
                            minute: '2-digit',
                          })
                        : '—'}
                    </p>
                  </div>
                  <div className="p-3 rounded-xl border border-slate-200">
                    <p className="text-slate-400">Punch Out</p>
                    <p className="font-mono tabular-nums font-semibold text-slate-900 mt-0.5">
                      {todayLog.punch_out_time
                        ? new Date(todayLog.punch_out_time).toLocaleTimeString('en-IN', {
                            hour: '2-digit',
                            minute: '2-digit',
                          })
                        : 'In Shift'}
                    </p>
                  </div>
                </div>
              )}

              {/* Primary Action CTA */}
              {loading ? (
                <TulsiGreenLoader fullScreen={false} message="Loading today's shift..." />
              ) : !hasPunchedIn ? (
                <button
                  type="button"
                  disabled={busyAction}
                  onClick={() => handlePunchClick('Punch In')}
                  className="w-full min-h-[52px] inline-flex items-center justify-center gap-2.5 px-5 py-3 rounded-xl bg-[#0F5132] hover:bg-[#15803D] disabled:bg-slate-400 text-white text-sm font-semibold transition-colors shadow-xs"
                >
                  {busyAction ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>Verifying Location...</span>
                    </>
                  ) : (
                    <>
                      <CheckCircle2 className="w-4 h-4" />
                      <span>Punch In Now</span>
                    </>
                  )}
                </button>
              ) : !hasPunchedOut ? (
                <button
                  type="button"
                  disabled={busyAction}
                  onClick={() => handlePunchClick('Punch Out')}
                  className="w-full min-h-[52px] inline-flex items-center justify-center gap-2.5 px-5 py-3 rounded-xl bg-slate-900 hover:bg-slate-800 disabled:bg-slate-400 text-white text-sm font-semibold transition-colors shadow-xs"
                >
                  {busyAction ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>Verifying Location...</span>
                    </>
                  ) : (
                    <>
                      <Clock className="w-4 h-4" />
                      <span>Punch Out Now</span>
                    </>
                  )}
                </button>
              ) : (
                <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 text-center space-y-1">
                  <p className="text-sm font-semibold text-emerald-800">
                    Today&apos;s Shift Completed
                  </p>
                  <p className="text-xs font-mono tabular-nums text-emerald-700">
                    Total Duration:{' '}
                    {calculateWorkedHours(todayLog?.punch_in_time ?? null, todayLog?.punch_out_time ?? null)}h
                  </p>
                </div>
              )}
            </section>

            {/* Recent Attendance History */}
            <section className="lg:col-span-7 bg-white border border-slate-200 rounded-2xl overflow-hidden">
              <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <CalendarDays className="w-4 h-4 text-slate-400" />
                  <h2 className="text-sm font-semibold text-slate-900">Recent Attendance History</h2>
                </div>
                <span className="text-xs text-slate-500 font-mono tabular-nums">
                  Last {recentLogs.length} entries
                </span>
              </div>

              {loading ? (
                <div className="p-5 space-y-3">
                  {[1, 2, 3, 4].map((r) => (
                    <div key={r} className="h-12 bg-slate-100 rounded-lg animate-pulse" />
                  ))}
                </div>
              ) : recentLogs.length === 0 ? (
                <div className="p-10 text-center text-xs text-slate-500">
                  No attendance history recorded yet. Punch in to start your first shift.
                </div>
              ) : (
                <div className="divide-y divide-slate-200">
                  {recentLogs.map((log) => {
                    const hrs = calculateWorkedHours(log.punch_in_time, log.punch_out_time);
                    return (
                      <div
                        key={log.id}
                        className="px-5 py-3.5 flex items-center justify-between gap-4"
                      >
                        <div>
                          <p className="text-sm font-semibold font-mono tabular-nums text-slate-900">
                            {log.date}
                          </p>
                          <p className="text-xs font-mono tabular-nums text-slate-500 mt-0.5">
                            {log.punch_in_time
                              ? new Date(log.punch_in_time).toLocaleTimeString('en-IN', {
                                  hour: '2-digit',
                                  minute: '2-digit',
                                })
                              : '—'}{' '}
                            →{' '}
                            {log.punch_out_time
                              ? new Date(log.punch_out_time).toLocaleTimeString('en-IN', {
                                  hour: '2-digit',
                                  minute: '2-digit',
                                })
                              : 'Active'}
                            {hrs > 0 ? ` · ${hrs}h` : ''}
                          </p>
                        </div>

                        <div className="text-right text-xs">
                          <p
                            className={`font-semibold capitalize ${
                              log.status === 'present'
                                ? 'text-emerald-700'
                                : log.status === 'late' || log.status === 'half_day'
                                  ? 'text-amber-700'
                                  : 'text-red-600'
                            }`}
                          >
                            {log.status.replace('_', ' ')}
                          </p>
                          <p className="text-[11px] text-slate-400 capitalize mt-0.5">
                            {log.approval_status}
                          </p>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          </div>
        ) : (
          /* Monthly Salary Slips Section */
          <section className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200">
              <h2 className="text-sm font-semibold text-slate-900">My Monthly Salary Slips</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                View and print processed salary statements generated by Payroll
              </p>
            </div>

            {loading ? (
              <div className="p-6 space-y-3">
                {[1, 2].map((i) => (
                  <div key={i} className="h-14 bg-slate-100 rounded-lg animate-pulse" />
                ))}
              </div>
            ) : payrolls.length === 0 ? (
              <div className="p-10 text-center">
                <FileText className="w-8 h-8 text-slate-300 mx-auto mb-2" />
                <p className="text-sm font-medium text-slate-700">No salary slips available yet</p>
                <p className="text-xs text-slate-500 mt-1">
                  Once your administrator processes monthly payroll, your payslips will appear here.
                </p>
              </div>
            ) : (
              <div className="divide-y divide-slate-200">
                {payrolls.map((slip) => (
                  <div
                    key={slip.id}
                    className="px-6 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                  >
                    <div>
                      <p className="text-sm font-semibold text-slate-900">
                        {formatMonthLabel(slip.month_year)}
                      </p>
                      <p className="text-xs text-slate-500 font-mono tabular-nums mt-0.5">
                        Present: {slip.present_days}/{slip.total_days}d · Overtime:{' '}
                        {slip.overtime_hours}h · Deductions: {formatCurrency(Number(slip.deductions))}
                      </p>
                    </div>

                    <div className="flex items-center justify-between sm:justify-end gap-4">
                      <div className="text-left sm:text-right">
                        <p className="text-base font-bold font-mono tabular-nums text-slate-900">
                          {formatCurrency(Number(slip.net_salary))}
                        </p>
                        <p
                          className={`text-xs font-medium capitalize ${
                            slip.payment_status === 'paid' ? 'text-emerald-700' : 'text-amber-700'
                          }`}
                        >
                          {slip.payment_status}
                        </p>
                      </div>

                      <button
                        type="button"
                        onClick={() =>
                          setActiveSlip({
                            employee: profile,
                            monthYear: slip.month_year,
                            totalDays: slip.total_days,
                            presentDays: Number(slip.present_days),
                            overtimeHours: Number(slip.overtime_hours),
                            deductions: Number(slip.deductions),
                            netSalary: Number(slip.net_salary),
                            paymentStatus: slip.payment_status,
                            payrollRecord: slip,
                          })
                        }
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-200 hover:bg-slate-50 text-slate-700 text-xs font-semibold transition-colors whitespace-nowrap"
                      >
                        <FileText className="w-3.5 h-3.5" />
                        <span>View Slip</span>
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        )}
      </main>

      {/* Live WebRTC Selfie Modal */}
      <SelfieCameraModal
        open={cameraModalState.open}
        modeLabel={cameraModalState.action}
        userId={profile.id}
        employeeName={profile.full_name}
        branchName={profile.branches?.name || 'Assigned Branch'}
        coords={cameraModalState.coords}
        onClose={() => setCameraModalState((s) => ({ ...s, open: false }))}
        onCaptured={async (publicUrl) => {
          await submitAttendanceRecord(
            cameraModalState.action,
            cameraModalState.coords,
            publicUrl
          );
          setCameraModalState((s) => ({ ...s, open: false }));
        }}
      />

      {/* Printable Salary Slip Modal */}
      <SalarySlipModal slip={activeSlip} onClose={() => setActiveSlip(null)} />
    </div>
  );
}

export default function StaffDashboardPage() {
  return (
    <AuthGuard allowedRoles={['staff']}>
      {({ profile, signOut }) => <StaffWorkspace profile={profile} signOut={signOut} />}
    </AuthGuard>
  );
}
