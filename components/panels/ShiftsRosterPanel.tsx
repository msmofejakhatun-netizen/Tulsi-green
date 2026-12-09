'use client';

import React, { useEffect, useState, useCallback, useMemo } from 'react';
import {
  CalendarDays,
  Clock,
  Plus,
  Trash2,
  Edit3,
  Loader2,
  AlertCircle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Users,
  Layers,
  X,
  Check,
  CalendarRange,
} from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { getTodayLocalDate } from '@/lib/payroll';
import { isShiftOpen } from '@/lib/attendance-rules';
import AttendanceSettingsCard from '@/components/panels/AttendanceSettingsCard';
import {
  addDaysToDateString,
  calculateDurationMinutesBetween,
  formatDurationCompact,
  formatDurationMinutes,
  formatReadableDate,
  formatShortDate,
  formatTime12h,
  getDateRangeList,
  getTotalShiftMinutes,
  getWeekStartMonday,
  parseLocalDate,
  sortShiftsChronologically,
  toLocalDateString,
} from '@/lib/staff-helpers';
import type { Branch, ShiftTemplate, StaffShift, UserProfile } from '@/types/database';

interface ShiftsRosterPanelProps {
  canManageShifts: boolean;
}

interface SlotConfig {
  mode: string; // 'custom' | 'open_shift' | shift_template.id
  name: string;
  startTime: string;
  endTime: string;
  isOpenShift?: boolean;
}

const TEMPLATE_QUICK_FILLS = [
  { label: 'Day Shift (9–6)', name: 'Day Shift', start: '09:00', end: '18:00' },
  { label: 'Morning / Afternoon', name: 'Morning / Afternoon', start: '10:30', end: '15:00' },
  { label: 'Evening Split', name: 'Evening Split', start: '18:30', end: '23:00' },
  { label: 'Afternoon – Closing', name: 'Afternoon – Closing', start: '14:30', end: '23:00' },
];

export default function ShiftsRosterPanel({ canManageShifts }: ShiftsRosterPanelProps) {
  const today = getTodayLocalDate();

  // Roster view state
  const [viewMode, setViewMode] = useState<'weekly' | 'daily'>('weekly');
  const [weekStart, setWeekStart] = useState<string>(() => getWeekStartMonday(today));
  const [dailyDate, setDailyDate] = useState<string>(today);
  const [branchFilter, setBranchFilter] = useState<string>('all');

  // Live Supabase data
  const [templates, setTemplates] = useState<ShiftTemplate[]>([]);
  const [staffList, setStaffList] = useState<UserProfile[]>([]);
  const [branches, setBranches] = useState<Branch[]>([]);
  const [shifts, setShifts] = useState<StaffShift[]>([]);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [showDutyRules, setShowDutyRules] = useState(false);

  // Step A: Template Create/Edit Modal
  const [templateModalOpen, setTemplateModalOpen] = useState(false);
  const [editingTemplate, setEditingTemplate] = useState<ShiftTemplate | null>(null);
  const [tplName, setTplName] = useState('');
  const [tplStart, setTplStart] = useState('09:00');
  const [tplEnd, setTplEnd] = useState('18:00');
  const [tplIsOpenShift, setTplIsOpenShift] = useState(false);
  const [savingTemplate, setSavingTemplate] = useState(false);
  const [deletingTemplateId, setDeletingTemplateId] = useState<string | null>(null);

  // Step B: Bulk Roster Builder state
  const [selectedStaffIds, setSelectedStaffIds] = useState<string[]>([]);
  const [assignStartDate, setAssignStartDate] = useState<string>(today);
  const [assignEndDate, setAssignEndDate] = useState<string>(today);
  const [replaceExisting, setReplaceExisting] = useState<boolean>(true);
  const [slot1, setSlot1] = useState<SlotConfig>({
    mode: 'custom',
    name: 'Morning / Afternoon',
    startTime: '10:30',
    endTime: '15:00',
  });
  const [enableSplitShift, setEnableSplitShift] = useState<boolean>(false);
  const [slot2, setSlot2] = useState<SlotConfig>({
    mode: 'custom',
    name: 'Evening Split',
    startTime: '18:30',
    endTime: '23:00',
  });
  const [savingRoster, setSavingRoster] = useState(false);

  // Edit single assigned shift modal
  const [editingShift, setEditingShift] = useState<StaffShift | null>(null);
  const [editShiftForm, setEditShiftForm] = useState({
    shift_name: '',
    shift_date: today,
    start_time: '09:00',
    end_time: '18:00',
    branch_id: '',
    is_open_shift: false,
  });
  const [savingEditShift, setSavingEditShift] = useState(false);
  const [deletingShiftId, setDeletingShiftId] = useState<string | null>(null);

  const weekDates = useMemo(() => getDateRangeList(weekStart, 7), [weekStart]);
  const queryStartDate = viewMode === 'weekly' ? weekDates[0] : dailyDate;
  const queryEndDate = viewMode === 'weekly' ? weekDates[6] : dailyDate;

  const loadRosterData = useCallback(async () => {
    await Promise.resolve();
    setLoading(true);
    setError(null);
    try {
      const [templatesRes, usersRes, branchesRes, shiftsRes] = await Promise.all([
        supabase
          .from('shift_templates')
          .select('*')
          .order('start_time', { ascending: true }),
        supabase
          .from('users')
          .select('*, branches(id, name)')
          .eq('is_active', true)
          .order('full_name', { ascending: true }),
        supabase.from('branches').select('*').order('name', { ascending: true }),
        supabase
          .from('staff_shifts')
          .select('*, users(id, full_name, email, role, branch_id), branches(id, name)')
          .gte('shift_date', queryStartDate)
          .lte('shift_date', queryEndDate)
          .order('shift_date', { ascending: true })
          .order('start_time', { ascending: true }),
      ]);

      if (usersRes.error) throw usersRes.error;
      if (branchesRes.error) throw branchesRes.error;
      if (shiftsRes.error) throw shiftsRes.error;

      if (templatesRes.error) {
        setTemplates([]);
        setError(
          `Shift templates table not found (${templatesRes.error.message}). Run the latest supabase/migration.sql to enable Shift Templates and multi/split shifts.`
        );
      } else {
        const loadedTemplates = (templatesRes.data as ShiftTemplate[]) ?? [];
        setTemplates(loadedTemplates);

        // Auto-select first template for Slot 1 if currently untouched default & templates exist
        if (loadedTemplates.length > 0) {
          setSlot1((prev) => {
            if (prev.mode !== 'custom' && loadedTemplates.some((t) => t.id === prev.mode)) {
              return prev;
            }
            if (prev.mode === 'custom' && prev.name === 'Morning / Afternoon') {
              const first = loadedTemplates[0];
              return {
                mode: first.id,
                name: first.name,
                startTime: first.start_time,
                endTime: first.end_time,
              };
            }
            return prev;
          });
          if (loadedTemplates.length > 1) {
            setSlot2((prev) => {
              if (prev.mode !== 'custom' && loadedTemplates.some((t) => t.id === prev.mode)) {
                return prev;
              }
              if (prev.mode === 'custom' && prev.name === 'Evening Split') {
                const second = loadedTemplates[1];
                return {
                  mode: second.id,
                  name: second.name,
                  startTime: second.start_time,
                  endTime: second.end_time,
                };
              }
              return prev;
            });
          }
        }
      }

      const loadedUsers = (usersRes.data as UserProfile[]) ?? [];
      setStaffList(loadedUsers);
      setBranches((branchesRes.data as Branch[]) ?? []);
      setShifts(sortShiftsChronologically((shiftsRes.data as StaffShift[]) ?? []));
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Unable to load shifts and templates. Run the updated supabase/migration.sql.'
      );
    } finally {
      setLoading(false);
    }
  }, [queryStartDate, queryEndDate]);

  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => {
      if (active) return loadRosterData();
    });
    return () => {
      active = false;
    };
  }, [loadRosterData]);

  // Filtered staff by branch
  const filteredStaff = useMemo(
    () =>
      staffList.filter((u) => branchFilter === 'all' || u.branch_id === branchFilter),
    [staffList, branchFilter]
  );

  // Filtered shifts by branch
  const filteredShifts = useMemo(() => {
    const allowedIds = new Set(filteredStaff.map((u) => u.id));
    return shifts.filter((s) => branchFilter === 'all' || allowedIds.has(s.user_id));
  }, [shifts, filteredStaff, branchFilter]);

  // Lookup map: `${userId}__${dateStr}` -> chronologically sorted shifts[]
  const shiftsByUserDate = useMemo(() => {
    const map = new Map<string, StaffShift[]>();
    for (const s of filteredShifts) {
      const key = `${s.user_id}__${s.shift_date}`;
      const existing = map.get(key) || [];
      existing.push(s);
      map.set(key, existing);
    }
    for (const [key, list] of map.entries()) {
      map.set(key, sortShiftsChronologically(list));
    }
    return map;
  }, [filteredShifts]);

  // Grouped daily entries for Daily List view
  const groupedDailyEntries = useMemo(() => {
    const groups: Array<{
      key: string;
      userId: string;
      date: string;
      employeeName: string;
      role: string;
      branchName: string;
      shifts: StaffShift[];
      totalMinutes: number;
    }> = [];

    for (const [key, list] of shiftsByUserDate.entries()) {
      const first = list[0];
      const staffMatch = staffList.find((u) => u.id === first.user_id);
      groups.push({
        key,
        userId: first.user_id,
        date: first.shift_date,
        employeeName: staffMatch?.full_name || first.users?.full_name || 'Employee',
        role: staffMatch?.role || first.users?.role || 'staff',
        branchName:
          first.branches?.name || staffMatch?.branches?.name || 'Unassigned Branch',
        shifts: list,
        totalMinutes: getTotalShiftMinutes(list),
      });
    }

    return groups.sort((a, b) => {
      if (a.date !== b.date) return a.date.localeCompare(b.date);
      return a.employeeName.localeCompare(b.employeeName);
    });
  }, [shiftsByUserDate, staffList]);

  // KPI metrics
  const splitShiftDayCount = useMemo(() => {
    let count = 0;
    for (const list of shiftsByUserDate.values()) {
      if (list.length > 1) count += 1;
    }
    return count;
  }, [shiftsByUserDate]);

  // Resolve slot details (either template, open shift, or custom)
  const resolveSlot = (slot: SlotConfig) => {
    if (slot.mode === 'open_shift' || slot.isOpenShift) {
      return {
        template_id: null,
        name: 'Open Shift',
        startTime: '00:00',
        endTime: '23:59',
        durationMinutes: 480,
        isOpenShift: true,
      };
    }
    if (slot.mode !== 'custom') {
      const tpl = templates.find((t) => t.id === slot.mode);
      if (tpl) {
        const openFlag = Boolean(tpl.is_open_shift) || tpl.name.trim().toLowerCase() === 'open shift';
        return {
          template_id: tpl.id,
          name: tpl.name,
          startTime: tpl.start_time,
          endTime: tpl.end_time,
          durationMinutes: tpl.duration_minutes,
          isOpenShift: openFlag,
        };
      }
    }
    const durationMinutes = calculateDurationMinutesBetween(slot.startTime, slot.endTime);
    return {
      template_id: null,
      name: slot.name.trim() || 'Custom Shift',
      startTime: slot.startTime,
      endTime: slot.endTime,
      durationMinutes,
      isOpenShift: slot.name.trim().toLowerCase() === 'open shift',
    };
  };

  const resolvedSlot1 = resolveSlot(slot1);
  const resolvedSlot2 = enableSplitShift ? resolveSlot(slot2) : null;
  const combinedDailyMinutes =
    resolvedSlot1.durationMinutes + (resolvedSlot2 ? resolvedSlot2.durationMinutes : 0);

  // Step A Handlers: Shift Templates CRUD
  const openCreateTemplate = () => {
    setEditingTemplate(null);
    setTplName('');
    setTplStart('09:00');
    setTplEnd('18:00');
    setTplIsOpenShift(false);
    setTemplateModalOpen(true);
  };

  const openEditTemplate = (tpl: ShiftTemplate) => {
    setEditingTemplate(tpl);
    setTplName(tpl.name);
    setTplStart(tpl.start_time);
    setTplEnd(tpl.end_time);
    setTplIsOpenShift(Boolean(tpl.is_open_shift) || tpl.name.trim().toLowerCase() === 'open shift');
    setTemplateModalOpen(true);
  };

  const handleSaveTemplate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canManageShifts) return;
    const trimmed = tplIsOpenShift ? 'Open Shift' : tplName.trim();
    if (!trimmed) {
      setError('Enter a shift template name.');
      return;
    }
    const startVal = tplIsOpenShift ? '00:00' : tplStart;
    const endVal = tplIsOpenShift ? '23:59' : tplEnd;
    const durationMinutes = tplIsOpenShift
      ? 480
      : calculateDurationMinutesBetween(startVal, endVal);
    if (durationMinutes <= 0) {
      setError('End time must produce a valid positive shift duration.');
      return;
    }

    setSavingTemplate(true);
    setError(null);
    setFeedback(null);
    try {
      if (editingTemplate) {
        const { error: updateErr } = await supabase
          .from('shift_templates')
          .update({
            name: trimmed,
            start_time: startVal,
            end_time: endVal,
            duration_minutes: durationMinutes,
            is_open_shift: tplIsOpenShift,
          })
          .eq('id', editingTemplate.id);
        if (updateErr) {
          if (updateErr.message.includes('is_open_shift')) {
            const { error: fallbackErr } = await supabase
              .from('shift_templates')
              .update({
                name: trimmed,
                start_time: startVal,
                end_time: endVal,
                duration_minutes: durationMinutes,
              })
              .eq('id', editingTemplate.id);
            if (fallbackErr) throw fallbackErr;
          } else {
            throw updateErr;
          }
        }
        setFeedback(`Updated shift template "${trimmed}".`);
      } else {
        const { error: insertErr } = await supabase.from('shift_templates').insert({
          name: trimmed,
          start_time: startVal,
          end_time: endVal,
          duration_minutes: durationMinutes,
          is_open_shift: tplIsOpenShift,
        });
        if (insertErr) {
          if (insertErr.message.includes('is_open_shift')) {
            const { error: fallbackErr } = await supabase.from('shift_templates').insert({
              name: trimmed,
              start_time: startVal,
              end_time: endVal,
              duration_minutes: durationMinutes,
            });
            if (fallbackErr) throw fallbackErr;
          } else {
            throw insertErr;
          }
        }
        setFeedback(`Created shift template "${trimmed}".`);
      }

      setTemplateModalOpen(false);
      await loadRosterData();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Unable to save shift template. Ensure supabase/migration.sql has been executed.'
      );
    } finally {
      setSavingTemplate(false);
    }
  };

  const handleDeleteTemplate = async (tpl: ShiftTemplate) => {
    if (!canManageShifts) return;
    setDeletingTemplateId(tpl.id);
    setError(null);
    setFeedback(null);
    try {
      const { error: delErr } = await supabase
        .from('shift_templates')
        .delete()
        .eq('id', tpl.id);
      if (delErr) throw delErr;
      setFeedback(`Deleted shift template "${tpl.name}".`);
      await loadRosterData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to delete shift template.');
    } finally {
      setDeletingTemplateId(null);
    }
  };

  // Step B Handlers: Bulk Multi / Split-Shift Roster Assignment
  const toggleStaffSelection = (userId: string) => {
    setSelectedStaffIds((prev) =>
      prev.includes(userId) ? prev.filter((id) => id !== userId) : [...prev, userId]
    );
  };

  const handleSelectAllFiltered = () => {
    setSelectedStaffIds(filteredStaff.map((u) => u.id));
  };

  const handleClearSelection = () => {
    setSelectedStaffIds([]);
  };

  const handleAssignBulkRoster = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canManageShifts) return;
    setError(null);
    setFeedback(null);

    if (selectedStaffIds.length === 0) {
      setError('Select at least one employee to assign shifts.');
      return;
    }

    if (assignEndDate < assignStartDate) {
      setError('End date must be on or after start date.');
      return;
    }

    const start = parseLocalDate(assignStartDate);
    const end = parseLocalDate(assignEndDate);
    const daySpan = Math.floor((end.getTime() - start.getTime()) / 86400000) + 1;
    if (daySpan > 31) {
      setError('Assign up to 31 days at a time.');
      return;
    }

    if (
      resolvedSlot2 &&
      resolvedSlot1.startTime === resolvedSlot2.startTime &&
      resolvedSlot1.endTime === resolvedSlot2.endTime
    ) {
      setError('Shift 1 and Shift 2 cannot have the exact same start and end time.');
      return;
    }

    const activeSlots = resolvedSlot2
      ? sortShiftsChronologically([
          { ...resolvedSlot1, start_time: resolvedSlot1.startTime },
          { ...resolvedSlot2, start_time: resolvedSlot2.startTime },
        ])
      : [{ ...resolvedSlot1, start_time: resolvedSlot1.startTime }];

    const dateList = Array.from({ length: daySpan }, (_, idx) =>
      toLocalDateString(new Date(start.getFullYear(), start.getMonth(), start.getDate() + idx))
    );

    const rowsToSave: Array<{
      user_id: string;
      branch_id: string | null;
      template_id: string | null;
      shift_name: string;
      shift_date: string;
      start_time: string;
      end_time: string;
      duration_minutes: number;
      shift_order: number;
      is_open_shift: boolean;
    }> = [];

    for (const userId of selectedStaffIds) {
      const emp = staffList.find((u) => u.id === userId);
      for (const dateStr of dateList) {
        activeSlots.forEach((slot, idx) => {
          rowsToSave.push({
            user_id: userId,
            branch_id: emp?.branch_id ?? null,
            template_id: slot.template_id,
            shift_name: slot.name,
            shift_date: dateStr,
            start_time: slot.startTime,
            end_time: slot.endTime,
            duration_minutes: slot.durationMinutes,
            shift_order: idx + 1,
            is_open_shift: Boolean(slot.isOpenShift),
          });
        });
      }
    }

    setSavingRoster(true);
    try {
      if (replaceExisting) {
        const { error: delErr } = await supabase
          .from('staff_shifts')
          .delete()
          .in('user_id', selectedStaffIds)
          .gte('shift_date', assignStartDate)
          .lte('shift_date', assignEndDate);
        if (delErr) throw delErr;
      }

      let upsertErr = (
        await supabase
          .from('staff_shifts')
          .upsert(rowsToSave, { onConflict: 'user_id,shift_date,start_time,end_time' })
      ).error;

      if (upsertErr && upsertErr.message.includes('is_open_shift')) {
        const compatRows = rowsToSave.map((row) => {
          const { is_open_shift: _omit, ...rest } = row;
          void _omit;
          return rest;
        });
        upsertErr = (
          await supabase
            .from('staff_shifts')
            .upsert(compatRows, { onConflict: 'user_id,shift_date,start_time,end_time' })
        ).error;
      }

      if (upsertErr) {
        if (upsertErr.message.includes('staff_shifts_user_id_shift_date_key')) {
          throw new Error(
            'Your database still has the legacy 1-shift-per-day constraint. Run the updated supabase/migration.sql (Section 15) in Supabase SQL Editor to enable split shifts.'
          );
        }
        throw upsertErr;
      }

      setFeedback(
        `Assigned ${rowsToSave.length} shift ${rowsToSave.length === 1 ? 'entry' : 'entries'} across ${selectedStaffIds.length} ${selectedStaffIds.length === 1 ? 'employee' : 'employees'} (${daySpan} ${daySpan === 1 ? 'day' : 'days'}).`
      );

      // Jump roster view to include assigned date if outside current view
      if (viewMode === 'weekly') {
        if (assignStartDate < weekDates[0] || assignStartDate > weekDates[6]) {
          setWeekStart(getWeekStartMonday(assignStartDate));
        }
      } else if (dailyDate !== assignStartDate) {
        setDailyDate(assignStartDate);
      }

      await loadRosterData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to assign roster shifts.');
    } finally {
      setSavingRoster(false);
    }
  };

  // Single shift Edit / Delete handlers
  const openEditShift = (shift: StaffShift) => {
    setEditingShift(shift);
    setEditShiftForm({
      shift_name: shift.shift_name,
      shift_date: shift.shift_date,
      start_time: shift.start_time,
      end_time: shift.end_time,
      branch_id: shift.branch_id || '',
      is_open_shift: isShiftOpen(shift),
    });
  };

  const handleSaveEditedShift = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingShift || !canManageShifts) return;
    setSavingEditShift(true);
    setError(null);
    setFeedback(null);
    try {
      const startVal = editShiftForm.is_open_shift ? '00:00' : editShiftForm.start_time;
      const endVal = editShiftForm.is_open_shift ? '23:59' : editShiftForm.end_time;
      const durationMinutes = editShiftForm.is_open_shift
        ? 480
        : calculateDurationMinutesBetween(startVal, endVal);
      const shiftNameVal = editShiftForm.is_open_shift
        ? 'Open Shift'
        : editShiftForm.shift_name.trim() || 'Shift';

      let updateErr = (
        await supabase
          .from('staff_shifts')
          .update({
            shift_name: shiftNameVal,
            shift_date: editShiftForm.shift_date,
            start_time: startVal,
            end_time: endVal,
            duration_minutes: durationMinutes,
            branch_id: editShiftForm.branch_id || null,
            is_open_shift: editShiftForm.is_open_shift,
          })
          .eq('id', editingShift.id)
      ).error;

      if (updateErr && updateErr.message.includes('is_open_shift')) {
        updateErr = (
          await supabase
            .from('staff_shifts')
            .update({
              shift_name: shiftNameVal,
              shift_date: editShiftForm.shift_date,
              start_time: startVal,
              end_time: endVal,
              duration_minutes: durationMinutes,
              branch_id: editShiftForm.branch_id || null,
            })
            .eq('id', editingShift.id)
        ).error;
      }

      if (updateErr) throw updateErr;
      setEditingShift(null);
      setFeedback('Shift updated.');
      await loadRosterData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update shift.');
    } finally {
      setSavingEditShift(false);
    }
  };

  const handleDeleteShift = async (shiftId: string) => {
    if (!canManageShifts) return;
    setDeletingShiftId(shiftId);
    setError(null);
    try {
      const { error: delErr } = await supabase.from('staff_shifts').delete().eq('id', shiftId);
      if (delErr) throw delErr;
      await loadRosterData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to delete shift.');
    } finally {
      setDeletingShiftId(null);
    }
  };

  const handleQuickPrefillCell = (userId: string, dateStr: string) => {
    setSelectedStaffIds([userId]);
    setAssignStartDate(dateStr);
    setAssignEndDate(dateStr);
    const builderEl = document.getElementById('bulk-roster-builder');
    builderEl?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  };

  const handleSlotModeChange = (slotNum: 1 | 2, value: string) => {
    const updater = slotNum === 1 ? setSlot1 : setSlot2;
    if (value === 'open_shift') {
      updater({
        mode: 'open_shift',
        name: 'Open Shift',
        startTime: '00:00',
        endTime: '23:59',
        isOpenShift: true,
      });
      return;
    }
    if (value === 'custom') {
      updater((prev) => ({
        ...prev,
        mode: 'custom',
        isOpenShift: false,
        name: prev.name === 'Open Shift' ? 'Day Shift' : prev.name,
        startTime: prev.startTime === '00:00' ? '09:00' : prev.startTime,
        endTime: prev.endTime === '23:59' ? '18:00' : prev.endTime,
      }));
      return;
    }
    const tpl = templates.find((t) => t.id === value);
    if (tpl) {
      updater({
        mode: tpl.id,
        name: tpl.name,
        startTime: tpl.start_time,
        endTime: tpl.end_time,
        isOpenShift: Boolean(tpl.is_open_shift) || tpl.name.trim().toLowerCase() === 'open shift',
      });
    }
  };

  const tplPreviewDuration = calculateDurationMinutesBetween(tplStart, tplEnd);

  const assignDaySpan = useMemo(() => {
    if (!assignStartDate || !assignEndDate || assignEndDate < assignStartDate) return 0;
    const s = parseLocalDate(assignStartDate);
    const e = parseLocalDate(assignEndDate);
    return Math.floor((e.getTime() - s.getTime()) / 86400000) + 1;
  }, [assignStartDate, assignEndDate]);

  return (
    <div className="space-y-6">
      {/* Payroll-Style Controls & Summary Strip */}
      <div className="bg-[#171717] border border-white/[0.08] rounded-xl p-4 flex flex-col xl:flex-row xl:items-center justify-between gap-4 shadow-[0_10px_28px_rgba(0,0,0,0.4)]">
        <div className="flex flex-wrap items-end gap-3">
          <div>
            <label className="block text-[11px] font-medium text-[#9CA3AF] mb-1">
              Roster View
            </label>
            <div className="inline-flex items-center gap-1 p-1 bg-[#0D1410] border border-white/[0.06] rounded-lg">
              <button
                type="button"
                onClick={() => setViewMode('weekly')}
                className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap ${
                  viewMode === 'weekly'
                    ? 'bg-[#A31C1B] text-[#F5F5F0] shadow-xs'
                    : 'text-[#9CA3AF] hover:text-[#F5F5F0]'
                }`}
              >
                Weekly Matrix
              </button>
              <button
                type="button"
                onClick={() => setViewMode('daily')}
                className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap ${
                  viewMode === 'daily'
                    ? 'bg-[#A31C1B] text-[#F5F5F0] shadow-xs'
                    : 'text-[#9CA3AF] hover:text-[#F5F5F0]'
                }`}
              >
                Daily List
              </button>
            </div>
          </div>

          {viewMode === 'weekly' ? (
            <div>
              <label className="block text-[11px] font-medium text-[#9CA3AF] mb-1">
                Roster Week
              </label>
              <div className="inline-flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => setWeekStart((prev) => addDaysToDateString(prev, -7))}
                  aria-label="Previous week"
                  className="h-[34px] w-[34px] flex items-center justify-center rounded-lg border border-white/[0.08] bg-white/[0.05] hover:bg-white/[0.1] text-[#D1D5DB] transition-colors"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <span className="px-3 h-[34px] inline-flex items-center rounded-lg border border-white/[0.08] bg-[#0D1410] text-xs font-mono tabular-nums font-semibold text-[#F5F5F0] whitespace-nowrap">
                  {formatShortDate(weekDates[0])} – {formatShortDate(weekDates[6])}
                </span>
                <button
                  type="button"
                  onClick={() => setWeekStart((prev) => addDaysToDateString(prev, 7))}
                  aria-label="Next week"
                  className="h-[34px] w-[34px] flex items-center justify-center rounded-lg border border-white/[0.08] bg-white/[0.05] hover:bg-white/[0.1] text-[#D1D5DB] transition-colors"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => setWeekStart(getWeekStartMonday(today))}
                  className="h-[34px] px-2.5 rounded-lg bg-[#0F3322] border border-[#4D7C3E]/40 hover:bg-[#1F5E3B] text-[#6EE7B7] hover:text-[#F5F5F0] text-xs font-semibold transition-colors whitespace-nowrap"
                >
                  This Week
                </button>
              </div>
            </div>
          ) : (
            <div>
              <label className="block text-[11px] font-medium text-[#9CA3AF] mb-1">
                Roster Date
              </label>
              <div className="inline-flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => setDailyDate((prev) => addDaysToDateString(prev, -1))}
                  aria-label="Previous day"
                  className="h-[34px] w-[34px] flex items-center justify-center rounded-lg border border-white/[0.08] bg-white/[0.05] hover:bg-white/[0.1] text-[#D1D5DB] transition-colors"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <input
                  type="date"
                  value={dailyDate}
                  onChange={(e) => setDailyDate(e.target.value)}
                  className="h-[34px] px-2.5 text-xs font-mono tabular-nums bg-[#0D1410] border border-[#F5F5F0]/14 text-[#F5F5F0] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#4D7C3E]/30 focus:border-[#4D7C3E]"
                />
                <button
                  type="button"
                  onClick={() => setDailyDate((prev) => addDaysToDateString(prev, 1))}
                  aria-label="Next day"
                  className="h-[34px] w-[34px] flex items-center justify-center rounded-lg border border-white/[0.08] bg-white/[0.05] hover:bg-white/[0.1] text-[#D1D5DB] transition-colors"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => setDailyDate(today)}
                  className="h-[34px] px-2.5 rounded-lg bg-[#0F3322] border border-[#4D7C3E]/40 hover:bg-[#1F5E3B] text-[#6EE7B7] hover:text-[#F5F5F0] text-xs font-semibold transition-colors whitespace-nowrap"
                >
                  Today
                </button>
              </div>
            </div>
          )}

          <div>
            <label className="block text-[11px] font-medium text-[#9CA3AF] mb-1">
              Branch Filter
            </label>
            <select
              value={branchFilter}
              onChange={(e) => setBranchFilter(e.target.value)}
              className="h-[34px] px-3 text-xs bg-[#0D1410] border border-[#F5F5F0]/14 rounded-lg text-[#F5F5F0] focus:outline-none focus:ring-2 focus:ring-[#4D7C3E]/30 focus:border-[#4D7C3E]"
            >
              <option value="all" className="bg-[#171717] text-[#F5F5F0]">
                All Branches
              </option>
              {branches.map((b) => (
                <option key={b.id} value={b.id} className="bg-[#171717] text-[#F5F5F0]">
                  {b.name}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-4 text-right shrink-0">
          {canManageShifts && (
            <button
              type="button"
              onClick={() => setShowDutyRules((prev) => !prev)}
              className={`h-[34px] px-3 rounded-lg text-xs font-semibold border transition-colors whitespace-nowrap ${
                showDutyRules
                  ? 'bg-[#A31C1B] text-[#F5F5F0] border-[#A31C1B]'
                  : 'bg-[#0F3322] text-[#6EE7B7] border-[#4D7C3E]/40 hover:bg-[#1F5E3B] hover:text-[#F5F5F0]'
              }`}
            >
              {showDutyRules ? 'Hide Duty Rules' : 'Duty Hour Rules'}
            </button>
          )}
          <div>
            <p className="text-[11px] text-[#9CA3AF]">Templates</p>
            <p className="text-base font-bold font-mono tabular-nums text-[#F5F5F0]">
              {templates.length}
            </p>
          </div>
          <div className="pl-4 border-l border-white/[0.08]">
            <p className="text-[11px] text-[#9CA3AF]">Assigned Shifts</p>
            <p className="text-base font-bold font-mono tabular-nums text-[#6EE7B7]">
              {filteredShifts.length}
            </p>
          </div>
          <div className="pl-4 border-l border-white/[0.08]">
            <p className="text-[11px] text-[#9CA3AF]">Split-Shift Days</p>
            <p className="text-base font-bold font-mono tabular-nums text-[#F5F5F0]">
              {splitShiftDayCount}
            </p>
          </div>
        </div>
      </div>

      {showDutyRules && <AttendanceSettingsCard canEdit={canManageShifts} />}

      {feedback && (
        <div className="flex items-center gap-2 p-3.5 rounded-xl bg-[#0F3322] border border-[#4D7C3E]/40 text-xs text-[#86EFAC]">
          <CheckCircle2 className="w-4 h-4 text-[#6EE7B7] shrink-0" />
          <span>{feedback}</span>
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="flex items-start gap-2 p-3.5 rounded-xl bg-[#A31C1B]/20 border border-[#A31C1B]/45 text-xs text-[#FCA5A5]"
        >
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}

      {/* STEP A: Shift Templates Library */}
      <section className="bg-[#171717] border border-white/[0.08] rounded-xl overflow-hidden shadow-[0_10px_28px_rgba(0,0,0,0.4)]">
        <div className="px-5 py-4 border-b border-white/[0.08] bg-[#0D1410] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="font-serif text-sm font-bold text-[#F5F5F0]">
              01. Shift Templates
            </h2>
            <p className="text-xs text-[#9CA3AF] mt-0.5">
              Reusable shift presets with auto-calculated durations for single or split-shift rosters
            </p>
          </div>
          {canManageShifts && (
            <button
              type="button"
              onClick={openCreateTemplate}
              className="min-h-[38px] px-3.5 py-1.5 rounded-lg bg-[#A31C1B] hover:bg-[#B92423] text-[#F5F5F0] text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 w-fit"
            >
              <Plus className="w-4 h-4" />
              <span>New Shift Template</span>
            </button>
          )}
        </div>

        <div className="p-5">
          {loading ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {[1, 2, 3].map((i) => (
                <div key={i} className="h-20 bg-white/[0.05] border border-white/[0.06] rounded-xl animate-pulse" />
              ))}
            </div>
          ) : templates.length === 0 ? (
            <div className="border border-dashed border-white/[0.12] bg-[#0D1410]/40 rounded-xl p-6 text-center space-y-2.5">
              <Clock className="w-7 h-7 text-[#6B7280] mx-auto" />
              <p className="text-sm font-semibold text-[#F5F5F0]">No shift templates yet</p>
              <p className="text-xs text-[#9CA3AF] max-w-md mx-auto">
                Create presets like Morning/Afternoon (10:30 AM – 3:00 PM), Evening Split (6:30 PM –
                11:00 PM), or Afternoon–Closing (2:30 PM – 11:00 PM) to assign shifts faster.
              </p>
              {canManageShifts && (
                <button
                  type="button"
                  onClick={openCreateTemplate}
                  className="mt-1 inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#A31C1B] hover:bg-[#B92423] text-[#F5F5F0] text-xs font-semibold transition-colors"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Create First Template</span>
                </button>
              )}
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {templates.map((tpl) => (
                <div
                  key={tpl.id}
                  className="border border-white/[0.08] rounded-xl p-4 flex items-start justify-between gap-3 bg-[#0D1410] hover:border-[#4D7C3E]/50 transition-colors"
                >
                  <div className="min-w-0 space-y-1">
                    <p className="text-sm font-bold text-[#F5F5F0] truncate">{tpl.name}</p>
                    <p className="text-xs font-mono tabular-nums text-[#D1D5DB]">
                      {formatTime12h(tpl.start_time)} – {formatTime12h(tpl.end_time)}
                    </p>
                    <p className="text-xs font-mono tabular-nums font-semibold text-[#6EE7B7]">
                      {formatDurationMinutes(tpl.duration_minutes)}
                    </p>
                  </div>

                  {canManageShifts && (
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => openEditTemplate(tpl)}
                        aria-label={`Edit ${tpl.name}`}
                        className="p-1.5 rounded-lg text-[#9CA3AF] hover:text-[#6EE7B7] hover:bg-[#0F3322] transition-colors"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={deletingTemplateId === tpl.id}
                        onClick={() => handleDeleteTemplate(tpl)}
                        aria-label={`Delete ${tpl.name}`}
                        className="p-1.5 rounded-lg text-[#9CA3AF] hover:text-[#FCA5A5] hover:bg-[#A31C1B]/20 transition-colors disabled:opacity-50"
                      >
                        {deletingTemplateId === tpl.id ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Trash2 className="w-3.5 h-3.5" />
                        )}
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </section>

      {/* STEP B: Bulk Roster Builder (Multi-Employee + Single or Split Shifts) */}
      {canManageShifts && (
        <section
          id="bulk-roster-builder"
          className="bg-[#171717] border border-white/[0.08] rounded-xl overflow-hidden shadow-[0_10px_28px_rgba(0,0,0,0.4)]"
        >
          <div className="px-5 py-4 border-b border-white/[0.08] bg-[#0D1410] flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <h2 className="font-serif text-sm font-bold text-[#F5F5F0]">
                02. Assign Shifts &amp; Bulk Roster Builder
              </h2>
              <p className="text-xs text-[#9CA3AF] mt-0.5">
                Select one or more staff, choose a date or range, and assign 1 continuous shift or 2 split shifts on the same day
              </p>
            </div>
            <span className="text-xs font-mono tabular-nums font-semibold text-[#6EE7B7]">
              Daily Total: {formatDurationMinutes(combinedDailyMinutes)}
            </span>
          </div>

          <form onSubmit={handleAssignBulkRoster} className="p-5 space-y-5">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              {/* Left 5 cols: Multi-Employee Selector */}
              <div className="lg:col-span-5 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <label className="text-xs font-bold text-[#F5F5F0] inline-flex items-center gap-1.5">
                    <Users className="w-3.5 h-3.5 text-[#6EE7B7]" />
                    <span>
                      Select Employees ({selectedStaffIds.length} / {filteredStaff.length})
                    </span>
                  </label>
                  <div className="flex items-center gap-2 text-[11px] font-semibold">
                    <button
                      type="button"
                      onClick={handleSelectAllFiltered}
                      className="text-[#86EFAC] hover:text-[#6EE7B7]"
                    >
                      Select All
                    </button>
                    <span className="text-white/20">/</span>
                    <button
                      type="button"
                      onClick={handleClearSelection}
                      className="text-[#9CA3AF] hover:text-[#F5F5F0]"
                    >
                      Clear
                    </button>
                  </div>
                </div>

                <div className="bg-[#0D1410] border border-white/[0.08] rounded-xl max-h-60 overflow-y-auto divide-y divide-white/[0.06]">
                  {filteredStaff.length === 0 ? (
                    <div className="p-4 text-xs text-[#9CA3AF] text-center">
                      No active employees found for this branch filter.
                    </div>
                  ) : (
                    filteredStaff.map((emp) => {
                      const checked = selectedStaffIds.includes(emp.id);
                      return (
                        <label
                          key={emp.id}
                          className={`flex items-center justify-between gap-3 px-3.5 py-2.5 cursor-pointer text-xs transition-colors ${
                            checked ? 'bg-[#0F3322]/65' : 'hover:bg-white/[0.03]'
                          }`}
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => toggleStaffSelection(emp.id)}
                              className="w-4 h-4 rounded border-white/20 bg-[#171717] accent-[#1F5E3B]"
                            />
                            <div className="min-w-0">
                              <p className="font-semibold text-[#F5F5F0] truncate">
                                {emp.full_name}
                              </p>
                              <p className="text-[11px] text-[#9CA3AF] capitalize truncate">
                                {emp.role}
                                {emp.branches?.name ? ` · ${emp.branches.name}` : ''}
                              </p>
                            </div>
                          </div>
                          {checked && <Check className="w-3.5 h-3.5 text-[#6EE7B7] shrink-0" />}
                        </label>
                      );
                    })
                  )}
                </div>
              </div>

              {/* Right 7 cols: Date Range + Shift 1 & Optional Split Shift 2 */}
              <div className="lg:col-span-7 space-y-4">
                {/* Date / Multi-day range */}
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label className="text-xs font-bold text-[#F5F5F0] inline-flex items-center gap-1.5">
                      <CalendarRange className="w-3.5 h-3.5 text-[#6EE7B7]" />
                      <span>Date or Date Range</span>
                    </label>
                    <div className="flex items-center gap-1.5 text-[11px] font-semibold">
                      <button
                        type="button"
                        onClick={() => {
                          setAssignStartDate(today);
                          setAssignEndDate(today);
                        }}
                        className="px-2 py-1 rounded-md bg-white/[0.06] hover:bg-white/[0.12] text-[#D1D5DB] transition-colors"
                      >
                        Today
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          const tmr = addDaysToDateString(today, 1);
                          setAssignStartDate(tmr);
                          setAssignEndDate(tmr);
                        }}
                        className="px-2 py-1 rounded-md bg-white/[0.06] hover:bg-white/[0.12] text-[#D1D5DB] transition-colors"
                      >
                        Tomorrow
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setAssignStartDate(weekDates[0]);
                          setAssignEndDate(weekDates[6]);
                        }}
                        className="px-2 py-1 rounded-md bg-[#0F3322] border border-[#4D7C3E]/40 hover:bg-[#1F5E3B] text-[#6EE7B7] hover:text-[#F5F5F0] transition-colors"
                      >
                        Current Week (7d)
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <span className="block text-[11px] text-[#9CA3AF] mb-1">From Date</span>
                      <input
                        type="date"
                        required
                        value={assignStartDate}
                        onChange={(e) => {
                          setAssignStartDate(e.target.value);
                          if (e.target.value > assignEndDate) setAssignEndDate(e.target.value);
                        }}
                        className="w-full px-3 py-2 text-xs font-mono tabular-nums bg-[#0D1410] border border-[#F5F5F0]/14 text-[#F5F5F0] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#4D7C3E]/30 focus:border-[#4D7C3E]"
                      />
                    </div>
                    <div>
                      <span className="block text-[11px] text-[#9CA3AF] mb-1">To Date</span>
                      <input
                        type="date"
                        required
                        min={assignStartDate}
                        value={assignEndDate}
                        onChange={(e) => setAssignEndDate(e.target.value)}
                        className="w-full px-3 py-2 text-xs font-mono tabular-nums bg-[#0D1410] border border-[#F5F5F0]/14 text-[#F5F5F0] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#4D7C3E]/30 focus:border-[#4D7C3E]"
                      />
                    </div>
                  </div>
                </div>

                {/* Shift 1 Slot */}
                <div className="border border-white/[0.08] rounded-xl p-3.5 space-y-3 bg-[#0D1410]">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-[#F5F5F0]">Shift 1 (Primary)</span>
                    <span className="text-xs font-mono tabular-nums font-semibold text-[#6EE7B7]">
                      {resolvedSlot1.isOpenShift
                        ? 'Open Shift · Flexible Timing'
                        : `${formatTime12h(resolvedSlot1.startTime)} – ${formatTime12h(resolvedSlot1.endTime)} · ${formatDurationCompact(resolvedSlot1.durationMinutes)}`}
                    </span>
                  </div>

                  <select
                    aria-label="Shift 1 template or custom"
                    value={slot1.mode}
                    onChange={(e) => handleSlotModeChange(1, e.target.value)}
                    className="w-full px-3 py-2 text-xs font-medium bg-[#171717] border border-[#F5F5F0]/14 text-[#F5F5F0] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#4D7C3E]/30 focus:border-[#4D7C3E]"
                  >
                    {templates.map((tpl) => (
                      <option key={tpl.id} value={tpl.id} className="bg-[#171717] text-[#F5F5F0]">
                        {tpl.name} (
                        {tpl.is_open_shift || tpl.name.trim().toLowerCase() === 'open shift'
                          ? 'Flexible Timing'
                          : `${formatTime12h(tpl.start_time)} – ${formatTime12h(tpl.end_time)} · ${formatDurationCompact(tpl.duration_minutes)}`}
                        )
                      </option>
                    ))}
                    <option value="open_shift" className="bg-[#171717] text-[#F5F5F0]">
                      Open Shift (Flexible Timing — No Late/Early Marks)
                    </option>
                    <option value="custom" className="bg-[#171717] text-[#F5F5F0]">
                      Custom Time Slot (Fixed Start &amp; End)...
                    </option>
                  </select>

                  {slot1.mode === 'custom' && (
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                      <input
                        type="text"
                        required
                        value={slot1.name}
                        onChange={(e) => setSlot1((prev) => ({ ...prev, name: e.target.value }))}
                        placeholder="Shift Name"
                        className="px-3 py-1.5 text-xs bg-[#171717] border border-[#F5F5F0]/14 text-[#F5F5F0] placeholder:text-[#6B7280] rounded-lg focus:outline-none focus:border-[#4D7C3E]"
                      />
                      <input
                        type="time"
                        required
                        value={slot1.startTime}
                        onChange={(e) =>
                          setSlot1((prev) => ({ ...prev, startTime: e.target.value }))
                        }
                        className="px-3 py-1.5 text-xs font-mono bg-[#171717] border border-[#F5F5F0]/14 text-[#F5F5F0] rounded-lg focus:outline-none focus:border-[#4D7C3E]"
                      />
                      <input
                        type="time"
                        required
                        value={slot1.endTime}
                        onChange={(e) => setSlot1((prev) => ({ ...prev, endTime: e.target.value }))}
                        className="px-3 py-1.5 text-xs font-mono bg-[#171717] border border-[#F5F5F0]/14 text-[#F5F5F0] rounded-lg focus:outline-none focus:border-[#4D7C3E]"
                      />
                    </div>
                  )}
                </div>

                {/* Split Shift (Shift 2) Toggle & Slot */}
                {!enableSplitShift ? (
                  <button
                    type="button"
                    onClick={() => setEnableSplitShift(true)}
                    className="w-full py-2.5 px-3.5 rounded-xl border border-dashed border-[#4D7C3E]/50 bg-[#0F3322]/40 hover:bg-[#0F3322]/75 text-[#86EFAC] text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors"
                  >
                    <Layers className="w-3.5 h-3.5" />
                    <span>Add Split Shift (Shift 2 on Same Day)</span>
                  </button>
                ) : (
                  <div className="border border-[#4D7C3E]/40 rounded-xl p-3.5 space-y-3 bg-[#0F3322]/30">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold text-[#86EFAC]">
                        Shift 2 (Split Shift — Same Day)
                      </span>
                      <div className="flex items-center gap-2">
                        {resolvedSlot2 && (
                          <span className="text-xs font-mono tabular-nums font-semibold text-[#6EE7B7]">
                            {formatTime12h(resolvedSlot2.startTime)} –{' '}
                            {formatTime12h(resolvedSlot2.endTime)} ·{' '}
                            {formatDurationCompact(resolvedSlot2.durationMinutes)}
                          </span>
                        )}
                        <button
                          type="button"
                          onClick={() => setEnableSplitShift(false)}
                          aria-label="Remove split shift"
                          className="p-1 rounded-md text-[#9CA3AF] hover:text-[#FCA5A5] hover:bg-[#A31C1B]/20 transition-colors"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    <select
                      aria-label="Shift 2 template or custom"
                      value={slot2.mode}
                      onChange={(e) => handleSlotModeChange(2, e.target.value)}
                      className="w-full px-3 py-2 text-xs font-medium bg-[#171717] border border-[#F5F5F0]/14 text-[#F5F5F0] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#4D7C3E]/30 focus:border-[#4D7C3E]"
                    >
                      {templates.map((tpl) => (
                        <option key={tpl.id} value={tpl.id} className="bg-[#171717] text-[#F5F5F0]">
                          {tpl.name} ({formatTime12h(tpl.start_time)} – {formatTime12h(tpl.end_time)}{' '}
                          · {formatDurationCompact(tpl.duration_minutes)})
                        </option>
                      ))}
                      <option value="custom" className="bg-[#171717] text-[#F5F5F0]">
                        Custom Time Slot...
                      </option>
                    </select>

                    {slot2.mode === 'custom' && (
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                        <input
                          type="text"
                          required
                          value={slot2.name}
                          onChange={(e) => setSlot2((prev) => ({ ...prev, name: e.target.value }))}
                          placeholder="Shift 2 Name"
                          className="px-3 py-1.5 text-xs bg-[#171717] border border-[#F5F5F0]/14 text-[#F5F5F0] placeholder:text-[#6B7280] rounded-lg focus:outline-none focus:border-[#4D7C3E]"
                        />
                        <input
                          type="time"
                          required
                          value={slot2.startTime}
                          onChange={(e) =>
                            setSlot2((prev) => ({ ...prev, startTime: e.target.value }))
                          }
                          className="px-3 py-1.5 text-xs font-mono bg-[#171717] border border-[#F5F5F0]/14 text-[#F5F5F0] rounded-lg focus:outline-none focus:border-[#4D7C3E]"
                        />
                        <input
                          type="time"
                          required
                          value={slot2.endTime}
                          onChange={(e) =>
                            setSlot2((prev) => ({ ...prev, endTime: e.target.value }))
                          }
                          className="px-3 py-1.5 text-xs font-mono bg-[#171717] border border-[#F5F5F0]/14 text-[#F5F5F0] rounded-lg focus:outline-none focus:border-[#4D7C3E]"
                        />
                      </div>
                    )}
                  </div>
                )}

                {/* Replace vs Append + Submit */}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
                  <label className="inline-flex items-center gap-2 text-xs text-[#D1D5DB] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={replaceExisting}
                      onChange={(e) => setReplaceExisting(e.target.checked)}
                      className="w-4 h-4 rounded border-white/20 bg-[#0D1410] accent-[#1F5E3B]"
                    />
                    <span>Replace existing shifts on selected dates</span>
                  </label>

                  <button
                    type="submit"
                    disabled={savingRoster || selectedStaffIds.length === 0 || assignDaySpan <= 0}
                    className="min-h-[42px] px-5 py-2 rounded-lg bg-[#A31C1B] hover:bg-[#B92423] disabled:opacity-40 text-[#F5F5F0] text-xs font-semibold inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap shrink-0"
                  >
                    {savingRoster ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <CalendarDays className="w-4 h-4" />
                    )}
                    <span>
                      Assign{' '}
                      {selectedStaffIds.length > 0 && assignDaySpan > 0
                        ? `${selectedStaffIds.length * assignDaySpan * (enableSplitShift ? 2 : 1)} Shift Entries`
                        : 'Shifts to Roster'}
                    </span>
                  </button>
                </div>
              </div>
            </div>
          </form>
        </section>
      )}

      {/* ROSTER DISPLAY: Weekly Matrix OR Daily Grouped List */}
      <section className="bg-[#171717] border border-white/[0.08] rounded-xl overflow-hidden shadow-[0_10px_28px_rgba(0,0,0,0.4)]">
        <div className="px-5 py-4 border-b border-white/[0.08] bg-[#0D1410] flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h2 className="font-serif text-sm font-bold text-[#F5F5F0]">
              {viewMode === 'weekly'
                ? `Weekly Roster Matrix (${formatShortDate(weekDates[0])} – ${formatShortDate(weekDates[6])})`
                : `Daily Roster (${formatReadableDate(dailyDate)})`}
            </h2>
            <p className="text-xs text-[#9CA3AF] mt-0.5">
              Grouped by employee and date with split-shift chronology and combined daily totals
            </p>
          </div>
          <span className="text-xs font-mono tabular-nums text-[#9CA3AF]">
            {filteredStaff.length} staff · {filteredShifts.length} shifts
          </span>
        </div>

        {loading ? (
          <div className="p-10 text-center text-xs text-[#9CA3AF]">
            Loading live roster from Supabase...
          </div>
        ) : viewMode === 'weekly' ? (
          filteredStaff.length === 0 ? (
            <div className="p-10 text-center text-xs text-[#9CA3AF]">
              No active employees in this branch filter.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse">
                <thead className="bg-[#0D1410] border-b border-white/[0.08] text-[#9CA3AF]">
                  <tr>
                    <th className="px-4 py-3 font-semibold min-w-[180px] sticky left-0 bg-[#0D1410] z-10 border-r border-white/[0.08]">
                      Employee
                    </th>
                    {weekDates.map((d) => {
                      const dt = parseLocalDate(d);
                      const isToday = d === today;
                      return (
                        <th
                          key={d}
                          className={`px-3 py-3 font-semibold min-w-[160px] border-r border-white/[0.06] last:border-r-0 ${
                            isToday ? 'bg-[#0F3322]/70 text-[#6EE7B7]' : ''
                          }`}
                        >
                          <div className="flex items-center justify-between gap-1">
                            <span>
                              {dt.toLocaleDateString('en-IN', { weekday: 'short' })}
                            </span>
                            <span className="font-mono tabular-nums">
                              {dt.toLocaleDateString('en-IN', { day: '2-digit', month: 'short' })}
                            </span>
                          </div>
                        </th>
                      );
                    })}
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.06]">
                  {filteredStaff.map((emp) => (
                    <tr key={emp.id} className="align-top">
                      <td className="px-4 py-3 sticky left-0 bg-[#171717] z-10 border-r border-white/[0.08]">
                        <p className="font-semibold text-[#F5F5F0] truncate max-w-[165px]">
                          {emp.full_name}
                        </p>
                        <p className="text-[11px] text-[#9CA3AF] capitalize truncate max-w-[165px]">
                          {emp.role}
                          {emp.branches?.name ? ` · ${emp.branches.name}` : ''}
                        </p>
                      </td>

                      {weekDates.map((d) => {
                        const cellShifts = shiftsByUserDate.get(`${emp.id}__${d}`) || [];
                        const totalMins = getTotalShiftMinutes(cellShifts);
                        const isToday = d === today;

                        return (
                          <td
                            key={d}
                            className={`p-2.5 border-r border-white/[0.06] last:border-r-0 ${
                              isToday ? 'bg-[#0F3322]/20' : ''
                            }`}
                          >
                            {cellShifts.length === 0 ? (
                              <div className="min-h-[54px] flex items-center justify-center">
                                {canManageShifts ? (
                                  <button
                                    type="button"
                                    onClick={() => handleQuickPrefillCell(emp.id, d)}
                                    className="px-2 py-1 rounded-md text-[11px] text-[#6B7280] hover:text-[#6EE7B7] hover:bg-[#0F3322]/70 transition-colors"
                                  >
                                    + Assign
                                  </button>
                                ) : (
                                  <span className="text-[#4B5563]">—</span>
                                )}
                              </div>
                            ) : (
                              <div className="space-y-1.5">
                                {cellShifts.map((shift, idx) => (
                                  <div
                                    key={shift.id}
                                    className="p-2 rounded-lg bg-[#0D1410] border border-white/[0.08] space-y-0.5 group"
                                  >
                                    <div className="flex items-start justify-between gap-1">
                                      <p className="text-[11px] font-bold text-[#F5F5F0] leading-tight truncate">
                                        {cellShifts.length > 1 ? `Shift ${idx + 1}: ` : ''}
                                        {shift.shift_name}
                                      </p>
                                      {canManageShifts && (
                                        <div className="flex items-center gap-0.5 shrink-0">
                                          <button
                                            type="button"
                                            onClick={() => openEditShift(shift)}
                                            aria-label="Edit shift"
                                            className="p-0.5 rounded text-[#9CA3AF] hover:text-[#6EE7B7]"
                                          >
                                            <Edit3 className="w-3 h-3" />
                                          </button>
                                          <button
                                            type="button"
                                            disabled={deletingShiftId === shift.id}
                                            onClick={() => handleDeleteShift(shift.id)}
                                            aria-label="Delete shift"
                                            className="p-0.5 rounded text-[#9CA3AF] hover:text-[#FCA5A5]"
                                          >
                                            <Trash2 className="w-3 h-3" />
                                          </button>
                                        </div>
                                      )}
                                    </div>
                                    <p className="text-[11px] font-mono tabular-nums text-[#9CA3AF]">
                                      {isShiftOpen(shift)
                                        ? 'Open Shift (Flexible)'
                                        : `${formatTime12h(shift.start_time)} – ${formatTime12h(shift.end_time)}`}
                                    </p>
                                  </div>
                                ))}

                                <div className="flex items-center justify-between pt-0.5 px-0.5 text-[10px] font-mono tabular-nums">
                                  <span className="font-semibold text-[#6EE7B7]">
                                    Total {formatDurationMinutes(totalMins)}
                                  </span>
                                  {canManageShifts && (
                                    <button
                                      type="button"
                                      onClick={() => handleQuickPrefillCell(emp.id, d)}
                                      className="text-[#9CA3AF] hover:text-[#6EE7B7] font-sans font-semibold"
                                    >
                                      + Add
                                    </button>
                                  )}
                                </div>
                              </div>
                            )}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )
        ) : groupedDailyEntries.length === 0 ? (
          <div className="p-10 text-center space-y-2">
            <CalendarDays className="w-8 h-8 text-[#6B7280] mx-auto" />
            <p className="text-sm font-semibold text-[#F5F5F0]">
              No shifts scheduled for {formatReadableDate(dailyDate)}
            </p>
            <p className="text-xs text-[#9CA3AF]">
              Use the Bulk Roster Builder above to assign single or split shifts for this date.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-white/[0.06]">
            {groupedDailyEntries.map((group) => (
              <div
                key={group.key}
                className="p-5 hover:bg-white/[0.02] transition-colors flex flex-col lg:flex-row lg:items-center justify-between gap-4"
              >
                <div className="min-w-[200px]">
                  <p className="text-sm font-bold text-[#F5F5F0]">{group.employeeName}</p>
                  <p className="text-xs text-[#9CA3AF] capitalize mt-0.5">
                    {group.role} · {group.branchName} ·{' '}
                    <span className="font-mono tabular-nums text-[#6EE7B7] font-semibold">
                      Total {formatDurationMinutes(group.totalMinutes)}
                    </span>
                  </p>
                </div>

                <div className="flex-1 grid grid-cols-1 md:grid-cols-2 gap-2.5">
                  {group.shifts.map((shift, idx) => (
                    <div
                      key={shift.id}
                      className="flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-xl bg-[#0D1410] border border-white/[0.08]"
                    >
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-[#F5F5F0] truncate">
                          Shift {idx + 1}: {shift.shift_name}
                        </p>
                        <p className="text-xs font-mono tabular-nums text-[#9CA3AF] mt-0.5">
                          {formatTime12h(shift.start_time)} – {formatTime12h(shift.end_time)} ·{' '}
                          <span className="font-semibold text-[#6EE7B7]">
                            {formatDurationCompact(shift.duration_minutes)}
                          </span>
                        </p>
                      </div>

                      {canManageShifts && (
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => openEditShift(shift)}
                            aria-label="Edit shift"
                            className="p-1.5 rounded-lg text-[#9CA3AF] hover:text-[#6EE7B7] hover:bg-[#0F3322] transition-colors"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            disabled={deletingShiftId === shift.id}
                            onClick={() => handleDeleteShift(shift.id)}
                            aria-label="Delete shift"
                            className="p-1.5 rounded-lg text-[#9CA3AF] hover:text-[#FCA5A5] hover:bg-[#A31C1B]/20 transition-colors"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Modal: Create / Edit Shift Template */}
      {templateModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="shift-template-modal-title"
        >
          <div className="bg-[#171717] border border-white/[0.08] rounded-2xl w-full max-w-md shadow-[0_12px_36px_rgba(0,0,0,0.6)] overflow-hidden">
            <div className="px-5 py-4 border-b border-white/[0.08] flex items-center justify-between">
              <div>
                <h2 id="shift-template-modal-title" className="font-serif text-base font-bold text-[#F5F5F0]">
                  {editingTemplate ? 'Edit Shift Template' : 'New Shift Template'}
                </h2>
                <p className="text-xs text-[#9CA3AF] mt-0.5">
                  Save a reusable shift preset to Supabase
                </p>
              </div>
              <button
                type="button"
                onClick={() => setTemplateModalOpen(false)}
                aria-label="Close template modal"
                className="p-2 rounded-lg text-[#9CA3AF] hover:bg-white/[0.06] hover:text-[#F5F5F0]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveTemplate} className="p-5 space-y-4">
              {!editingTemplate && (
                <div className="space-y-1.5">
                  <span className="block text-[11px] font-semibold text-[#9CA3AF]">
                    Quick Fill Examples
                  </span>
                  <div className="flex flex-wrap gap-1.5">
                    {TEMPLATE_QUICK_FILLS.map((preset) => (
                      <button
                        key={preset.label}
                        type="button"
                        onClick={() => {
                          setTplName(preset.name);
                          setTplStart(preset.start);
                          setTplEnd(preset.end);
                        }}
                        className="px-2.5 py-1 rounded-lg border border-white/[0.08] bg-[#0D1410] hover:bg-[#0F3322] hover:border-[#4D7C3E]/40 text-[11px] font-medium text-[#D1D5DB] hover:text-[#86EFAC] transition-colors"
                      >
                        {preset.label} ({formatTime12h(preset.start)} – {formatTime12h(preset.end)})
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <label className="inline-flex items-center gap-2 text-xs font-medium text-[#D1D5DB] cursor-pointer">
                <input
                  type="checkbox"
                  checked={tplIsOpenShift}
                  onChange={(e) => {
                    const checked = e.target.checked;
                    setTplIsOpenShift(checked);
                    if (checked && !tplName.trim()) {
                      setTplName('Open Shift');
                    }
                  }}
                  className="w-4 h-4 rounded border-white/20 bg-[#0D1410] accent-[#1F5E3B]"
                />
                <span>Open Shift (Flexible timing — skips Late / Early shift checks)</span>
              </label>

              {!tplIsOpenShift && (
                <>
                  <div>
                    <label className="block text-xs font-semibold text-[#D1D5DB] mb-1">
                      Shift Template Name
                    </label>
                    <input
                      type="text"
                      required
                      value={tplName}
                      onChange={(e) => setTplName(e.target.value)}
                      placeholder="e.g., Day Shift (09:00 AM – 06:00 PM)"
                      className="w-full px-3 py-2 text-sm bg-[#0D1410] border border-[#F5F5F0]/14 text-[#F5F5F0] placeholder:text-[#6B7280] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#4D7C3E]/30 focus:border-[#4D7C3E]"
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-semibold text-[#D1D5DB] mb-1">
                        Shift Start Time
                      </label>
                      <input
                        type="time"
                        required
                        value={tplStart}
                        onChange={(e) => setTplStart(e.target.value)}
                        className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-[#0D1410] border border-[#F5F5F0]/14 text-[#F5F5F0] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#4D7C3E]/30 focus:border-[#4D7C3E]"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-[#D1D5DB] mb-1">
                        Shift End Time
                      </label>
                      <input
                        type="time"
                        required
                        value={tplEnd}
                        onChange={(e) => setTplEnd(e.target.value)}
                        className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-[#0D1410] border border-[#F5F5F0]/14 text-[#F5F5F0] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#4D7C3E]/30 focus:border-[#4D7C3E]"
                      />
                    </div>
                  </div>

                  <div className="flex items-center justify-between px-3.5 py-2.5 rounded-xl bg-[#0F3322] border border-[#4D7C3E]/40 text-xs">
                    <span className="text-[#86EFAC] font-medium inline-flex items-center gap-1.5">
                      <Clock className="w-3.5 h-3.5 text-[#6EE7B7]" />
                      Auto-Calculated Duration
                    </span>
                    <span className="font-mono tabular-nums font-bold text-[#F5F5F0]">
                      {formatTime12h(tplStart)} – {formatTime12h(tplEnd)} (
                      {formatDurationMinutes(tplPreviewDuration)})
                    </span>
                  </div>
                </>
              )}

              <div className="flex items-center gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={() => setTemplateModalOpen(false)}
                  className="flex-1 min-h-[42px] px-4 py-2 rounded-xl border border-white/[0.08] bg-white/[0.05] text-xs font-semibold text-[#D1D5DB] hover:bg-white/[0.1]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingTemplate}
                  className="flex-1 min-h-[42px] inline-flex items-center justify-center gap-2 px-4 py-2 rounded-xl bg-[#A31C1B] hover:bg-[#B92423] disabled:opacity-50 text-[#F5F5F0] text-xs font-semibold"
                >
                  {savingTemplate && <Loader2 className="w-4 h-4 animate-spin" />}
                  <span>{editingTemplate ? 'Save Changes' : 'Save Template'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Edit Assigned Shift */}
      {editingShift && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="edit-shift-modal-title"
        >
          <div className="bg-[#171717] border border-white/[0.08] rounded-2xl w-full max-w-md shadow-[0_12px_36px_rgba(0,0,0,0.6)] overflow-hidden">
            <div className="px-5 py-4 border-b border-white/[0.08] flex items-center justify-between">
              <div>
                <h2 id="edit-shift-modal-title" className="font-serif text-base font-bold text-[#F5F5F0]">
                  Edit Assigned Shift
                </h2>
                <p className="text-xs text-[#9CA3AF] mt-0.5">
                  {editingShift.users?.full_name || 'Employee'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditingShift(null)}
                aria-label="Close edit shift modal"
                className="p-2 rounded-lg text-[#9CA3AF] hover:bg-white/[0.06] hover:text-[#F5F5F0]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveEditedShift} className="p-5 space-y-4">
              <div>
                <label className="block text-xs font-semibold text-[#D1D5DB] mb-1">
                  Shift Name
                </label>
                <input
                  type="text"
                  required
                  value={editShiftForm.shift_name}
                  onChange={(e) =>
                    setEditShiftForm((prev) => ({ ...prev, shift_name: e.target.value }))
                  }
                  className="w-full px-3 py-2 text-sm bg-[#0D1410] border border-[#F5F5F0]/14 text-[#F5F5F0] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#4D7C3E]/30 focus:border-[#4D7C3E]"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-[#D1D5DB] mb-1">Date</label>
                  <input
                    type="date"
                    required
                    value={editShiftForm.shift_date}
                    onChange={(e) =>
                      setEditShiftForm((prev) => ({ ...prev, shift_date: e.target.value }))
                    }
                    className="w-full px-3 py-2 text-xs font-mono bg-[#0D1410] border border-[#F5F5F0]/14 text-[#F5F5F0] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#4D7C3E]/30 focus:border-[#4D7C3E]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#D1D5DB] mb-1">Branch</label>
                  <select
                    value={editShiftForm.branch_id}
                    onChange={(e) =>
                      setEditShiftForm((prev) => ({ ...prev, branch_id: e.target.value }))
                    }
                    className="w-full px-3 py-2 text-xs bg-[#0D1410] border border-[#F5F5F0]/14 text-[#F5F5F0] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#4D7C3E]/30 focus:border-[#4D7C3E]"
                  >
                    <option value="" className="bg-[#171717] text-[#F5F5F0]">
                      No Branch
                    </option>
                    {branches.map((b) => (
                      <option key={b.id} value={b.id} className="bg-[#171717] text-[#F5F5F0]">
                        {b.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <label className="inline-flex items-center gap-2 text-xs font-medium text-[#D1D5DB] cursor-pointer">
                <input
                  type="checkbox"
                  checked={editShiftForm.is_open_shift}
                  onChange={(e) =>
                    setEditShiftForm((prev) => ({
                      ...prev,
                      is_open_shift: e.target.checked,
                      shift_name: e.target.checked ? 'Open Shift' : prev.shift_name,
                    }))
                  }
                  className="w-4 h-4 rounded border-white/20 bg-[#0D1410] accent-[#1F5E3B]"
                />
                <span>Open Shift (Flexible timing — skip Late / Early checks)</span>
              </label>

              {!editShiftForm.is_open_shift && (
                <>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-semibold text-[#D1D5DB] mb-1">
                        Start Time
                      </label>
                      <input
                        type="time"
                        required
                        value={editShiftForm.start_time}
                        onChange={(e) =>
                          setEditShiftForm((prev) => ({ ...prev, start_time: e.target.value }))
                        }
                        className="w-full px-3 py-2 text-sm font-mono bg-[#0D1410] border border-[#F5F5F0]/14 text-[#F5F5F0] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#4D7C3E]/30 focus:border-[#4D7C3E]"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-[#D1D5DB] mb-1">
                        End Time
                      </label>
                      <input
                        type="time"
                        required
                        value={editShiftForm.end_time}
                        onChange={(e) =>
                          setEditShiftForm((prev) => ({ ...prev, end_time: e.target.value }))
                        }
                        className="w-full px-3 py-2 text-sm font-mono bg-[#0D1410] border border-[#F5F5F0]/14 text-[#F5F5F0] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#4D7C3E]/30 focus:border-[#4D7C3E]"
                      />
                    </div>
                  </div>

                  <div className="flex items-center justify-between px-3.5 py-2 rounded-xl bg-[#0D1410] border border-white/[0.08] text-xs">
                    <span className="text-[#9CA3AF]">Updated Duration</span>
                    <span className="font-mono tabular-nums font-bold text-[#6EE7B7]">
                      {formatDurationMinutes(
                        calculateDurationMinutesBetween(
                          editShiftForm.start_time,
                          editShiftForm.end_time
                        )
                      )}
                    </span>
                  </div>
                </>
              )}

              <div className="flex items-center gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={() => setEditingShift(null)}
                  className="flex-1 min-h-[42px] px-4 py-2 rounded-xl border border-white/[0.08] bg-white/[0.05] text-xs font-semibold text-[#D1D5DB] hover:bg-white/[0.1]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingEditShift}
                  className="flex-1 min-h-[42px] inline-flex items-center justify-center gap-2 px-4 py-2 rounded-xl bg-[#A31C1B] hover:bg-[#B92423] disabled:opacity-50 text-[#F5F5F0] text-xs font-semibold"
                >
                  {savingEditShift && <Loader2 className="w-4 h-4 animate-spin" />}
                  <span>Save Shift</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
