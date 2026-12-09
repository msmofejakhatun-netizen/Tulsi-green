'use client';

import React, { useEffect, useState, useCallback } from 'react';
import {
  MapPin,
  Plus,
  Crosshair,
  ExternalLink,
  Edit3,
  Trash2,
  X,
  Loader2,
  AlertCircle,
  CheckCircle2,
} from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { getCurrentBrowserPosition, getGoogleMapsUrl } from '@/lib/geo';
import type { Branch } from '@/types/database';

interface BranchesPanelProps {
  isAdmin: boolean;
}

interface BranchFormState {
  name: string;
  address: string;
  latitude: string;
  longitude: string;
  radius_meters: string;
}

const DEFAULT_BRANCH_FORM: BranchFormState = {
  name: '',
  address: '',
  latitude: '',
  longitude: '',
  radius_meters: '100',
};

export default function BranchesPanel({ isAdmin }: BranchesPanelProps) {
  const [branches, setBranches] = useState<Branch[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const [modalOpen, setModalOpen] = useState(false);
  const [editingBranch, setEditingBranch] = useState<Branch | null>(null);
  const [form, setForm] = useState<BranchFormState>(DEFAULT_BRANCH_FORM);
  const [capturingGps, setCapturingGps] = useState(false);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const loadBranches = useCallback(async () => {
    await Promise.resolve();
    setLoading(true);
    setError(null);
    try {
      const { data, error: fetchErr } = await supabase
        .from('branches')
        .select('*')
        .order('created_at', { ascending: false });

      if (fetchErr) throw fetchErr;
      setBranches((data as Branch[]) ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load branch locations.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => {
      if (active) return loadBranches();
    });
    return () => {
      active = false;
    };
  }, [loadBranches]);

  const openAddModal = () => {
    setEditingBranch(null);
    setForm(DEFAULT_BRANCH_FORM);
    setFormError(null);
    setModalOpen(true);
  };

  const openEditModal = (branch: Branch) => {
    setEditingBranch(branch);
    setForm({
      name: branch.name,
      address: branch.address || '',
      latitude: String(branch.latitude),
      longitude: String(branch.longitude),
      radius_meters: String(branch.radius_meters),
    });
    setFormError(null);
    setModalOpen(true);
  };

  const handleCaptureLiveLocation = async () => {
    setCapturingGps(true);
    setFormError(null);
    try {
      const pos = await getCurrentBrowserPosition();
      setForm((prev) => ({
        ...prev,
        latitude: String(pos.latitude),
        longitude: String(pos.longitude),
      }));
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Unable to capture live GPS location.');
    } finally {
      setCapturingGps(false);
    }
  };

  const handleSaveBranch = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setFeedback(null);

    const lat = Number(form.latitude);
    const lng = Number(form.longitude);
    const radius = Math.round(Number(form.radius_meters));

    if (!form.name.trim()) {
      setFormError('Branch name is required.');
      return;
    }
    if (!Number.isFinite(lat) || lat < -90 || lat > 90) {
      setFormError('Enter a valid Latitude between -90 and 90.');
      return;
    }
    if (!Number.isFinite(lng) || lng < -180 || lng > 180) {
      setFormError('Enter a valid Longitude between -180 and 180.');
      return;
    }
    if (!Number.isFinite(radius) || radius < 10) {
      setFormError('Geofence radius must be at least 10 meters.');
      return;
    }

    setSaving(true);
    try {
      const payload = {
        name: form.name.trim(),
        address: form.address.trim(),
        latitude: lat,
        longitude: lng,
        radius_meters: radius,
      };

      if (editingBranch) {
        const { error: updateErr } = await supabase
          .from('branches')
          .update(payload)
          .eq('id', editingBranch.id);
        if (updateErr) throw updateErr;
        setFeedback(`Updated geofence settings for ${payload.name}.`);
      } else {
        const { error: insertErr } = await supabase.from('branches').insert(payload);
        if (insertErr) throw insertErr;
        setFeedback(`Created branch ${payload.name} with ${radius}m geofence.`);
      }

      setModalOpen(false);
      await loadBranches();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Failed to save branch location.');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteBranch = async (branch: Branch) => {
    setError(null);
    setFeedback(null);
    try {
      const { error: delErr } = await supabase.from('branches').delete().eq('id', branch.id);
      if (delErr) throw delErr;
      setFeedback(`Deleted branch ${branch.name}.`);
      await loadBranches();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete branch.');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="font-serif text-xl font-bold text-[#F5F5F0]">Branches &amp; Geofence Zones</h2>
          <p className="text-sm text-[#9CA3AF] mt-0.5">
            Configure outlet GPS coordinates and allowed check-in radius in meters
          </p>
        </div>
        <button
          type="button"
          onClick={openAddModal}
          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-[#A31C1B] hover:bg-[#B92423] text-[#F5F5F0] text-xs font-semibold transition-colors whitespace-nowrap shrink-0 self-start sm:self-auto"
        >
          <Plus className="w-4 h-4" />
          <span>Add Branch Location</span>
        </button>
      </div>

      {feedback && (
        <div className="flex items-center gap-2.5 p-3.5 rounded-xl bg-[#0F3322] border border-[#4D7C3E]/40 text-sm text-[#86EFAC]">
          <CheckCircle2 className="w-4 h-4 shrink-0 text-[#6EE7B7]" />
          <span>{feedback}</span>
        </div>
      )}

      {error && (
        <div className="flex items-center gap-2.5 p-3.5 rounded-xl bg-[#A31C1B]/20 border border-[#A31C1B]/45 text-sm text-[#FCA5A5]">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-44 bg-[#171717] border border-white/[0.08] rounded-xl animate-pulse" />
          ))}
        </div>
      ) : branches.length === 0 ? (
        <div className="bg-[#171717] border border-white/[0.08] shadow-[0_10px_28px_rgba(0,0,0,0.4)] rounded-xl p-12 text-center">
          <MapPin className="w-8 h-8 text-[#6B7280] mx-auto mb-3" />
          <p className="text-sm font-semibold text-[#F5F5F0]">No branches configured yet</p>
          <p className="text-xs text-[#9CA3AF] mt-1 mb-4">
            Add your first store or office location to enable GPS geofence attendance validation.
          </p>
          <button
            type="button"
            onClick={openAddModal}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#A31C1B] hover:bg-[#B92423] text-[#F5F5F0] text-xs font-semibold transition-colors"
          >
            <Plus className="w-4 h-4" />
            <span>Create First Branch</span>
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {branches.map((branch) => (
            <div
              key={branch.id}
              className="bg-[#171717] border border-white/[0.08] shadow-[0_10px_28px_rgba(0,0,0,0.4)] rounded-xl p-5 flex flex-col justify-between gap-4"
            >
              <div>
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h3 className="font-semibold text-[#F5F5F0]">{branch.name}</h3>
                    <p className="text-xs text-[#9CA3AF] mt-0.5">
                      {branch.address || 'No street address specified'}
                    </p>
                  </div>
                  <span className="text-xs font-mono tabular-nums font-semibold text-[#86EFAC] bg-[#0F3322] border border-[#4D7C3E]/40 px-2 py-0.5 rounded-md shrink-0">
                    {branch.radius_meters}m zone
                  </span>
                </div>

                <div className="mt-4 pt-3 border-t border-white/[0.08] grid grid-cols-2 gap-3 text-xs">
                  <div>
                    <p className="text-[#9CA3AF]">Latitude</p>
                    <p className="font-mono tabular-nums text-[#F5F5F0] mt-0.5">
                      {branch.latitude.toFixed(6)}
                    </p>
                  </div>
                  <div>
                    <p className="text-[#9CA3AF]">Longitude</p>
                    <p className="font-mono tabular-nums text-[#F5F5F0] mt-0.5">
                      {branch.longitude.toFixed(6)}
                    </p>
                  </div>
                </div>
              </div>

              <div className="flex items-center justify-between pt-3 border-t border-white/[0.08]">
                <a
                  href={getGoogleMapsUrl(branch.latitude, branch.longitude)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-[#86EFAC] hover:underline"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  <span>View on Map</span>
                </a>

                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => openEditModal(branch)}
                    className="p-2 rounded-lg border border-white/[0.08] bg-white/[0.04] text-[#D1D5DB] hover:text-[#F5F5F0] hover:bg-white/[0.1] transition-colors"
                    aria-label={`Edit ${branch.name}`}
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                  </button>
                  {isAdmin && (
                    <button
                      type="button"
                      onClick={() => handleDeleteBranch(branch)}
                      className="p-2 rounded-lg border border-white/[0.08] bg-white/[0.04] text-[#9CA3AF] hover:text-[#FCA5A5] hover:bg-[#A31C1B]/20 transition-colors"
                      aria-label={`Delete ${branch.name}`}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Add / Edit Branch Modal */}
      {modalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-[#171717] border border-white/[0.08] rounded-xl w-full max-w-lg shadow-[0_12px_36px_rgba(0,0,0,0.6)]">
            <div className="flex items-center justify-between px-6 py-4 border-b border-white/[0.08]">
              <h3 className="font-serif text-base font-semibold text-[#F5F5F0]">
                {editingBranch ? `Edit Branch — ${editingBranch.name}` : 'Add Branch & Geofence'}
              </h3>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="p-2 rounded-lg text-[#9CA3AF] hover:bg-white/[0.08] hover:text-[#F5F5F0]"
                aria-label="Close modal"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveBranch} className="p-6 space-y-4">
              {formError && (
                <div className="flex items-start gap-2 p-3 rounded-lg bg-[#A31C1B]/20 border border-[#A31C1B]/45 text-xs text-[#FCA5A5]">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{formError}</span>
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold text-[#D1D5DB] mb-1">
                  Branch / Outlet Name
                </label>
                <input
                  type="text"
                  required
                  value={form.name}
                  onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
                  placeholder="e.g. Koramangala Flagship Outlet"
                  className="w-full px-3 py-2 text-sm bg-[#0D1410] border border-[#F5F5F0]/14 text-[#F5F5F0] placeholder:text-[#6B7280] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#4D7C3E]/30 focus:border-[#4D7C3E]"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#D1D5DB] mb-1">
                  Address
                </label>
                <input
                  type="text"
                  value={form.address}
                  onChange={(e) => setForm((f) => ({ ...f, address: e.target.value }))}
                  placeholder="Street, area, city"
                  className="w-full px-3 py-2 text-sm bg-[#0D1410] border border-[#F5F5F0]/14 text-[#F5F5F0] placeholder:text-[#6B7280] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#4D7C3E]/30 focus:border-[#4D7C3E]"
                />
              </div>

              <div className="pt-1">
                <div className="flex items-center justify-between mb-2">
                  <span className="text-xs font-semibold text-[#D1D5DB]">GPS Coordinates</span>
                  <button
                    type="button"
                    onClick={handleCaptureLiveLocation}
                    disabled={capturingGps}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#1F5E3B] hover:bg-[#277349] disabled:opacity-40 text-[#F5F5F0] text-xs font-medium transition-colors"
                  >
                    {capturingGps ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Crosshair className="w-3.5 h-3.5" />
                    )}
                    <span>Capture Live Location</span>
                  </button>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] text-[#9CA3AF] mb-1">Latitude</label>
                    <input
                      type="number"
                      step="any"
                      required
                      value={form.latitude}
                      onChange={(e) => setForm((f) => ({ ...f, latitude: e.target.value }))}
                      placeholder="23.022500"
                      className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-[#0D1410] border border-[#F5F5F0]/14 text-[#F5F5F0] placeholder:text-[#6B7280] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#4D7C3E]/30 focus:border-[#4D7C3E]"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-[#9CA3AF] mb-1">Longitude</label>
                    <input
                      type="number"
                      step="any"
                      required
                      value={form.longitude}
                      onChange={(e) => setForm((f) => ({ ...f, longitude: e.target.value }))}
                      placeholder="72.571400"
                      className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-[#0D1410] border border-[#F5F5F0]/14 text-[#F5F5F0] placeholder:text-[#6B7280] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#4D7C3E]/30 focus:border-[#4D7C3E]"
                    />
                  </div>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#D1D5DB] mb-1.5">
                  Geofence Radius (meters)
                </label>
                <div className="flex flex-wrap items-center gap-2">
                  {[50, 100, 200, 500].map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setForm((f) => ({ ...f, radius_meters: String(preset) }))}
                      className={`px-3 py-1.5 text-xs font-mono tabular-nums rounded-lg border transition-colors ${
                        Number(form.radius_meters) === preset
                          ? 'bg-[#0F3322] border-[#4D7C3E] text-[#86EFAC] font-semibold'
                          : 'border-white/[0.08] bg-white/[0.04] text-[#D1D5DB] hover:bg-white/[0.1]'
                      }`}
                    >
                      {preset}m
                    </button>
                  ))}
                  <input
                    type="number"
                    min="10"
                    max="10000"
                    required
                    value={form.radius_meters}
                    onChange={(e) => setForm((f) => ({ ...f, radius_meters: e.target.value }))}
                    className="w-24 px-3 py-1.5 text-xs font-mono tabular-nums bg-[#0D1410] border border-[#F5F5F0]/14 text-[#F5F5F0] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#4D7C3E]/30 focus:border-[#4D7C3E]"
                  />
                </div>
              </div>

              <div className="pt-4 border-t border-white/[0.08] flex items-center justify-end gap-3">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="px-4 py-2 text-xs font-medium rounded-lg border border-white/[0.08] bg-white/[0.05] text-[#D1D5DB] hover:bg-white/[0.1]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-lg bg-[#A31C1B] hover:bg-[#B92423] disabled:opacity-40 text-[#F5F5F0] transition-colors"
                >
                  {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>{editingBranch ? 'Save Branch' : 'Create Branch'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
