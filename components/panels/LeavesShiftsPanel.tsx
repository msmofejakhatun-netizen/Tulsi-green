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
import type { Announcement, AnnouncementCategory } from '@/types/database';

interface LeavesShiftsPanelProps {
  canManageShifts: boolean;
  canApproveLeaves?: boolean;
}

export default function LeavesShiftsPanel({ canManageShifts }: LeavesShiftsPanelProps) {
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
      setError(err instanceof Error ? err.message : 'Unable to load announcements.');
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
      await loadNotices();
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
      await loadNotices();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to remove announcement.');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-serif text-xl font-bold text-[#F5F5F0]">
            {section === 'shifts' ? 'Shift Templates & Roster Builder' : 'Holidays & Notices'}
          </h1>
          <p className="text-xs text-[#9CA3AF] mt-0.5">
            {section === 'shifts'
              ? 'Create reusable shift templates, assign single or split shifts per day, and review weekly staff rosters'
              : 'Publish company holidays and announcements visible across all staff devices'}
          </p>
        </div>

        <div className="inline-flex items-center gap-1 p-1 bg-[#0D1410] border border-white/[0.08] rounded-xl w-fit">
          <button
            type="button"
            onClick={() => setSection('shifts')}
            className={`px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors inline-flex items-center gap-1.5 whitespace-nowrap ${
              section === 'shifts'
                ? 'bg-[#A31C1B] text-[#F5F5F0] shadow-xs'
                : 'text-[#9CA3AF] hover:text-[#F5F5F0]'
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
                ? 'bg-[#A31C1B] text-[#F5F5F0] shadow-xs'
                : 'text-[#9CA3AF] hover:text-[#F5F5F0]'
            }`}
          >
            <Megaphone className="w-3.5 h-3.5" />
            <span>Holidays &amp; Notices</span>
          </button>
        </div>
      </div>

      {section === 'shifts' ? (
        <ShiftsRosterPanel canManageShifts={canManageShifts} />
      ) : (
        <div className="space-y-4">
          {feedback && (
            <div className="flex items-center gap-2 p-3.5 rounded-xl bg-[#0F3322] border border-[#4D7C3E]/40 text-xs text-[#86EFAC]">
              <CheckCircle2 className="w-4 h-4 text-[#6EE7B7] shrink-0" />
              <span>{feedback}</span>
            </div>
          )}

          {error && (
            <div className="flex items-start gap-2 p-3.5 rounded-xl bg-[#A31C1B]/20 border border-[#A31C1B]/45 text-xs text-[#FCA5A5]">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {canManageShifts && (
              <form
                onSubmit={handlePublishAnnouncement}
                className="lg:col-span-5 bg-[#171717] border border-white/[0.08] rounded-xl p-5 space-y-4 shadow-[0_10px_28px_rgba(0,0,0,0.4)]"
              >
                <h2 className="font-serif text-sm font-semibold text-[#F5F5F0]">
                  Publish Holiday or Notice
                </h2>

                <div>
                  <label className="block text-xs font-semibold text-[#D1D5DB] mb-1">
                    Category
                  </label>
                  <select
                    value={noticeCategory}
                    onChange={(e) => setNoticeCategory(e.target.value as AnnouncementCategory)}
                    className="w-full px-3 py-2 text-xs bg-[#0D1410] border border-[#F5F5F0]/14 text-[#F5F5F0] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#4D7C3E]/30 focus:border-[#4D7C3E]"
                  >
                    <option value="notice" className="bg-[#171717] text-[#F5F5F0]">
                      Company Notice
                    </option>
                    <option value="holiday" className="bg-[#171717] text-[#F5F5F0]">
                      Public / Company Holiday
                    </option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#D1D5DB] mb-1">Title</label>
                  <input
                    type="text"
                    required
                    value={noticeTitle}
                    onChange={(e) => setNoticeTitle(e.target.value)}
                    placeholder="e.g., Diwali Holiday or Shift Policy Update"
                    className="w-full px-3 py-2 text-xs bg-[#0D1410] border border-[#F5F5F0]/14 text-[#F5F5F0] placeholder:text-[#6B7280] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#4D7C3E]/30 focus:border-[#4D7C3E]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#D1D5DB] mb-1">
                    Event / Holiday Date (Optional)
                  </label>
                  <input
                    type="date"
                    value={noticeEventDate}
                    onChange={(e) => setNoticeEventDate(e.target.value)}
                    className="w-full px-3 py-2 text-xs font-mono bg-[#0D1410] border border-[#F5F5F0]/14 text-[#F5F5F0] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#4D7C3E]/30 focus:border-[#4D7C3E]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#D1D5DB] mb-1">
                    Message
                  </label>
                  <textarea
                    rows={3}
                    value={noticeMessage}
                    onChange={(e) => setNoticeMessage(e.target.value)}
                    placeholder="Details visible to all employees..."
                    className="w-full px-3 py-2 text-xs bg-[#0D1410] border border-[#F5F5F0]/14 text-[#F5F5F0] placeholder:text-[#6B7280] rounded-lg resize-none focus:outline-none focus:ring-2 focus:ring-[#4D7C3E]/30 focus:border-[#4D7C3E]"
                  />
                </div>

                <button
                  type="submit"
                  disabled={savingNotice}
                  className="w-full min-h-[40px] inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg bg-[#A31C1B] hover:bg-[#B92423] disabled:opacity-50 text-[#F5F5F0] text-xs font-semibold transition-colors"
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
              } bg-[#171717] border border-white/[0.08] rounded-xl overflow-hidden shadow-[0_10px_28px_rgba(0,0,0,0.4)]`}
            >
              <div className="px-5 py-4 border-b border-white/[0.08] bg-[#0D1410] flex items-center justify-between">
                <h2 className="font-serif text-sm font-semibold text-[#F5F5F0]">
                  Published Holidays &amp; Notices
                </h2>
                <span className="text-xs font-mono tabular-nums text-[#9CA3AF]">
                  {announcements.length} total
                </span>
              </div>

              {loadingNotices ? (
                <div className="p-10 text-center text-xs text-[#9CA3AF]">
                  Loading holidays and notices...
                </div>
              ) : announcements.length === 0 ? (
                <div className="p-10 text-center text-xs text-[#9CA3AF]">
                  No holidays or announcements published yet.
                </div>
              ) : (
                <div className="divide-y divide-white/[0.06]">
                  {announcements.map((item) => (
                    <div
                      key={item.id}
                      className="px-5 py-3.5 hover:bg-white/[0.02] transition-colors flex items-start justify-between gap-3 text-xs"
                    >
                      <div className="space-y-1">
                        <p className="font-semibold text-[#F5F5F0]">
                          {item.title}{' '}
                          <span className="text-[11px] font-medium text-[#86EFAC] capitalize">
                            · {item.category || 'notice'}
                          </span>
                        </p>
                        {item.message && <p className="text-[#D1D5DB]">{item.message}</p>}
                        <p className="text-[11px] font-mono tabular-nums text-[#6B7280]">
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
                          className="p-2 rounded-lg text-[#9CA3AF] hover:text-[#FCA5A5] hover:bg-[#A31C1B]/20 transition-colors shrink-0"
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
