'use client';

import React, { useCallback, useEffect, useState } from 'react';
import {
  Clock,
  Save,
  Loader2,
  AlertCircle,
  CheckCircle2,
  SlidersHorizontal,
} from 'lucide-react';
import { supabase } from '@/lib/supabase';
import {
  DEFAULT_ATTENDANCE_RULES,
  MAX_OPEN_SHIFT_HOURS,
  formatCutoffTimeLabel,
  formatHoursAsHHMM,
  normalizeAttendanceRules,
  normalizeDayCutoffTime,
  type AttendanceRules,
} from '@/lib/attendance-rules';

interface AttendanceSettingsCardProps {
  canEdit?: boolean;
  onSaved?: (rules: AttendanceRules) => void;
}

const FULL_DAY_PRESETS = [7.5, 8, 8.5, 9];
const HALF_DAY_PRESETS = [3.5, 4, 4.5, 5];
const CUTOFF_TIME_PRESETS = [
  { label: '02:00 AM', value: '02:00' },
  { label: '03:00 AM', value: '03:00' },
  { label: '04:00 AM', value: '04:00' },
  { label: '06:00 AM', value: '06:00' },
];

export default function AttendanceSettingsCard({
  canEdit = true,
  onSaved,
}: AttendanceSettingsCardProps) {
  const [fullDayInput, setFullDayInput] = useState(
    String(DEFAULT_ATTENDANCE_RULES.full_day_hours)
  );
  const [halfDayInput, setHalfDayInput] = useState(
    String(DEFAULT_ATTENDANCE_RULES.half_day_hours)
  );
  const [graceInput, setGraceInput] = useState(
    String(DEFAULT_ATTENDANCE_RULES.grace_minutes)
  );
  const [cutoffTimeInput, setCutoffTimeInput] = useState(
    DEFAULT_ATTENDANCE_RULES.day_cutoff_time
  );
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const loadRules = useCallback(async () => {
    await Promise.resolve();
    setLoading(true);
    try {
      const { data, error: fetchErr } = await supabase
        .from('app_settings')
        .select('*')
        .eq('id', 1)
        .maybeSingle();

      if (!fetchErr && data) {
        const normalized = normalizeAttendanceRules(
          data as Partial<AttendanceRules>
        );
        setFullDayInput(String(normalized.full_day_hours));
        setHalfDayInput(String(normalized.half_day_hours));
        setGraceInput(String(normalized.grace_minutes));
        setCutoffTimeInput(normalized.day_cutoff_time);
      }
    } catch {
      // Keep default values if schema migration not yet applied
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => {
      if (active) return loadRules();
    });
    return () => {
      active = false;
    };
  }, [loadRules]);

  const parsedFull = Number(fullDayInput);
  const parsedHalf = Number(halfDayInput);
  const parsedGrace = Number(graceInput);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEdit) return;
    setError(null);
    setFeedback(null);

    if (!Number.isFinite(parsedFull) || parsedFull <= 0 || parsedFull > 24) {
      setError('Full Day Minimum Hours must be between 0.5 and 24 hours.');
      return;
    }
    if (!Number.isFinite(parsedHalf) || parsedHalf <= 0 || parsedHalf >= parsedFull) {
      setError('Half Day Minimum Hours must be greater than 0 and less than Full Day hours.');
      return;
    }
    if (!Number.isFinite(parsedGrace) || parsedGrace < 0 || parsedGrace > 180) {
      setError('Grace Period must be between 0 and 180 minutes.');
      return;
    }

    const normalizedCutoff = normalizeDayCutoffTime(cutoffTimeInput);
    const nextRules: AttendanceRules = {
      full_day_hours: Number(parsedFull.toFixed(2)),
      half_day_hours: Number(parsedHalf.toFixed(2)),
      grace_minutes: Math.round(parsedGrace),
      day_cutoff_time: normalizedCutoff,
    };

    setSaving(true);
    try {
      let savedWithoutCutoffColumn = false;
      const { error: upsertErr } = await supabase.from('app_settings').upsert(
        {
          id: 1,
          full_day_hours: nextRules.full_day_hours,
          half_day_hours: nextRules.half_day_hours,
          grace_minutes: nextRules.grace_minutes,
          day_cutoff_time: nextRules.day_cutoff_time,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'id' }
      );

      if (upsertErr) {
        if (upsertErr.message.includes('day_cutoff_time')) {
          const { error: fallbackErr } = await supabase.from('app_settings').upsert(
            {
              id: 1,
              full_day_hours: nextRules.full_day_hours,
              half_day_hours: nextRules.half_day_hours,
              grace_minutes: nextRules.grace_minutes,
              updated_at: new Date().toISOString(),
            },
            { onConflict: 'id' }
          );
          if (fallbackErr) throw fallbackErr;
          savedWithoutCutoffColumn = true;
        } else if (
          upsertErr.message.includes('full_day_hours') ||
          upsertErr.message.includes('half_day_hours') ||
          upsertErr.message.includes('grace_minutes')
        ) {
          throw new Error(
            `Database columns missing (${upsertErr.message}). Run the latest supabase/migration.sql in Supabase SQL Editor.`
          );
        } else {
          throw upsertErr;
        }
      }

      if (savedWithoutCutoffColumn) {
        setFeedback(
          `Saved duty hours (Full ≥ ${nextRules.full_day_hours}h, Half ≥ ${nextRules.half_day_hours}h, Grace ${nextRules.grace_minutes}m). To persist custom Day Cutoff Time, add the day_cutoff_time column from supabase/migration.sql.`
        );
      } else {
        setFeedback(
          `Saved globally: Full Day ≥ ${nextRules.full_day_hours}h (${formatHoursAsHHMM(nextRules.full_day_hours)}), Half Day ≥ ${nextRules.half_day_hours}h (${formatHoursAsHHMM(nextRules.half_day_hours)}), Grace ${nextRules.grace_minutes}m, Cutoff ${formatCutoffTimeLabel(nextRules.day_cutoff_time)}.`
        );
      }
      onSaved?.(nextRules);
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : err && typeof err === 'object' && 'message' in err && typeof (err as { message?: unknown }).message === 'string'
            ? (err as { message: string }).message
            : 'Unable to save duty-hour settings.';
      setError(msg);
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="bg-white border border-slate-200 shadow-xs rounded-xl p-6 space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-200">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-emerald-50 border border-emerald-200 text-[#15803D] flex items-center justify-center shrink-0">
            <SlidersHorizontal className="w-5 h-5" />
          </div>
          <div>
            <h2 className="font-serif text-sm font-bold text-slate-900">
              Attendance &amp; Duty Hours Settings
            </h2>
            <p className="text-xs text-slate-600">
              Global thresholds persisted in Supabase for Full Day, Half Day, Late/Early grace &amp; overnight Day Cutoff
            </p>
          </div>
        </div>
        {!loading && Number.isFinite(parsedFull) && Number.isFinite(parsedHalf) && (
          <div className="text-[11px] font-mono tabular-nums text-[#15803D] bg-emerald-50 border border-emerald-200 px-3 py-1.5 rounded-lg whitespace-nowrap self-start sm:self-auto">
            Full ≥ {parsedFull || 8}h · Half ≥ {parsedHalf || 4}h · Grace {Math.round(parsedGrace || 0)}m · Cutoff {formatCutoffTimeLabel(cutoffTimeInput)}
          </div>
        )}
      </div>

      {feedback && (
        <div className="flex items-center gap-2 p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-[#15803D]">
          <CheckCircle2 className="w-4 h-4 text-[#15803D] shrink-0" />
          <span>{feedback}</span>
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="flex items-start gap-2 p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-[#A31C1B]"
        >
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}

      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-24 bg-slate-100 rounded-xl animate-pulse" />
          ))}
        </div>
      ) : (
        <form onSubmit={handleSave} className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
            {/* Full Day Minimum Hours */}
            <div className="p-4 rounded-xl border border-slate-200 bg-slate-50 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="full-day-hours-input"
                  className="text-xs font-bold text-slate-900"
                >
                  Full Day Minimum Hours
                </label>
                <span className="text-[11px] font-mono tabular-nums font-semibold text-[#15803D]">
                  {Number.isFinite(parsedFull) && parsedFull > 0
                    ? formatHoursAsHHMM(parsedFull)
                    : '08:00'}
                </span>
              </div>
              <input
                id="full-day-hours-input"
                type="number"
                step="0.25"
                min="0.5"
                max="24"
                required
                disabled={!canEdit}
                value={fullDayInput}
                onChange={(e) => setFullDayInput(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-300 rounded-lg bg-white text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#15803D]/20 focus:border-[#15803D] disabled:opacity-50"
              />
              {canEdit && (
                <div className="flex flex-wrap gap-1.5">
                  {FULL_DAY_PRESETS.map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setFullDayInput(String(preset))}
                      className={`px-2 py-0.5 rounded-md text-[11px] font-mono font-semibold border transition-colors ${
                        Number(fullDayInput) === preset
                          ? 'bg-[#A31C1B] text-white border-[#A31C1B]'
                          : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'
                      }`}
                    >
                      {preset}h
                    </button>
                  ))}
                </div>
              )}
              <p className="text-[11px] text-slate-600 leading-snug">
                Worked ≥ this threshold marks status as <strong className="text-slate-900">Present (Full Day)</strong>.
              </p>
            </div>

            {/* Half Day Minimum Hours */}
            <div className="p-4 rounded-xl border border-slate-200 bg-slate-50 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="half-day-hours-input"
                  className="text-xs font-bold text-slate-900"
                >
                  Half Day Minimum Hours
                </label>
                <span className="text-[11px] font-mono tabular-nums font-semibold text-amber-700">
                  {Number.isFinite(parsedHalf) && parsedHalf > 0
                    ? formatHoursAsHHMM(parsedHalf)
                    : '04:00'}
                </span>
              </div>
              <input
                id="half-day-hours-input"
                type="number"
                step="0.25"
                min="0.5"
                max="23.5"
                required
                disabled={!canEdit}
                value={halfDayInput}
                onChange={(e) => setHalfDayInput(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-300 rounded-lg bg-white text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#15803D]/20 focus:border-[#15803D] disabled:opacity-50"
              />
              {canEdit && (
                <div className="flex flex-wrap gap-1.5">
                  {HALF_DAY_PRESETS.map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setHalfDayInput(String(preset))}
                      className={`px-2 py-0.5 rounded-md text-[11px] font-mono font-semibold border transition-colors ${
                        Number(halfDayInput) === preset
                          ? 'bg-amber-600 text-white border-amber-600'
                          : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'
                      }`}
                    >
                      {preset}h
                    </button>
                  ))}
                </div>
              )}
              <p className="text-[11px] text-slate-600 leading-snug">
                Below this duration marks duty as <strong className="text-slate-900">Invalid / Punch Error</strong>.
              </p>
            </div>

            {/* Grace Period (Minutes) */}
            <div className="p-4 rounded-xl border border-slate-200 bg-slate-50 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="grace-minutes-input"
                  className="text-xs font-bold text-slate-900"
                >
                  Grace Period (Minutes)
                </label>
                <span className="text-[11px] font-mono tabular-nums font-semibold text-slate-700">
                  ±{Math.max(0, Math.round(parsedGrace || 0))}m
                </span>
              </div>
              <input
                id="grace-minutes-input"
                type="number"
                step="1"
                min="0"
                max="180"
                required
                disabled={!canEdit}
                value={graceInput}
                onChange={(e) => setGraceInput(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-300 rounded-lg bg-white text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#15803D]/20 focus:border-[#15803D] disabled:opacity-50"
              />
              {canEdit && (
                <div className="flex flex-wrap gap-1.5">
                  {[0, 5, 10, 15, 30].map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setGraceInput(String(preset))}
                      className={`px-2 py-0.5 rounded-md text-[11px] font-mono font-semibold border transition-colors ${
                        Number(graceInput) === preset
                          ? 'bg-[#A31C1B] text-white border-[#A31C1B]'
                          : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'
                      }`}
                    >
                      {preset}m
                    </button>
                  ))}
                </div>
              )}
              <p className="text-[11px] text-slate-600 leading-snug">
                Buffer for fixed-shift <strong className="text-slate-900">Late In</strong> &amp; <strong className="text-slate-900">Early Out</strong> marks (skipped for Open Shift).
              </p>
            </div>

            {/* Attendance Day Cutoff Time (Overnight Punch-Out Window) */}
            <div className="p-4 rounded-xl border border-slate-200 bg-slate-50 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="day-cutoff-time-input"
                  className="text-xs font-bold text-slate-900"
                >
                  Attendance Day Cutoff Time
                </label>
                <span className="text-[11px] font-mono tabular-nums font-semibold text-[#0E68B3]">
                  {formatCutoffTimeLabel(cutoffTimeInput)}
                </span>
              </div>
              <input
                id="day-cutoff-time-input"
                type="time"
                required
                disabled={!canEdit}
                value={cutoffTimeInput}
                onChange={(e) => setCutoffTimeInput(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-300 rounded-lg bg-white text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#0E68B3]/20 focus:border-[#0E68B3] disabled:opacity-50"
              />
              {canEdit && (
                <div className="flex flex-wrap gap-1.5">
                  {CUTOFF_TIME_PRESETS.map((preset) => (
                    <button
                      key={preset.value}
                      type="button"
                      onClick={() => setCutoffTimeInput(preset.value)}
                      className={`px-2 py-0.5 rounded-md text-[11px] font-mono font-semibold border transition-colors ${
                        normalizeDayCutoffTime(cutoffTimeInput) === preset.value
                          ? 'bg-[#0E68B3] text-white border-[#0E68B3]'
                          : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'
                      }`}
                    >
                      {preset.label}
                    </button>
                  ))}
                </div>
              )}
              <p className="text-[11px] text-slate-600 leading-snug">
                Previous day&apos;s open shifts stay punch-out-able past midnight until this time (max{' '}
                <strong className="text-slate-900">{MAX_OPEN_SHIFT_HOURS}h</strong>), then mark as{' '}
                <strong className="text-slate-900">Invalid / Punch Error</strong>.
              </p>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
            <div className="flex items-center gap-2 text-xs text-slate-600">
              <Clock className="w-4 h-4 text-[#15803D] shrink-0" />
              <span>
                Changes apply immediately to all staff punch evaluations, calendars &amp; payroll calculations.
              </span>
            </div>

            {canEdit && (
              <button
                type="submit"
                disabled={saving}
                className="min-h-[40px] px-4 py-2 rounded-xl bg-[#A31C1B] hover:bg-[#B92423] disabled:opacity-40 text-white text-xs font-semibold inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap shrink-0"
              >
                {saving ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Save className="w-4 h-4" />
                )}
                <span>Save Duty Hour Rules</span>
              </button>
            )}
          </div>
        </form>
      )}
    </section>
  );
}
