'use client';

import React, { useEffect, useState, useCallback, useMemo } from 'react';
import {
  Home,
  Clock,
  CalendarDays,
  CalendarOff,
  User,
  CheckCircle2,
  AlertCircle,
  X,
} from 'lucide-react';
import AuthGuard from '@/components/AuthGuard';
import SelfieCameraModal from '@/components/SelfieCameraModal';
import SalarySlipModal, { type SalarySlipData } from '@/components/SalarySlipModal';
import TulsiGreenLoader from '@/components/TulsiGreenLoader';
import StaffHomeTab, { type StaffNavTab } from '@/components/staff/StaffHomeTab';
import StaffAttendanceTab from '@/components/staff/StaffAttendanceTab';
import StaffShiftsTab from '@/components/staff/StaffShiftsTab';
import StaffLeavesTab from '@/components/staff/StaffLeavesTab';
import StaffProfileTab from '@/components/staff/StaffProfileTab';
import ApplyLeaveModal from '@/components/staff/ApplyLeaveModal';
import DigitalIdCardModal from '@/components/staff/DigitalIdCardModal';
import StaffPayslipsModal from '@/components/staff/StaffPayslipsModal';
import AnnouncementsModal from '@/components/staff/AnnouncementsModal';
import StaffDocumentsModal from '@/components/staff/StaffDocumentsModal';
import StaffLettersModal from '@/components/staff/StaffLettersModal';
import StaffAdvancesModal from '@/components/staff/StaffAdvancesModal';
import HRLetterModal from '@/components/HRLetterModal';
import { supabase } from '@/lib/supabase';
import { calculateHaversineDistanceMeters, getCurrentBrowserPosition } from '@/lib/geo';
import { calculateWorkedHours, getTodayLocalDate } from '@/lib/payroll';
import {
  getTotalShiftMinutes,
  isPunchInLateForShifts,
  sortShiftsChronologically,
} from '@/lib/staff-helpers';
import type {
  Announcement,
  AttendanceLog,
  CompanySettings,
  EmployeeDocument,
  GeneratedLetter,
  LeaveBalance,
  LeaveRequest,
  PayrollRecord,
  StaffAdvance,
  StaffShift,
  UserProfile,
} from '@/types/database';

const BOTTOM_NAV_ITEMS: Array<{
  id: StaffNavTab;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'home', label: 'Home', icon: Home },
  { id: 'attendance', label: 'Attendance', icon: Clock },
  { id: 'shifts', label: 'Shifts', icon: CalendarDays },
  { id: 'leaves', label: 'Leaves', icon: CalendarOff },
  { id: 'profile', label: 'Profile', icon: User },
];

function StaffWorkspace({
  profile,
  signOut,
}: {
  profile: UserProfile;
  signOut: () => Promise<void>;
}) {
  const [now, setNow] = useState<Date>(() => new Date());
  const [activeTab, setActiveTab] = useState<StaffNavTab>('home');

  const [todayLog, setTodayLog] = useState<AttendanceLog | null>(null);
  const [recentLogs, setRecentLogs] = useState<AttendanceLog[]>([]);
  const [payrolls, setPayrolls] = useState<PayrollRecord[]>([]);
  const [shifts, setShifts] = useState<StaffShift[]>([]);
  const [leaveBalance, setLeaveBalance] = useState<LeaveBalance | null>(null);
  const [leaveRequests, setLeaveRequests] = useState<LeaveRequest[]>([]);
  const [announcements, setAnnouncements] = useState<Announcement[]>([]);
  const [documents, setDocuments] = useState<EmployeeDocument[]>([]);
  const [letters, setLetters] = useState<GeneratedLetter[]>([]);
  const [advances, setAdvances] = useState<StaffAdvance[]>([]);
  const [companySettings, setCompanySettings] = useState<CompanySettings | null>(null);
  const [leavesEnabled, setLeavesEnabled] = useState<boolean>(true);

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [busyAction, setBusyAction] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  // Modals
  const [cameraModalState, setCameraModalState] = useState<{
    open: boolean;
    action: 'Punch In' | 'Punch Out';
    coords: { latitude: number; longitude: number } | null;
  }>({ open: false, action: 'Punch In', coords: null });
  const [applyLeaveOpen, setApplyLeaveOpen] = useState(false);
  const [idCardOpen, setIdCardOpen] = useState(false);
  const [payslipsOpen, setPayslipsOpen] = useState(false);
  const [advancesOpen, setAdvancesOpen] = useState(false);
  const [announcementsOpen, setAnnouncementsOpen] = useState(false);
  const [documentsOpen, setDocumentsOpen] = useState(false);
  const [lettersOpen, setLettersOpen] = useState(false);
  const [activeSlip, setActiveSlip] = useState<SalarySlipData | null>(null);
  const [activeLetter, setActiveLetter] = useState<GeneratedLetter | null>(null);

  useEffect(() => {
    const interval = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(interval);
  }, []);

  const loadStaffData = useCallback(
    async (isManualRefresh = false) => {
      await Promise.resolve();
      if (isManualRefresh) {
        setRefreshing(true);
      } else {
        setLoading(true);
      }
      const today = getTodayLocalDate();

      try {
        const [
          logsRes,
          payrollsRes,
          shiftsRes,
          leaveBalRes,
          leaveReqRes,
          announcementsRes,
          appSettingsRes,
          docsRes,
          lettersRes,
          companyRes,
          advancesRes,
        ] = await Promise.all([
          supabase
            .from('attendance_logs')
            .select('*, branches(id, name)')
            .eq('user_id', profile.id)
            .order('date', { ascending: false })
            .limit(90),
          supabase
            .from('payrolls')
            .select('*')
            .eq('user_id', profile.id)
            .order('month_year', { ascending: false }),
          supabase
            .from('staff_shifts')
            .select('*, branches(id, name)')
            .eq('user_id', profile.id)
            .order('shift_date', { ascending: true })
            .order('start_time', { ascending: true }),
          supabase
            .from('leave_balances')
            .select('*')
            .eq('user_id', profile.id)
            .maybeSingle(),
          supabase
            .from('leave_requests')
            .select('*')
            .eq('user_id', profile.id)
            .order('created_at', { ascending: false }),
          supabase
            .from('announcements')
            .select('*')
            .order('created_at', { ascending: false })
            .limit(30),
          supabase
            .from('app_settings')
            .select('leaves_enabled')
            .eq('id', 1)
            .maybeSingle(),
          supabase
            .from('employee_documents')
            .select('*')
            .eq('user_id', profile.id)
            .order('uploaded_at', { ascending: false }),
          supabase
            .from('generated_letters')
            .select('*')
            .eq('user_id', profile.id)
            .order('created_at', { ascending: false }),
          supabase.from('company_settings').select('*').eq('id', 1).maybeSingle(),
          supabase
            .from('staff_advances')
            .select('*')
            .eq('user_id', profile.id)
            .order('advance_date', { ascending: false })
            .order('created_at', { ascending: false }),
        ]);

        if (logsRes.error) throw logsRes.error;
        if (payrollsRes.error) throw payrollsRes.error;

        const allLogs = (logsRes.data as AttendanceLog[]) ?? [];
        setRecentLogs(allLogs);
        setTodayLog(allLogs.find((l) => l.date === today) || null);
        setPayrolls((payrollsRes.data as PayrollRecord[]) ?? []);

        if (!appSettingsRes.error && appSettingsRes.data) {
          setLeavesEnabled(Boolean(appSettingsRes.data.leaves_enabled));
        }
        if (!docsRes.error) {
          setDocuments((docsRes.data as EmployeeDocument[]) ?? []);
        }
        if (!lettersRes.error) {
          setLetters((lettersRes.data as GeneratedLetter[]) ?? []);
        }
        if (!companyRes.error && companyRes.data) {
          setCompanySettings(companyRes.data as CompanySettings);
        }
        if (!advancesRes.error) {
          setAdvances((advancesRes.data as StaffAdvance[]) ?? []);
        }

        // New schema tables: load live rows; surface actionable message only if missing
        const schemaWarnings: string[] = [];
        if (shiftsRes.error) {
          schemaWarnings.push('staff_shifts');
        } else {
          setShifts(sortShiftsChronologically((shiftsRes.data as StaffShift[]) ?? []));
        }

        if (leaveBalRes.error) {
          schemaWarnings.push('leave_balances');
        } else {
          setLeaveBalance((leaveBalRes.data as LeaveBalance | null) ?? null);
        }

        if (leaveReqRes.error) {
          schemaWarnings.push('leave_requests');
        } else {
          setLeaveRequests((leaveReqRes.data as LeaveRequest[]) ?? []);
        }

        if (announcementsRes.error) {
          schemaWarnings.push('announcements');
        } else {
          setAnnouncements((announcementsRes.data as Announcement[]) ?? []);
        }

        if (schemaWarnings.length > 0) {
          setError(
            `Run the updated supabase/migration.sql to enable: ${schemaWarnings.join(', ')}.`
          );
        } else {
          setError(null);
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unable to load staff records.');
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [profile.id]
  );

  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => {
      if (active) return loadStaffData(false);
    });

    // Realtime sync for Admin Master Leaves Enable/Disable toggle
    const settingsChannel = supabase
      .channel('app-settings-leaves-sync')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'app_settings', filter: 'id=eq.1' },
        (payload) => {
          const nextRow = payload.new as { leaves_enabled?: boolean } | null;
          if (nextRow && typeof nextRow.leaves_enabled === 'boolean') {
            setLeavesEnabled(nextRow.leaves_enabled);
            if (!nextRow.leaves_enabled) {
              setApplyLeaveOpen(false);
            }
          }
        }
      )
      .subscribe();

    // Realtime sync for Staff shifts and advances updates
    const shiftsChannel = supabase
      .channel(`staff-shifts-sync-${profile.id}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'staff_shifts', filter: `user_id=eq.${profile.id}` },
        () => {
          void loadStaffData(true);
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'staff_advances', filter: `user_id=eq.${profile.id}` },
        () => {
          void loadStaffData(true);
        }
      )
      .subscribe();

    return () => {
      active = false;
      supabase.removeChannel(settingsChannel);
      supabase.removeChannel(shiftsChannel);
    };
  }, [loadStaffData, profile.id]);

  const submitAttendanceRecord = async (
    action: 'Punch In' | 'Punch Out',
    coords: { latitude: number; longitude: number } | null,
    selfieUrl: string | null
  ) => {
    const today = getTodayLocalDate();
    const nowIso = new Date().toISOString();

    if (action === 'Punch In') {
      // Compare against earliest scheduled shift for today (+15m grace), or default 09:30 cutoff
      const current = new Date();
      const todaysScheduledShifts = sortShiftsChronologically(
        shifts.filter((s) => s.shift_date === today)
      );
      const isLate = isPunchInLateForShifts(current, todaysScheduledShifts);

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
      setFeedback('Clock In recorded successfully.');
    } else {
      if (!todayLog) {
        throw new Error('Cannot clock out because no Clock In log was found for today.');
      }

      const worked = calculateWorkedHours(todayLog.punch_in_time, nowIso);
      const todaysScheduledShifts = sortShiftsChronologically(
        shifts.filter((s) => s.shift_date === today)
      );
      const scheduledHours = getTotalShiftMinutes(todaysScheduledShifts) / 60;
      const halfDayThreshold =
        scheduledHours > 0 ? Math.min(4.5, Number((scheduledHours * 0.5).toFixed(2))) : 4.5;

      let nextStatus = todayLog.status;
      if (worked > 0 && worked < halfDayThreshold) {
        nextStatus = 'half_day';
      } else if (todayLog.status === 'half_day' && worked >= halfDayThreshold) {
        // Restore full-day status when split-shift employee logs final Shift 2 Clock Out
        const originalPunchIn = todayLog.punch_in_time ? new Date(todayLog.punch_in_time) : null;
        nextStatus =
          originalPunchIn && isPunchInLateForShifts(originalPunchIn, todaysScheduledShifts)
            ? 'late'
            : 'present';
      }

      const { error: updateErr } = await supabase
        .from('attendance_logs')
        .update({
          punch_out_time: nowIso,
          punch_out_selfie_url: selfieUrl ?? todayLog.punch_out_selfie_url,
          status: nextStatus,
        })
        .eq('id', todayLog.id);

      if (updateErr) throw updateErr;
      setFeedback(
        todayLog.punch_out_time
          ? `Clock Out updated for split shift (${worked}h total span logged today).`
          : `Clock Out recorded (${worked}h logged today).`
      );
    }

    await loadStaffData(true);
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
          const verb = action === 'Punch In' ? 'clock in' : 'clock out';
          throw new Error(
            `You are ${distance} meters away from the branch. Move inside the ${profile.branches.radius_meters}m zone to ${verb}.`
          );
        }

        verifiedCoords = {
          latitude: position.latitude,
          longitude: position.longitude,
        };
      } else {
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

      await submitAttendanceRecord(action, verifiedCoords, null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to mark attendance.');
    } finally {
      setBusyAction(false);
    }
  };

  const todayStr = getTodayLocalDate();

  const lastPreviousLog = useMemo(() => {
    return recentLogs.find((l) => l.date !== todayStr) || null;
  }, [recentLogs, todayStr]);

  const todayShifts = useMemo(
    () => sortShiftsChronologically(shifts.filter((s) => s.shift_date === todayStr)),
    [shifts, todayStr]
  );

  const nextShiftGroup = useMemo(() => {
    const futureShifts = sortShiftsChronologically(shifts.filter((s) => s.shift_date > todayStr));
    if (futureShifts.length === 0) return null;
    const nextDate = futureShifts[0].shift_date;
    return {
      date: nextDate,
      shifts: futureShifts.filter((s) => s.shift_date === nextDate),
    };
  }, [shifts, todayStr]);

  const visibleBottomNavItems = useMemo(
    () =>
      leavesEnabled
        ? BOTTOM_NAV_ITEMS
        : BOTTOM_NAV_ITEMS.filter((item) => item.id !== 'leaves'),
    [leavesEnabled]
  );

  if (loading && recentLogs.length === 0) {
    return <TulsiGreenLoader message="Loading Tulsi Green..." />;
  }

  return (
    <div className="min-h-screen bg-slate-100/80">
      {/* Mobile-First App Shell */}
      <div className="max-w-md mx-auto min-h-screen bg-slate-50 pb-20 shadow-sm relative border-x border-slate-200/70">
        {/* Global Feedback / Error Banners */}
        {(feedback || error) && (
          <div className="px-4 pt-3 space-y-2">
            {feedback && (
              <div className="flex items-start justify-between gap-2 p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-800">
                <div className="flex items-start gap-2">
                  <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-600" />
                  <span>{feedback}</span>
                </div>
                <button
                  type="button"
                  onClick={() => setFeedback(null)}
                  aria-label="Dismiss notification"
                  className="text-emerald-700 hover:text-emerald-900 p-0.5"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            {error && (
              <div
                role="alert"
                className="flex items-start justify-between gap-2 p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700"
              >
                <div className="flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{error}</span>
                </div>
                <button
                  type="button"
                  onClick={() => setError(null)}
                  aria-label="Dismiss error"
                  className="text-red-600 hover:text-red-800 p-0.5"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
          </div>
        )}

        {/* Active Tab View */}
        <main>
          {activeTab === 'home' && (
            <StaffHomeTab
              profile={profile}
              now={now}
              todayLog={todayLog}
              lastPreviousLog={lastPreviousLog}
              todayShifts={todayShifts}
              nextShiftGroup={nextShiftGroup}
              leaveBalance={leaveBalance}
              leaveRequests={leaveRequests}
              advances={advances}
              leavesEnabled={leavesEnabled}
              loading={loading}
              refreshing={refreshing}
              busyAction={busyAction}
              onRefresh={() => void loadStaffData(true)}
              onPunchAction={handlePunchClick}
              onNavigateTab={setActiveTab}
              onOpenPayslips={() => setPayslipsOpen(true)}
              onOpenAdvances={() => setAdvancesOpen(true)}
              onOpenIdCard={() => setIdCardOpen(true)}
              onOpenAnnouncements={() => setAnnouncementsOpen(true)}
              onOpenLetters={() => setLettersOpen(true)}
              onOpenDocuments={() => setDocumentsOpen(true)}
            />
          )}

          {activeTab === 'attendance' && (
            <StaffAttendanceTab
              logs={recentLogs}
              loading={loading}
              refreshing={refreshing}
              onRefresh={() => void loadStaffData(true)}
            />
          )}

          {activeTab === 'shifts' && (
            <StaffShiftsTab
              shifts={shifts}
              attendanceLogs={recentLogs}
              leaveRequests={leavesEnabled ? leaveRequests : []}
              refreshing={refreshing}
              onRefresh={() => void loadStaffData(true)}
            />
          )}

          {activeTab === 'leaves' &&
            (leavesEnabled ? (
              <StaffLeavesTab
                leaveBalance={leaveBalance}
                leaveRequests={leaveRequests}
                loading={loading}
                refreshing={refreshing}
                onRefresh={() => void loadStaffData(true)}
                onOpenApplyModal={() => setApplyLeaveOpen(true)}
              />
            ) : (
              <div className="px-4 py-12">
                <div className="bg-white border border-slate-200 rounded-2xl p-8 text-center space-y-3">
                  <div className="w-12 h-12 rounded-2xl bg-slate-100 text-slate-400 flex items-center justify-center mx-auto">
                    <CalendarOff className="w-6 h-6" />
                  </div>
                  <h2 className="text-base font-bold text-slate-900">Leaves Unavailable</h2>
                  <p className="text-xs text-slate-500 leading-relaxed">
                    Leaves module is currently disabled by your administrator.
                  </p>
                  <button
                    type="button"
                    onClick={() => setActiveTab('home')}
                    className="min-h-[42px] px-4 py-2 rounded-xl bg-[#0F5132] hover:bg-[#15803D] text-white text-xs font-semibold transition-colors"
                  >
                    Return Home
                  </button>
                </div>
              </div>
            ))}

          {activeTab === 'profile' && (
            <StaffProfileTab
              profile={profile}
              companySettings={companySettings}
              payrollsCount={payrolls.length}
              announcementsCount={announcements.length}
              documentsCount={documents.length}
              lettersCount={letters.length}
              advancesCount={advances.length}
              onOpenIdCard={() => setIdCardOpen(true)}
              onOpenDocuments={() => setDocumentsOpen(true)}
              onOpenLetters={() => setLettersOpen(true)}
              onOpenPayslips={() => setPayslipsOpen(true)}
              onOpenAdvances={() => setAdvancesOpen(true)}
              onOpenAnnouncements={() => setAnnouncementsOpen(true)}
              onSignOut={signOut}
            />
          )}
        </main>

        {/* Fixed Bottom Navigation Bar (5 tabs when Leaves enabled, 4 tabs when disabled) */}
        <nav
          aria-label="Staff navigation"
          className={`fixed bottom-0 left-1/2 -translate-x-1/2 w-full max-w-md z-40 bg-white/95 backdrop-blur-md border-t border-slate-200 px-1 h-16 grid items-center ${
            visibleBottomNavItems.length === 4 ? 'grid-cols-4' : 'grid-cols-5'
          }`}
        >
          {visibleBottomNavItems.map((item) => {
            const Icon = item.icon;
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                aria-current={isActive ? 'page' : undefined}
                className={`min-h-[48px] flex flex-col items-center justify-center gap-1 transition-colors rounded-xl ${
                  isActive
                    ? 'text-[#0F5132] font-bold'
                    : 'text-slate-500 hover:text-slate-800 font-medium'
                }`}
              >
                <Icon className={`w-5 h-5 ${isActive ? 'stroke-[2.4]' : 'stroke-[1.9]'}`} />
                <span className="text-[10px] tracking-tight leading-none whitespace-nowrap">
                  {item.label}
                </span>
              </button>
            );
          })}
        </nav>
      </div>

      {/* Modals */}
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

      {leavesEnabled && (
        <ApplyLeaveModal
          open={applyLeaveOpen}
          userId={profile.id}
          onClose={() => setApplyLeaveOpen(false)}
          onSubmitted={async () => {
            setFeedback('Leave request submitted for approval.');
            await loadStaffData(true);
          }}
        />
      )}

      <DigitalIdCardModal
        open={idCardOpen}
        profile={profile}
        companySettings={companySettings}
        onClose={() => setIdCardOpen(false)}
      />

      <StaffDocumentsModal
        open={documentsOpen}
        profile={profile}
        documents={documents}
        onClose={() => setDocumentsOpen(false)}
        onUploaded={() => loadStaffData(true)}
      />

      <StaffLettersModal
        open={lettersOpen}
        letters={letters}
        onClose={() => setLettersOpen(false)}
        onSelectLetter={(letter) => setActiveLetter(letter)}
      />

      <StaffPayslipsModal
        open={payslipsOpen}
        profile={profile}
        payrolls={payrolls}
        onClose={() => setPayslipsOpen(false)}
        onSelectSlip={(slip) => setActiveSlip(slip)}
      />

      <StaffAdvancesModal
        open={advancesOpen}
        profile={profile}
        advances={advances}
        onClose={() => setAdvancesOpen(false)}
        onRefresh={() => loadStaffData(true)}
      />

      <AnnouncementsModal
        open={announcementsOpen}
        announcements={announcements}
        onClose={() => setAnnouncementsOpen(false)}
      />

      <SalarySlipModal
        slip={activeSlip}
        companySettings={companySettings}
        onClose={() => setActiveSlip(null)}
      />

      <HRLetterModal
        letter={activeLetter}
        companySettings={companySettings}
        onClose={() => setActiveLetter(null)}
      />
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
