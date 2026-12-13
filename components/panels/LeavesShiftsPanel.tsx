'use client';

import React, { useEffect, useState, useCallback } from 'react';
import {
  CalendarDays,
  Megaphone,
  Plus,
  Trash2,
  Loader2,
  AlertCircle,
  CheckCircle2,
} from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { formatShortDate } from '@/lib/staff-helpers';
import ShiftsRosterPanel from '@/components/panels/ShiftsRosterPanel';
import type { Announcement, AnnouncementCategory, UserProfile } from '@/types/database';

function extractErrorMessage(err: unknown, fallback: string): string {
  if (err instanceof Error && err.message) return err.message;
  if (err && typeof err === 'object') {
    const maybe = err as { message?: unknown };
    if (typeof maybe.message === 'string' && maybe.message.trim()) {
      return maybe.message.trim();
    }
  }
  return fallback;
}

interface LeavesShiftsPanelProps {
  currentUser?: UserProfile | null;
  canManageShifts: boolean;
  canApproveLeaves?: boolean;
}

export default function LeavesShiftsPanel({
  currentUser,
  canManageShifts,
}: LeavesShiftsPanelProps) {
  const [section, setSection] = useState<'shifts' | 'notices'>('shifts');
  const [loadingNotices, setLoadingNotices] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const [announcements, setAnnouncements] = useState<Announcement[]>([]);

  // Announcement form state
  const [noticeTitle, setNoticeTitle] = useState('');
  const [noticeMessage, setNoticeMessage] = useState('');
  const [noticeCategory, setNoticeCategory] = useState<AnnouncementCategory>('notice');
  const [noticeEventDate, setNoticeEventDate] = useState('');
  const [savingNotice, setSavingNotice] = useState(false);

  const loadNotices = useCallback(async () => {
    await Promise.resolve();
    setLoadingNotices(true);
    setError(null);
    try {
      const { data, error: noticesErr } = await supabase
        .from('announcements')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(50);

      if (noticesErr) throw noticesErr;
      setAnnouncements((data as Announcement[]) ?? []);
    } catch (err) {
      setError(extractErrorMessage(err, 'Unable to load announcements.'));
    } finally {
      setLoadingNotices(false);
    }
  }, []);

  useEffect(() => {
    if (section !== 'notices') return;
    let active = true;
    void Promise.resolve().then(() => {
      if (active) return loadNotices();
    });
    return () => {
      active = false;
    };
  }, [section, loadNotices]);

  const handlePublishAnnouncement = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!noticeTitle.trim()) return;
    setSavingNotice(true);
    setError(null);
    setFeedback(null);
    try {
      const payload: {
        title: string;
        message: string;
        category: AnnouncementCategory;
        event_date: string | null;
        organization_id?: string;
      } = {
        title: noticeTitle.trim(),
        message: noticeMessage.trim(),
        category: noticeCategory,
        event_date: noticeEventDate || null,
      };
      if (currentUser?.organization_id) {
        payload.organization_id = currentUser.organization_id;
      }
      const { error: insertErr } = await supabase.from('announcements').insert(payload);
      if (insertErr) throw insertErr;
      setNoticeTitle('');
      setNoticeMessage('');
      setNoticeEventDate('');
      setFeedback('Announcement published to Staff app.');
      await loadNotices();
    } catch (err) {
      setError(extractErrorMessage(err, 'Unable to publish announcement.'));
    } finally {
      setSavingNotice(false);
    }
  };

  const handleDeleteAnnouncement = async (id: string) => {
    setError(null);
    try {
      const { error: delErr } = await supabase.from('announcements').delete().eq('id', id);
      if (delErr) throw delErr;
      await loadNotices();
    } catch (err) {
      setError(extractErrorMessage(err, 'Unable to remove announcement.'));
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-serif text-xl font-bold text-slate-900">
            {section === 'shifts' ? 'Shift Templates & Roster Builder' : 'Holidays & Notices'}
          </h1>
          <p className="text-xs text-slate-600 mt-0.5">
            {section === 'shifts'
              ? 'Create reusable shift templates, assign single or split shifts per day, and review weekly staff rosters'
              : 'Publish company holidays and announcements visible across all staff devices'}
          </p>
        </div>

        <div className="inline-flex items-center gap-1 p-1 bg-white border border-slate-200 rounded-xl w-fit shadow-xs">
          <button
            type="button"
            onClick={() => setSection('shifts')}
            className={`px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors inline-flex items-center gap-1.5 whitespace-nowrap ${
              section === 'shifts'
                ? 'bg-[#A31C1B] text-white shadow-xs'
                : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
            }`}
          >
            <CalendarDays className="w-3.5 h-3.5" />
            <span>Shifts &amp; Roster</span>
          </button>
          <button
            type="button"
            onClick={() => setSection('notices')}
            className={`px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors inline-flex items-center gap-1.5 whitespace-nowrap ${
              section === 'notices'
                ? 'bg-[#A31C1B] text-white shadow-xs'
                : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
            }`}
          >
            <Megaphone className="w-3.5 h-3.5" />
            <span>Holidays &amp; Notices</span>
          </button>
        </div>
      </div>

      {section === 'shifts' ? (
        <ShiftsRosterPanel currentUser={currentUser} canManageShifts={canManageShifts} />
      ) : (
        <div className="space-y-4">
          {feedback && (
            <div className="flex items-center gap-2 p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-[#15803D]">
              <CheckCircle2 className="w-4 h-4 text-[#15803D] shrink-0" />
              <span>{feedback}</span>
            </div>
          )}

          {error && (
            <div className="flex items-start gap-2 p-3.5 rounded-xl bg-red-50 border border-red-200 text-xs text-[#A31C1B]">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {canManageShifts && (
              <form
                onSubmit={handlePublishAnnouncement}
                className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-5 space-y-4 shadow-xs"
              >
                <h2 className="font-serif text-sm font-semibold text-slate-900">
                  Publish Holiday or Notice
                </h2>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Category
                  </label>
                  <select
                    value={noticeCategory}
                    onChange={(e) => setNoticeCategory(e.target.value as AnnouncementCategory)}
                    className="w-full px-3 py-2 text-xs bg-white border border-slate-300 text-slate-900 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0E68B3]/20 focus:border-[#0E68B3]"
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
                    className="w-full px-3 py-2 text-xs bg-white border border-slate-300 text-slate-900 placeholder:text-slate-400 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0E68B3]/20 focus:border-[#0E68B3]"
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
                    className="w-full px-3 py-2 text-xs font-mono bg-white border border-slate-300 text-slate-900 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0E68B3]/20 focus:border-[#0E68B3]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Message
                  </label>
                  <textarea
                    rows={3}
                    value={noticeMessage}
                    onChange={(e) => setNoticeMessage(e.target.value)}
                    placeholder="Details visible to all employees..."
                    className="w-full px-3 py-2 text-xs bg-white border border-slate-300 text-slate-900 placeholder:text-slate-400 rounded-lg resize-none focus:outline-none focus:ring-2 focus:ring-[#0E68B3]/20 focus:border-[#0E68B3]"
                  />
                </div>

                <button
                  type="submit"
                  disabled={savingNotice}
                  className="w-full min-h-[40px] inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg bg-[#A31C1B] hover:bg-[#B92423] disabled:opacity-50 text-white text-xs font-semibold transition-colors"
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
              } bg-white border border-slate-200 rounded-xl overflow-hidden shadow-xs`}
            >
              <div className="px-5 py-4 border-b border-slate-200 bg-slate-50 flex items-center justify-between">
                <h2 className="font-serif text-sm font-semibold text-slate-900">
                  Published Holidays &amp; Notices
                </h2>
                <span className="text-xs font-mono tabular-nums text-slate-500">
                  {announcements.length} total
                </span>
              </div>

              {loadingNotices ? (
                <div className="p-10 text-center text-xs text-slate-500">
                  Loading holidays and notices...
                </div>
              ) : announcements.length === 0 ? (
                <div className="p-10 text-center text-xs text-slate-500">
                  No holidays or announcements published yet.
                </div>
              ) : (
                <div className="divide-y divide-slate-100">
                  {announcements.map((item) => (
                    <div
                      key={item.id}
                      className="px-5 py-3.5 hover:bg-slate-50 transition-colors flex items-start justify-between gap-3 text-xs"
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
                          className="p-2 rounded-lg text-slate-400 hover:text-[#A31C1B] hover:bg-red-50 transition-colors shrink-0"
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
        </div>
      )}
    </div>
  );
}
