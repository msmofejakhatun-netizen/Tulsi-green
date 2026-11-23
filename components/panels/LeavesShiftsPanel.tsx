'use client';

import React, { useEffect, useState, useCallback } from 'react';
import {
  CalendarDays,
  CalendarOff,
  Megaphone,
  Check,
  X,
  Plus,
  Trash2,
  Loader2,
  AlertCircle,
  CheckCircle2,
} from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { getTodayLocalDate } from '@/lib/payroll';
import {
  calculateDurationMinutesBetween,
  formatDurationCompact,
  formatShortDate,
  formatTime12h,
  parseLocalDate,
  toLocalDateString,
} from '@/lib/staff-helpers';
import type {
  Announcement,
  AnnouncementCategory,
  LeaveRequest,
  StaffShift,
  UserProfile,
} from '@/types/database';

interface LeavesShiftsPanelProps {
  canManageShifts: boolean;
  canApproveLeaves: boolean;
}

export default function LeavesShiftsPanel({
  canManageShifts,
  canApproveLeaves,
}: LeavesShiftsPanelProps) {
  const [section, setSection] = useState<'leaves' | 'shifts' | 'notices'>('leaves');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const [staffList, setStaffList] = useState<UserProfile[]>([]);
  const [leaveRequests, setLeaveRequests] = useState<LeaveRequest[]>([]);
  const [shifts, setShifts] = useState<StaffShift[]>([]);
  const [announcements, setAnnouncements] = useState<Announcement[]>([]);

  // Shift form state
  const today = getTodayLocalDate();
  const [shiftUserId, setShiftUserId] = useState('');
  const [shiftName, setShiftName] = useState('General Day Shift');
  const [shiftStartDate, setShiftStartDate] = useState(today);
  const [shiftEndDate, setShiftEndDate] = useState(today);
  const [shiftStartTime, setShiftStartTime] = useState('09:00');
  const [shiftEndTime, setShiftEndTime] = useState('18:00');
  const [savingShift, setSavingShift] = useState(false);

  // Announcement form state
  const [noticeTitle, setNoticeTitle] = useState('');
  const [noticeMessage, setNoticeMessage] = useState('');
  const [noticeCategory, setNoticeCategory] = useState<AnnouncementCategory>('notice');
  const [noticeEventDate, setNoticeEventDate] = useState('');
  const [savingNotice, setSavingNotice] = useState(false);

  const [updatingLeaveId, setUpdatingLeaveId] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    await Promise.resolve();
    setLoading(true);
    setError(null);
    try {
      const [usersRes, leavesRes, shiftsRes, noticesRes] = await Promise.all([
        supabase
          .from('users')
          .select('*, branches(id, name)')
          .eq('is_active', true)
          .order('full_name', { ascending: true }),
        supabase
          .from('leave_requests')
          .select('*, users(id, full_name, email, phone, role, branch_id)')
          .order('created_at', { ascending: false })
          .limit(100),
        supabase
          .from('staff_shifts')
          .select('*, users(id, full_name, email, role), branches(id, name)')
          .gte('shift_date', today)
          .order('shift_date', { ascending: true })
          .limit(100),
        supabase
          .from('announcements')
          .select('*')
          .order('created_at', { ascending: false })
          .limit(50),
      ]);

      if (usersRes.error) throw usersRes.error;
      if (leavesRes.error) throw leavesRes.error;
      if (shiftsRes.error) throw shiftsRes.error;
      if (noticesRes.error) throw noticesRes.error;

      const users = (usersRes.data as UserProfile[]) ?? [];
      setStaffList(users);
      setShiftUserId((prev) => prev || users.find((u) => u.role === 'staff')?.id || users[0]?.id || '');
      setLeaveRequests((leavesRes.data as LeaveRequest[]) ?? []);
      setShifts((shiftsRes.data as StaffShift[]) ?? []);
      setAnnouncements((noticesRes.data as Announcement[]) ?? []);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Unable to load shifts, leaves, and notices. Run the updated supabase/migration.sql.'
      );
    } finally {
      setLoading(false);
    }
  }, [today]);

  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => {
      if (active) return loadData();
    });
    return () => {
      active = false;
    };
  }, [loadData]);

  const handleUpdateLeaveStatus = async (
    requestId: string,
    nextStatus: 'approved' | 'rejected'
  ) => {
    setUpdatingLeaveId(requestId);
    setError(null);
    setFeedback(null);
    try {
      const { error: updateErr } = await supabase
        .from('leave_requests')
        .update({ status: nextStatus })
        .eq('id', requestId);
      if (updateErr) throw updateErr;
      setFeedback(`Leave request ${nextStatus}.`);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update leave status.');
    } finally {
      setUpdatingLeaveId(null);
    }
  };

  const handleAssignShifts = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!shiftUserId) return;
    setError(null);
    setFeedback(null);

    if (shiftEndDate < shiftStartDate) {
      setError('End date must be on or after start date.');
      return;
    }

    const start = parseLocalDate(shiftStartDate);
    const end = parseLocalDate(shiftEndDate);
    const daySpan = Math.floor((end.getTime() - start.getTime()) / 86400000) + 1;
    if (daySpan > 31) {
      setError('Assign up to 31 days at a time.');
      return;
    }

    const employee = staffList.find((u) => u.id === shiftUserId);
    const durationMinutes = calculateDurationMinutesBetween(shiftStartTime, shiftEndTime);

    const rows = Array.from({ length: daySpan }, (_, idx) => {
      const dt = new Date(start.getFullYear(), start.getMonth(), start.getDate() + idx);
      return {
        user_id: shiftUserId,
        branch_id: employee?.branch_id ?? null,
        shift_name: shiftName.trim() || 'General Day Shift',
        shift_date: toLocalDateString(dt),
        start_time: shiftStartTime,
        end_time: shiftEndTime,
        duration_minutes: durationMinutes,
      };
    });

    setSavingShift(true);
    try {
      const { error: upsertErr } = await supabase
        .from('staff_shifts')
        .upsert(rows, { onConflict: 'user_id,shift_date' });
      if (upsertErr) throw upsertErr;
      setFeedback(
        `Scheduled ${rows.length} ${rows.length === 1 ? 'shift' : 'shifts'} for ${
          employee?.full_name || 'employee'
        }.`
      );
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save shift schedule.');
    } finally {
      setSavingShift(false);
    }
  };

  const handleDeleteShift = async (shiftId: string) => {
    setError(null);
    try {
      const { error: delErr } = await supabase.from('staff_shifts').delete().eq('id', shiftId);
      if (delErr) throw delErr;
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to delete shift.');
    }
  };

  const handlePublishAnnouncement = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!noticeTitle.trim()) return;
    setSavingNotice(true);
    setError(null);
    setFeedback(null);
    try {
      const { error: insertErr } = await supabase.from('announcements').insert({
        title: noticeTitle.trim(),
        message: noticeMessage.trim(),
        category: noticeCategory,
        event_date: noticeEventDate || null,
      });
      if (insertErr) throw insertErr;
      setNoticeTitle('');
      setNoticeMessage('');
      setNoticeEventDate('');
      setFeedback('Announcement published to Staff app.');
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to publish announcement.');
    } finally {
      setSavingNotice(false);
    }
  };

  const handleDeleteAnnouncement = async (id: string) => {
    setError(null);
    try {
      const { error: delErr } = await supabase.from('announcements').delete().eq('id', id);
      if (delErr) throw delErr;
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to remove announcement.');
    }
  };

  const pendingLeavesCount = leaveRequests.filter((r) => r.status === 'pending').length;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-slate-900">Shifts, Leaves &amp; Notices</h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Approve staff leave requests, assign shift schedules, and publish company holidays
          </p>
        </div>

        <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-xl w-fit">
          <button
            type="button"
            onClick={() => setSection('leaves')}
            className={`px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors inline-flex items-center gap-1.5 whitespace-nowrap ${
              section === 'leaves'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <CalendarOff className="w-3.5 h-3.5" />
            <span>Leave Requests ({pendingLeavesCount})</span>
          </button>
          <button
            type="button"
            onClick={() => setSection('shifts')}
            className={`px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors inline-flex items-center gap-1.5 whitespace-nowrap ${
              section === 'shifts'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <CalendarDays className="w-3.5 h-3.5" />
            <span>Shift Roster</span>
          </button>
          <button
            type="button"
            onClick={() => setSection('notices')}
            className={`px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors inline-flex items-center gap-1.5 whitespace-nowrap ${
              section === 'notices'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Megaphone className="w-3.5 h-3.5" />
            <span>Holidays &amp; Notices</span>
          </button>
        </div>
      </div>

      {feedback && (
        <div className="flex items-center gap-2 p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-800">
          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
          <span>{feedback}</span>
        </div>
      )}

      {error && (
        <div className="flex items-start gap-2 p-3.5 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}

      {loading ? (
        <div className="bg-white border border-slate-200 rounded-xl p-10 text-center text-xs text-slate-500">
          Loading schedules and leave records...
        </div>
      ) : section === 'leaves' ? (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-900">Employee Leave Requests</h2>
            <span className="text-xs font-mono tabular-nums text-slate-500">
              {leaveRequests.length} total
            </span>
          </div>

          {leaveRequests.length === 0 ? (
            <div className="p-10 text-center text-xs text-slate-500">
              No leave requests submitted yet.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-500">
                  <tr>
                    <th className="px-5 py-3 font-semibold">Employee</th>
                    <th className="px-4 py-3 font-semibold">Type</th>
                    <th className="px-4 py-3 font-semibold">Dates</th>
                    <th className="px-4 py-3 font-semibold">Reason</th>
                    <th className="px-4 py-3 font-semibold">Status</th>
                    {canApproveLeaves && <th className="px-5 py-3 font-semibold text-right">Action</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {leaveRequests.map((req) => (
                    <tr key={req.id} className="hover:bg-slate-50/70">
                      <td className="px-5 py-3.5">
                        <p className="font-semibold text-slate-900">
                          {req.users?.full_name || 'Employee'}
                        </p>
                        <p className="text-[11px] text-slate-500">{req.users?.email}</p>
                      </td>
                      <td className="px-4 py-3.5 capitalize font-medium text-slate-800">
                        {req.leave_type}
                      </td>
                      <td className="px-4 py-3.5 font-mono tabular-nums text-slate-700 whitespace-nowrap">
                        {formatShortDate(req.start_date)}
                        {req.end_date !== req.start_date ? ` – ${formatShortDate(req.end_date)}` : ''}{' '}
                        ({req.days_count}d)
                      </td>
                      <td className="px-4 py-3.5 text-slate-600 max-w-xs truncate">
                        {req.reason || '—'}
                      </td>
                      <td className="px-4 py-3.5 capitalize font-semibold">
                        <span
                          className={
                            req.status === 'approved'
                              ? 'text-emerald-700'
                              : req.status === 'rejected'
                                ? 'text-red-600'
                                : 'text-amber-700'
                          }
                        >
                          {req.status}
                        </span>
                      </td>
                      {canApproveLeaves && (
                        <td className="px-5 py-3.5 text-right whitespace-nowrap">
                          {req.status === 'pending' ? (
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                disabled={updatingLeaveId === req.id}
                                onClick={() => handleUpdateLeaveStatus(req.id, 'approved')}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#0F5132] hover:bg-[#15803D] text-white font-semibold transition-colors"
                              >
                                <Check className="w-3.5 h-3.5" />
                                <span>Approve</span>
                              </button>
                              <button
                                type="button"
                                disabled={updatingLeaveId === req.id}
                                onClick={() => handleUpdateLeaveStatus(req.id, 'rejected')}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-red-200 text-red-600 hover:bg-red-50 font-semibold transition-colors"
                              >
                                <X className="w-3.5 h-3.5" />
                                <span>Reject</span>
                              </button>
                            </div>
                          ) : (
                            <span className="text-slate-400">Reviewed</span>
                          )}
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      ) : section === 'shifts' ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {canManageShifts && (
            <form
              onSubmit={handleAssignShifts}
              className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-5 space-y-4"
            >
              <h2 className="text-sm font-semibold text-slate-900">Assign Staff Shift</h2>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Employee</label>
                <select
                  required
                  value={shiftUserId}
                  onChange={(e) => setShiftUserId(e.target.value)}
                  className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white"
                >
                  {staffList.map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.full_name} ({u.role})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Shift Name</label>
                <input
                  type="text"
                  required
                  value={shiftName}
                  onChange={(e) => setShiftName(e.target.value)}
                  placeholder="General Day Shift"
                  className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">From Date</label>
                  <input
                    type="date"
                    required
                    value={shiftStartDate}
                    onChange={(e) => {
                      setShiftStartDate(e.target.value);
                      if (e.target.value > shiftEndDate) setShiftEndDate(e.target.value);
                    }}
                    className="w-full px-3 py-2 text-xs font-mono border border-slate-200 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">To Date</label>
                  <input
                    type="date"
                    required
                    min={shiftStartDate}
                    value={shiftEndDate}
                    onChange={(e) => setShiftEndDate(e.target.value)}
                    className="w-full px-3 py-2 text-xs font-mono border border-slate-200 rounded-lg"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Start Time</label>
                  <input
                    type="time"
                    required
                    value={shiftStartTime}
                    onChange={(e) => setShiftStartTime(e.target.value)}
                    className="w-full px-3 py-2 text-xs font-mono border border-slate-200 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">End Time</label>
                  <input
                    type="time"
                    required
                    value={shiftEndTime}
                    onChange={(e) => setShiftEndTime(e.target.value)}
                    className="w-full px-3 py-2 text-xs font-mono border border-slate-200 rounded-lg"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={savingShift}
                className="w-full min-h-[40px] inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg bg-[#0F5132] hover:bg-[#15803D] disabled:bg-slate-400 text-white text-xs font-semibold transition-colors"
              >
                {savingShift ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Plus className="w-4 h-4" />
                )}
                <span>Save Shift Schedule</span>
              </button>
            </form>
          )}

          <div
            className={`${
              canManageShifts ? 'lg:col-span-7' : 'lg:col-span-12'
            } bg-white border border-slate-200 rounded-xl overflow-hidden`}
          >
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <h2 className="text-sm font-semibold text-slate-900">Upcoming Scheduled Shifts</h2>
              <span className="text-xs font-mono tabular-nums text-slate-500">
                {shifts.length} entries
              </span>
            </div>

            {shifts.length === 0 ? (
              <div className="p-10 text-center text-xs text-slate-500">
                No upcoming shifts scheduled yet.
              </div>
            ) : (
              <div className="divide-y divide-slate-200">
                {shifts.map((shift) => (
                  <div
                    key={shift.id}
                    className="px-5 py-3.5 flex items-center justify-between gap-3 text-xs"
                  >
                    <div>
                      <p className="font-semibold text-slate-900">
                        {shift.users?.full_name || 'Employee'} · {shift.shift_name}
                      </p>
                      <p className="font-mono tabular-nums text-slate-500 mt-0.5">
                        {formatShortDate(shift.shift_date)} · {formatTime12h(shift.start_time)} –{' '}
                        {formatTime12h(shift.end_time)} ({formatDurationCompact(shift.duration_minutes)})
                      </p>
                    </div>
                    {canManageShifts && (
                      <button
                        type="button"
                        onClick={() => handleDeleteShift(shift.id)}
                        aria-label="Remove shift"
                        className="p-2 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 transition-colors"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {canManageShifts && (
            <form
              onSubmit={handlePublishAnnouncement}
              className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-5 space-y-4"
            >
              <h2 className="text-sm font-semibold text-slate-900">
                Publish Holiday or Notice
              </h2>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Category</label>
                <select
                  value={noticeCategory}
                  onChange={(e) => setNoticeCategory(e.target.value as AnnouncementCategory)}
                  className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white"
                >
                  <option value="notice">Company Notice</option>
                  <option value="holiday">Public / Company Holiday</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Title</label>
                <input
                  type="text"
                  required
                  value={noticeTitle}
                  onChange={(e) => setNoticeTitle(e.target.value)}
                  placeholder="e.g., Diwali Holiday or Shift Policy Update"
                  className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Event / Holiday Date (Optional)
                </label>
                <input
                  type="date"
                  value={noticeEventDate}
                  onChange={(e) => setNoticeEventDate(e.target.value)}
                  className="w-full px-3 py-2 text-xs font-mono border border-slate-200 rounded-lg"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Message</label>
                <textarea
                  rows={3}
                  value={noticeMessage}
                  onChange={(e) => setNoticeMessage(e.target.value)}
                  placeholder="Details visible to all employees..."
                  className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg resize-none"
                />
              </div>

              <button
                type="submit"
                disabled={savingNotice}
                className="w-full min-h-[40px] inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg bg-[#0F5132] hover:bg-[#15803D] disabled:bg-slate-400 text-white text-xs font-semibold transition-colors"
              >
                {savingNotice ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Plus className="w-4 h-4" />
                )}
                <span>Publish to Staff</span>
              </button>
            </form>
          )}

          <div
            className={`${
              canManageShifts ? 'lg:col-span-7' : 'lg:col-span-12'
            } bg-white border border-slate-200 rounded-xl overflow-hidden`}
          >
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <h2 className="text-sm font-semibold text-slate-900">Published Holidays &amp; Notices</h2>
              <span className="text-xs font-mono tabular-nums text-slate-500">
                {announcements.length} total
              </span>
            </div>

            {announcements.length === 0 ? (
              <div className="p-10 text-center text-xs text-slate-500">
                No holidays or announcements published yet.
              </div>
            ) : (
              <div className="divide-y divide-slate-200">
                {announcements.map((item) => (
                  <div
                    key={item.id}
                    className="px-5 py-3.5 flex items-start justify-between gap-3 text-xs"
                  >
                    <div className="space-y-1">
                      <p className="font-semibold text-slate-900">
                        {item.title}{' '}
                        <span className="text-[11px] font-medium text-[#15803D] capitalize">
                          · {item.category || 'notice'}
                        </span>
                      </p>
                      {item.message && <p className="text-slate-600">{item.message}</p>}
                      <p className="text-[11px] font-mono tabular-nums text-slate-400">
                        {item.event_date
                          ? formatShortDate(item.event_date)
                          : new Date(item.created_at).toLocaleDateString('en-IN')}
                      </p>
                    </div>
                    {canManageShifts && (
                      <button
                        type="button"
                        onClick={() => handleDeleteAnnouncement(item.id)}
                        aria-label="Delete announcement"
                        className="p-2 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 transition-colors shrink-0"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
