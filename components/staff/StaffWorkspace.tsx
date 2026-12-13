'use client';

import React, { useEffect, useState, useCallback, useMemo } from 'react';
import {
  CalendarDays,
  TreePalm,
  Home,
  Megaphone,
  Menu,
  CheckCircle2,
  AlertCircle,
  CalendarOff,
  X,
  ArrowLeft,
} from 'lucide-react';
import SelfieCameraModal from '@/components/SelfieCameraModal';
import SalarySlipModal, { type SalarySlipData } from '@/components/SalarySlipModal';
import TulsiGreenLoader from '@/components/TulsiGreenLoader';
import StaffHomeTab, { type StaffNavTab } from '@/components/staff/StaffHomeTab';
import StaffAttendanceTab from '@/components/staff/StaffAttendanceTab';
import StaffShiftsTab from '@/components/staff/StaffShiftsTab';
import StaffLeavesTab from '@/components/staff/StaffLeavesTab';
import StaffAnnouncementsTab from '@/components/staff/StaffAnnouncementsTab';
import StaffProfileTab from '@/components/staff/StaffProfileTab';
import ApplyLeaveModal from '@/components/staff/ApplyLeaveModal';
import DigitalIdCardModal from '@/components/staff/DigitalIdCardModal';
import StaffPayslipsModal from '@/components/staff/StaffPayslipsModal';
import StaffDocumentsModal from '@/components/staff/StaffDocumentsModal';
import StaffLettersModal from '@/components/staff/StaffLettersModal';
import StaffAdvancesModal from '@/components/staff/StaffAdvancesModal';
import HRLetterModal from '@/components/HRLetterModal';
import { supabase } from '@/lib/supabase';
import {
  calculateHaversineDistanceMeters,
  detectImpossibleTravel,
  FakeGpsError,
  getLastLocationCheckpoint,
  recordLastLocationCheckpoint,
  sampleVerifiedGpsPosition,
  type StoredLocationCheckpoint,
} from '@/lib/geo';
import { getTodayLocalDate } from '@/lib/payroll';
import {
  addDaysToDateString,
  formatShortDate,
  sortShiftsChronologically,
  toLocalDateString,
} from '@/lib/staff-helpers';
import {
  DEFAULT_ATTENDANCE_RULES,
  computePunchInLateCheck,
  computePunchOutEvaluation,
  findActiveOpenAttendanceLog,
  formatMinutesAsDuration,
  isOpenLogStillPunchOutEligible,
  normalizeAttendanceRules,
  type AttendanceRules,
} from '@/lib/attendance-rules';
import type {
  Announcement,
  AppSettings,
  AttendanceLog,
  AttendanceStatus,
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
  { id: 'calendar', label: 'Calendar', icon: CalendarDays },
  { id: 'leaves', label: 'Leaves', icon: TreePalm },
  { id: 'home', label: 'Home', icon: Home },
  { id: 'announcements', label: 'Notices', icon: Megaphone },
  { id: 'more', label: 'More', icon: Menu },
];

interface StaffWorkspaceProps {
  profile: UserProfile;
  signOut: () => Promise<void>;
  initialTab?: StaffNavTab;
}

export default function StaffWorkspace({
  profile,
  signOut,
  initialTab = 'home',
}: StaffWorkspaceProps) {
  const [now, setNow] = useState<Date>(() => new Date());
  const [activeTab, setActiveTab] = useState<StaffNavTab>(initialTab);
  const [selectedDate, setSelectedDate] = useState<string>(() => getTodayLocalDate());
  const [shiftsOverlayOpen, setShiftsOverlayOpen] = useState(false);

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
  const [attendanceRules, setAttendanceRules] = useState<AttendanceRules>(
    DEFAULT_ATTENDANCE_RULES
  );

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [busyAction, setBusyAction] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  // Modals
  const [cameraModalState, setCameraModalState] = useState<{
    open: boolean;
    action: 'Punch In' | 'Punch Out';
    coords: {
      latitude: number;
      longitude: number;
      accuracy?: number | null;
      isSuspicious?: boolean;
      suspiciousReason?: string;
    } | null;
  }>({ open: false, action: 'Punch In', coords: null });
  const [applyLeaveOpen, setApplyLeaveOpen] = useState(false);
  const [idCardOpen, setIdCardOpen] = useState(false);
  const [payslipsOpen, setPayslipsOpen] = useState(false);
  const [advancesOpen, setAdvancesOpen] = useState(false);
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
      const yesterday = addDaysToDateString(today, -1);

      try {
        const [
          logsRes,
          openLogRes,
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
            .limit(365),
          supabase
            .from('attendance_logs')
            .select('*, branches(id, name)')
            .eq('user_id', profile.id)
            .not('punch_in_time', 'is', null)
            .is('punch_out_time', null)
            .gte('date', yesterday)
            .order('date', { ascending: false })
            .order('punch_in_time', { ascending: false })
            .limit(2),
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
            .limit(50),
          supabase.from('app_settings').select('*').eq('id', 1).maybeSingle(),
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
        if (!openLogRes.error && openLogRes.data && openLogRes.data.length > 0) {
          const existingIds = new Set(allLogs.map((l) => l.id));
          for (const openItem of openLogRes.data as AttendanceLog[]) {
            if (!existingIds.has(openItem.id)) {
              allLogs.unshift(openItem);
            }
          }
        }
        setRecentLogs(allLogs);
        setPayrolls((payrollsRes.data as PayrollRecord[]) ?? []);

        if (!appSettingsRes.error && appSettingsRes.data) {
          setLeavesEnabled(Boolean(appSettingsRes.data.leaves_enabled));
          setAttendanceRules(normalizeAttendanceRules(appSettingsRes.data as Partial<AppSettings>));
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

    const settingsChannel = supabase
      .channel('app-settings-leaves-sync')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'app_settings', filter: 'id=eq.1' },
        (payload) => {
          const nextRow = payload.new as Partial<AppSettings> | null;
          if (nextRow) {
            if (typeof nextRow.leaves_enabled === 'boolean') {
              setLeavesEnabled(nextRow.leaves_enabled);
              if (!nextRow.leaves_enabled) {
                setApplyLeaveOpen(false);
              }
            }
            setAttendanceRules(normalizeAttendanceRules(nextRow));
          }
        }
      )
      .subscribe();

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
        {
          event: '*',
          schema: 'public',
          table: 'staff_advances',
          filter: `user_id=eq.${profile.id}`,
        },
        () => {
          void loadStaffData(true);
        }
      )
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'attendance_logs',
          filter: `user_id=eq.${profile.id}`,
        },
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

  const todayKey = toLocalDateString(now);

  const todayLog = useMemo(
    () => recentLogs.find((l) => l.date === todayKey) || null,
    [recentLogs, todayKey]
  );

  const activeOpenLog = useMemo(
    () => findActiveOpenAttendanceLog(recentLogs, attendanceRules, now),
    [recentLogs, attendanceRules, now]
  );

  const submitAttendanceRecord = async (
    action: 'Punch In' | 'Punch Out',
    coords: {
      latitude: number;
      longitude: number;
      accuracy?: number | null;
      isSuspicious?: boolean;
      suspiciousReason?: string;
    } | null,
    selfieUrl: string | null
  ) => {
    const currentNow = new Date();
    const today = toLocalDateString(currentNow);
    const yesterday = addDaysToDateString(today, -1);
    const nowIso = currentNow.toISOString();
    const todaysScheduledShifts = sortShiftsChronologically(
      shifts.filter((s) => s.shift_date === today)
    );

    const toReadableError = (prefix: string, err: { message?: string; details?: string | null; hint?: string | null }) => {
      const msg = err.message || 'Unknown database error';
      const details = err.details ? ` (${err.details})` : '';
      const hint = err.hint ? ` — ${err.hint}` : '';
      return new Error(`${prefix}: ${msg}${details}${hint}`);
    };

    const isMissingColumnOrConstraint = (errMsg: string) => {
      const m = errMsg.toLowerCase();
      return (
        m.includes('column') ||
        m.includes('schema cache') ||
        m.includes('attendance_logs_status_check')
      );
    };

    if (action === 'Punch In') {
      if (activeOpenLog && activeOpenLog.date < today) {
        throw new Error(
          `You have an active shift from ${formatShortDate(activeOpenLog.date)}. Please complete Punch Out first.`
        );
      }

      const lateCheck = computePunchInLateCheck(
        currentNow,
        todaysScheduledShifts,
        attendanceRules.grace_minutes,
        today
      );
      const legacyStatus: AttendanceStatus = lateCheck.isLate ? 'late' : 'present';

      const { error: insertErr } = await supabase.from('attendance_logs').upsert(
        {
          user_id: profile.id,
          branch_id: profile.branch_id,
          date: today,
          punch_in_time: nowIso,
          punch_in_lat: coords?.latitude ?? null,
          punch_in_lng: coords?.longitude ?? null,
          punch_in_accuracy: coords?.accuracy ?? null,
          is_location_suspicious: Boolean(coords?.isSuspicious),
          suspicious_reason: coords?.suspiciousReason?.trim() || '',
          punch_in_selfie_url: selfieUrl,
          status: legacyStatus,
          attendance_status: 'present',
          is_late: lateCheck.isLate,
          late_minutes: lateCheck.lateMinutes,
          is_early: false,
          early_minutes: 0,
          worked_minutes: 0,
          break_minutes: 0,
          status_reason: '',
          approval_status: 'pending',
        },
        { onConflict: 'user_id,date' }
      );

      if (insertErr) {
        if (isMissingColumnOrConstraint(insertErr.message)) {
          const { error: fallbackErr } = await supabase.from('attendance_logs').upsert(
            {
              user_id: profile.id,
              branch_id: profile.branch_id,
              date: today,
              punch_in_time: nowIso,
              punch_in_lat: coords?.latitude ?? null,
              punch_in_lng: coords?.longitude ?? null,
              punch_in_selfie_url: selfieUrl,
              status: legacyStatus,
              approval_status: 'pending',
            },
            { onConflict: 'user_id,date' }
          );
          if (fallbackErr) {
            console.error('[StaffWorkspace] Punch In fallback error:', fallbackErr);
            throw toReadableError('Attendance Punch-In failed', fallbackErr);
          }
        } else {
          console.error('[StaffWorkspace] Punch In error:', insertErr);
          throw toReadableError('Attendance Punch-In failed', insertErr);
        }
      }

      if (coords) {
        recordLastLocationCheckpoint(profile.id, {
          latitude: coords.latitude,
          longitude: coords.longitude,
          accuracy: coords.accuracy ?? null,
          timestampMs: Date.now(),
          label: 'Punch In',
        });
      }

      setFeedback(
        lateCheck.isLate
          ? `Punch In recorded (Late by ${lateCheck.lateMinutes}m).`
          : 'Punch In recorded successfully.'
      );
    } else {
      // Prioritize the active open attendance record (today OR yesterday within cutoff window),
      // falling back to today's completed log (e.g., split-shift Update Out) or a fresh Supabase check.
      let targetLog: AttendanceLog | null = activeOpenLog || todayLog;

      if (!targetLog) {
        const { data: openLookup } = await supabase
          .from('attendance_logs')
          .select('*, branches(id, name)')
          .eq('user_id', profile.id)
          .not('punch_in_time', 'is', null)
          .is('punch_out_time', null)
          .gte('date', yesterday)
          .order('date', { ascending: false })
          .order('punch_in_time', { ascending: false })
          .limit(1)
          .maybeSingle();

        if (
          openLookup &&
          isOpenLogStillPunchOutEligible(openLookup as AttendanceLog, attendanceRules, currentNow)
        ) {
          targetLog = openLookup as AttendanceLog;
        }
      }

      if (!targetLog) {
        throw new Error(
          'Cannot punch out because no active Punch In record was found for today or an open overnight shift.'
        );
      }

      const targetDateStr = targetLog.date;
      const targetDayShifts = sortShiftsChronologically(
        shifts.filter((s) => s.shift_date === targetDateStr)
      );

      const evaluation = computePunchOutEvaluation({
        punchInIso: targetLog.punch_in_time || nowIso,
        punchOutIso: nowIso,
        dateStr: targetDateStr,
        dayShifts: targetDayShifts,
        rules: attendanceRules,
      });

      const primaryLegacyStatus: AttendanceStatus =
        evaluation.attendanceStatus === 'invalid'
          ? 'invalid'
          : evaluation.attendanceStatus === 'half_day'
            ? 'half_day'
            : evaluation.isLate
              ? 'late'
              : 'present';

      const mergedSuspicious =
        Boolean(targetLog.is_location_suspicious) || Boolean(coords?.isSuspicious);
      const reasonParts = [
        targetLog.suspicious_reason?.trim() || '',
        coords?.suspiciousReason?.trim() ? `Punch Out: ${coords.suspiciousReason.trim()}` : '',
      ].filter(Boolean);
      const mergedSuspiciousReason = Array.from(new Set(reasonParts)).join(' · ');

      const { error: updateErr } = await supabase
        .from('attendance_logs')
        .update({
          punch_out_time: nowIso,
          punch_out_lat: coords?.latitude ?? targetLog.punch_out_lat ?? null,
          punch_out_lng: coords?.longitude ?? targetLog.punch_out_lng ?? null,
          punch_out_selfie_url: selfieUrl ?? targetLog.punch_out_selfie_url,
          punch_in_accuracy: targetLog.punch_in_accuracy ?? coords?.accuracy ?? null,
          is_location_suspicious: mergedSuspicious,
          suspicious_reason: mergedSuspiciousReason,
          status: primaryLegacyStatus,
          attendance_status: evaluation.attendanceStatus,
          is_late: evaluation.isLate,
          late_minutes: evaluation.lateMinutes,
          is_early: evaluation.isEarly,
          early_minutes: evaluation.earlyMinutes,
          worked_minutes: evaluation.workedMinutes,
          break_minutes: evaluation.breakMinutes,
          status_reason: evaluation.statusReason || '',
        })
        .eq('id', targetLog.id);

      if (updateErr) {
        if (isMissingColumnOrConstraint(updateErr.message)) {
          const compatibleStatus: AttendanceStatus =
            evaluation.attendanceStatus === 'half_day'
              ? 'half_day'
              : evaluation.isLate
                ? 'late'
                : 'present';
          const { error: fallbackErr } = await supabase
            .from('attendance_logs')
            .update({
              punch_out_time: nowIso,
              punch_out_selfie_url: selfieUrl ?? targetLog.punch_out_selfie_url,
              status: compatibleStatus,
            })
            .eq('id', targetLog.id);
          if (fallbackErr) {
            console.error('[StaffWorkspace] Punch Out fallback error:', fallbackErr);
            throw toReadableError('Attendance Punch-Out failed', fallbackErr);
          }
        } else {
          console.error('[StaffWorkspace] Punch Out error:', updateErr);
          throw toReadableError('Attendance Punch-Out failed', updateErr);
        }
      }

      if (coords) {
        recordLastLocationCheckpoint(profile.id, {
          latitude: coords.latitude,
          longitude: coords.longitude,
          accuracy: coords.accuracy ?? null,
          timestampMs: Date.now(),
          label: 'Punch Out',
        });
      }

      const workedText = formatMinutesAsDuration(evaluation.workedMinutes);
      const overnightSuffix =
        targetDateStr < today ? ` for ${formatShortDate(targetDateStr)}` : '';

      if (evaluation.attendanceStatus === 'invalid') {
        setFeedback(
          `Punch Out recorded${overnightSuffix} (${workedText}) — Marked Invalid: ${evaluation.statusReason}.`
        );
      } else if (evaluation.attendanceStatus === 'half_day') {
        setFeedback(
          `Punch Out recorded${overnightSuffix} (${workedText}) — Half Day${
            evaluation.isEarly ? ` · Early by ${evaluation.earlyMinutes}m` : ''
          }.`
        );
      } else {
        setFeedback(
          `Punch Out recorded${overnightSuffix} (${workedText}) — Full Day${
            evaluation.isEarly ? ` · Early by ${evaluation.earlyMinutes}m` : ''
          }.`
        );
      }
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

      let verifiedCoords: {
        latitude: number;
        longitude: number;
        accuracy?: number | null;
        isSuspicious?: boolean;
        suspiciousReason?: string;
      } | null = null;

      // Build prior checkpoints (localStorage last location check + recent Supabase punches) for impossible-travel check
      const priorCheckpoints: StoredLocationCheckpoint[] = [];
      const cachedPoint = getLastLocationCheckpoint(profile.id);
      if (cachedPoint) {
        priorCheckpoints.push(cachedPoint);
      }
      for (const log of recentLogs.slice(0, 5)) {
        if (
          log.punch_out_time &&
          typeof log.punch_out_lat === 'number' &&
          typeof log.punch_out_lng === 'number'
        ) {
          const parsedOutMs = new Date(log.punch_out_time).getTime();
          if (!Number.isNaN(parsedOutMs)) {
            priorCheckpoints.push({
              latitude: log.punch_out_lat,
              longitude: log.punch_out_lng,
              accuracy: log.punch_in_accuracy ?? null,
              timestampMs: parsedOutMs,
              label: 'Punch Out',
            });
          }
        }
        if (log.punch_in_lat !== null && log.punch_in_lng !== null && log.punch_in_time) {
          const parsedInMs = new Date(log.punch_in_time).getTime();
          if (!Number.isNaN(parsedInMs)) {
            priorCheckpoints.push({
              latitude: log.punch_in_lat,
              longitude: log.punch_in_lng,
              accuracy: log.punch_in_accuracy ?? null,
              timestampMs: parsedInMs,
              label: 'Punch In',
            });
          }
        }
      }

      const evaluateVerifiedPosition = (
        pos: Awaited<ReturnType<typeof sampleVerifiedGpsPosition>>
      ) => {
        const reasons = [...pos.suspiciousReasons];
        const travelCheck = detectImpossibleTravel(
          {
            latitude: pos.latitude,
            longitude: pos.longitude,
            timestampMs: pos.sampledAt,
          },
          priorCheckpoints
        );
        if (travelCheck.suspicious && travelCheck.reason) {
          reasons.push(travelCheck.reason);
        }

        // Persist this verified location check for subsequent impossible-travel checks
        recordLastLocationCheckpoint(profile.id, {
          latitude: pos.latitude,
          longitude: pos.longitude,
          accuracy: pos.accuracy,
          timestampMs: pos.sampledAt,
          label: `${action} check`,
        });

        return {
          latitude: pos.latitude,
          longitude: pos.longitude,
          accuracy: pos.accuracy,
          isSuspicious: reasons.length > 0,
          suspiciousReason: reasons.join('; '),
        };
      };

      if (requiresLocation) {
        if (!profile.branches) {
          throw new Error(
            'No branch location is assigned to your profile. Contact your administrator.'
          );
        }

        const position = await sampleVerifiedGpsPosition();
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

        verifiedCoords = evaluateVerifiedPosition(position);
      } else {
        try {
          const pos = await sampleVerifiedGpsPosition();
          verifiedCoords = evaluateVerifiedPosition(pos);
        } catch (geoErr) {
          if (geoErr instanceof FakeGpsError) {
            throw geoErr;
          }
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

  if (loading && recentLogs.length === 0) {
    return <TulsiGreenLoader message="Loading Tulsi Greens..." />;
  }

  return (
    <div className="min-h-screen bg-[#06110C] text-[#F5F5F0] sm:py-0">
      {/* Responsive Mobile-First & Tablet Landscape App Shell */}
      <div className="w-full max-w-md md:max-w-3xl lg:max-w-4xl mx-auto min-h-screen bg-[#06110C] pb-24 md:pb-28 relative md:border-x md:border-white/[0.06] md:shadow-[0_0_50px_rgba(0,0,0,0.65)]">
        {/* Global Feedback / Error Banners */}
        {(feedback || error) && (
          <div className="px-4 md:px-6 pt-3 space-y-2">
            {feedback && (
              <div className="flex items-start justify-between gap-2 p-3 rounded-xl bg-[#0D261B] border border-[#4D7C3E]/40 text-xs text-[#86EFAC]">
                <div className="flex items-start gap-2">
                  <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-[#86EFAC]" />
                  <span>{feedback}</span>
                </div>
                <button
                  type="button"
                  onClick={() => setFeedback(null)}
                  aria-label="Dismiss notification"
                  className="text-[#86EFAC]/80 hover:text-[#F5F5F0] p-0.5"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            {error && (
              <div
                role="alert"
                className="flex items-start justify-between gap-2 p-3 rounded-xl bg-[#A31C1B]/15 border border-[#A31C1B]/45 text-xs text-[#FCA5A5]"
              >
                <div className="flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{error}</span>
                </div>
                <button
                  type="button"
                  onClick={() => setError(null)}
                  aria-label="Dismiss error"
                  className="text-[#FCA5A5]/80 hover:text-[#F5F5F0] p-0.5"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
          </div>
        )}

        {/* Active Tab View */}
        <main>
          {shiftsOverlayOpen ? (
            <div className="space-y-2">
              <div className="px-4 pt-4">
                <button
                  type="button"
                  onClick={() => setShiftsOverlayOpen(false)}
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#86EFAC] hover:underline min-h-[36px]"
                >
                  <ArrowLeft className="w-4 h-4" />
                  <span>Back to More</span>
                </button>
              </div>
              <StaffShiftsTab
                shifts={shifts}
                attendanceLogs={recentLogs}
                leaveRequests={leavesEnabled ? leaveRequests : []}
                rules={attendanceRules}
                refreshing={refreshing}
                onRefresh={() => void loadStaffData(true)}
              />
            </div>
          ) : (
            <>
              {activeTab === 'home' && (
                <StaffHomeTab
                  profile={profile}
                  now={now}
                  selectedDate={selectedDate}
                  onSelectDate={setSelectedDate}
                  allLogs={recentLogs}
                  activeOpenLog={activeOpenLog}
                  shifts={shifts}
                  announcements={announcements}
                  rules={attendanceRules}
                  loading={loading}
                  busyAction={busyAction}
                  onPunchAction={handlePunchClick}
                  onNavigateTab={(tab) => {
                    setShiftsOverlayOpen(false);
                    setActiveTab(tab);
                  }}
                />
              )}

              {activeTab === 'calendar' && (
                <StaffAttendanceTab
                  logs={recentLogs}
                  shifts={shifts}
                  leaveRequests={leavesEnabled ? leaveRequests : []}
                  announcements={announcements}
                  rules={attendanceRules}
                  loading={loading}
                  onSelectDateOnHome={(dateKey) => {
                    setSelectedDate(dateKey);
                    setActiveTab('home');
                  }}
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
                    <div className="bg-[#171717] border border-white/[0.08] shadow-[0_12px_32px_rgba(0,0,0,0.45)] rounded-2xl p-8 text-center space-y-3">
                      <div className="w-12 h-12 rounded-2xl bg-[#0D261B] border border-[#4D7C3E]/35 text-[#86EFAC] flex items-center justify-center mx-auto">
                        <CalendarOff className="w-6 h-6" />
                      </div>
                      <h2 className="font-serif text-base font-bold text-[#F5F5F0]">
                        Leaves Unavailable
                      </h2>
                      <p className="text-xs text-[#9CA3AF] leading-relaxed">
                        Leaves module is currently disabled by your administrator.
                      </p>
                      <button
                        type="button"
                        onClick={() => setActiveTab('home')}
                        className="min-h-[42px] px-4 py-2 rounded-xl bg-[#A31C1B] hover:bg-[#B92423] text-[#F5F5F0] text-xs font-semibold transition-colors"
                      >
                        Return Home
                      </button>
                    </div>
                  </div>
                ))}

              {activeTab === 'announcements' && (
                <StaffAnnouncementsTab
                  announcements={announcements}
                  loading={loading}
                  refreshing={refreshing}
                  onRefresh={() => void loadStaffData(true)}
                />
              )}

              {activeTab === 'more' && (
                <StaffProfileTab
                  profile={profile}
                  companySettings={companySettings}
                  payrollsCount={payrolls.length}
                  shiftsCount={shifts.length}
                  documentsCount={documents.length}
                  lettersCount={letters.length}
                  advancesCount={advances.length}
                  onOpenShifts={() => setShiftsOverlayOpen(true)}
                  onOpenIdCard={() => setIdCardOpen(true)}
                  onOpenDocuments={() => setDocumentsOpen(true)}
                  onOpenLetters={() => setLettersOpen(true)}
                  onOpenPayslips={() => setPayslipsOpen(true)}
                  onOpenAdvances={() => setAdvancesOpen(true)}
                  onSignOut={signOut}
                />
              )}
            </>
          )}
        </main>

        {/* Fixed Rounded-Top Dark Charcoal Bottom Navigation Bar (5 Tabs, Circular Crimson Active Badge) */}
        <nav
          aria-label="Employee workspace navigation"
          className="fixed bottom-0 md:bottom-3 left-1/2 -translate-x-1/2 w-full max-w-md md:max-w-lg z-40 bg-[#171717]/95 backdrop-blur-md rounded-t-3xl md:rounded-full shadow-[0_-8px_28px_rgba(0,0,0,0.55)] md:shadow-[0_12px_36px_rgba(0,0,0,0.65)] border-t md:border border-white/[0.08] px-2 h-[72px] md:h-[64px] grid grid-cols-5 items-center"
        >
          {BOTTOM_NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const isActive = !shiftsOverlayOpen && activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setShiftsOverlayOpen(false);
                  setActiveTab(item.id);
                }}
                aria-label={item.label}
                aria-current={isActive ? 'page' : undefined}
                className="min-h-[48px] flex flex-col items-center justify-center focus:outline-none focus-visible:ring-2 focus-visible:ring-[#A31C1B]/50 rounded-2xl transition-transform active:scale-95"
              >
                <span
                  className={`flex items-center justify-center rounded-full transition-all duration-150 ${
                    isActive
                      ? 'w-11 h-11 bg-[#A31C1B] text-[#F5F5F0] shadow-md shadow-[#A31C1B]/35'
                      : 'w-10 h-10 text-[#9CA3AF] hover:text-[#F5F5F0] hover:bg-white/[0.06]'
                  }`}
                >
                  <Icon className={isActive ? 'w-5 h-5 stroke-[2.2]' : 'w-5 h-5 stroke-[1.9]'} />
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
