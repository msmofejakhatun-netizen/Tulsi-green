'use client';

import React, { useEffect, useState, useCallback, useMemo } from 'react';
import {
  Smartphone,
  CheckCircle2,
  XCircle,
  Clock,
  RefreshCw,
  Search,
  AlertCircle,
  ShieldCheck,
  RotateCcw,
  Loader2,
  Lock,
  Unlock,
} from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { normalizeStoredDeviceId, resolveDeviceChangeRequest } from '@/lib/device';
import type {
  DeviceChangeRequest,
  DeviceChangeStatus,
  UserProfile,
} from '@/types/database';

interface DeviceRequestsPanelProps {
  canResetDevices?: boolean;
  onRequestsUpdated?: () => void;
}

type PanelView = 'requests' | 'devices';

function formatDateTime(iso?: string | null): string {
  if (!iso) return '—';
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return iso;
  return parsed.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function shortenDeviceId(deviceId?: string | null): string {
  if (!deviceId) return '—';
  const trimmed = deviceId.trim();
  if (trimmed.length <= 18) return trimmed;
  return `${trimmed.slice(0, 10)}…${trimmed.slice(-6)}`;
}

export default function DeviceRequestsPanel({
  canResetDevices = true,
  onRequestsUpdated,
}: DeviceRequestsPanelProps) {
  const [view, setView] = useState<PanelView>('requests');
  const [statusFilter, setStatusFilter] = useState<'all' | DeviceChangeStatus>('pending');
  const [searchQuery, setSearchQuery] = useState('');

  const [requests, setRequests] = useState<DeviceChangeRequest[]>([]);
  const [users, setUsers] = useState<UserProfile[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [processingId, setProcessingId] = useState<string | null>(null);
  const [resettingUserId, setResettingUserId] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    await Promise.resolve();
    setLoading(true);
    setError(null);
    try {
      const [reqRes, usersRes] = await Promise.all([
        supabase
          .from('device_change_requests')
          .select('*')
          .order('created_at', { ascending: false })
          .limit(200),
        supabase
          .from('users')
          .select('*, branches(*)')
          .order('full_name', { ascending: true }),
      ]);

      if (reqRes.error) {
        throw new Error(
          `Unable to load device_change_requests (${reqRes.error.message}). Ensure the device lock SQL migration has been run.`
        );
      }
      if (usersRes.error) throw usersRes.error;

      setRequests((reqRes.data as DeviceChangeRequest[]) ?? []);
      setUsers((usersRes.data as UserProfile[]) ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load device access data.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => {
      if (active) return loadData();
    });

    const channel = supabase
      .channel('device-change-requests-live')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'device_change_requests' },
        () => {
          if (active) void loadData();
        }
      )
      .subscribe();

    return () => {
      active = false;
      supabase.removeChannel(channel);
    };
  }, [loadData]);

  const userMap = useMemo(() => {
    const map = new Map<string, UserProfile>();
    users.forEach((u) => map.set(u.id, u));
    return map;
  }, [users]);

  const pendingCount = useMemo(
    () => requests.filter((r) => r.status === 'pending').length,
    [requests]
  );
  const approvedCount = useMemo(
    () => requests.filter((r) => r.status === 'approved').length,
    [requests]
  );

  const trackedStaff = useMemo(
    () => users.filter((u) => u.role !== 'admin' && u.onboarding_status !== 'rejected'),
    [users]
  );

  const boundDeviceCount = useMemo(
    () => trackedStaff.filter((u) => Boolean(normalizeStoredDeviceId(u.registered_device_id))).length,
    [trackedStaff]
  );

  const filteredRequests = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return requests.filter((req) => {
      if (statusFilter !== 'all' && req.status !== statusFilter) return false;
      if (!q) return true;
      const emp = userMap.get(req.user_id);
      return (
        (emp?.full_name || '').toLowerCase().includes(q) ||
        (emp?.email || '').toLowerCase().includes(q) ||
        (emp?.phone || '').toLowerCase().includes(q) ||
        (req.requested_device_label || '').toLowerCase().includes(q) ||
        (req.requested_device_id || '').toLowerCase().includes(q)
      );
    });
  }, [requests, statusFilter, searchQuery, userMap]);

  const filteredDevices = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return trackedStaff.filter((u) => {
      if (!q) return true;
      return (
        u.full_name.toLowerCase().includes(q) ||
        u.email.toLowerCase().includes(q) ||
        (u.phone || '').toLowerCase().includes(q) ||
        (u.registered_device_label || '').toLowerCase().includes(q) ||
        (u.branches?.name || '').toLowerCase().includes(q)
      );
    });
  }, [trackedStaff, searchQuery]);

  const handleResolveRequest = async (req: DeviceChangeRequest, approve: boolean) => {
    setProcessingId(req.id);
    setError(null);
    setFeedback(null);
    try {
      await resolveDeviceChangeRequest(req.id, approve);
      const empName = userMap.get(req.user_id)?.full_name || 'Employee';
      setFeedback(
        approve
          ? `Approved device change for ${empName}. Their account is now bound to "${req.requested_device_label || 'Approved Device'}".`
          : `Rejected device change request for ${empName}.`
      );
      await loadData();
      onRequestsUpdated?.();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Unable to process device change request.'
      );
    } finally {
      setProcessingId(null);
    }
  };

  const handleResetDevice = async (emp: UserProfile) => {
    setResettingUserId(emp.id);
    setError(null);
    setFeedback(null);
    try {
      const { error: updateErr } = await supabase
        .from('users')
        .update({
          registered_device_id: null,
          registered_device_label: '',
        })
        .eq('id', emp.id);

      if (updateErr) throw updateErr;

      setFeedback(
        `Reset registered device for ${emp.full_name}. Their next sign-in will automatically bind their new device.`
      );
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to reset registered device.');
    } finally {
      setResettingUserId(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="font-serif text-xl font-bold text-[#F5F5F0]">Device Lock &amp; Change Requests</h2>
          <p className="text-sm text-[#9CA3AF] mt-0.5">
            Review employee device switch approvals and manage single-device attendance bindings.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadData()}
          disabled={loading}
          className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border border-white/[0.08] bg-white/[0.05] hover:bg-white/[0.1] text-[#D1D5DB] text-xs font-medium transition-colors self-start sm:self-auto whitespace-nowrap"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>Refresh</span>
        </button>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div
          className={`rounded-xl border p-4 shadow-[0_10px_28px_rgba(0,0,0,0.4)] ${
            pendingCount > 0
              ? 'border-amber-500/40 bg-amber-950/35'
              : 'border-white/[0.08] bg-[#171717]'
          }`}
        >
          <div className="flex items-center justify-between">
            <p className="text-xs font-medium text-[#9CA3AF]">Pending Approvals</p>
            <Clock
              className={`w-4 h-4 ${pendingCount > 0 ? 'text-amber-300' : 'text-[#6B7280]'}`}
            />
          </div>
          <p className="text-2xl font-bold font-mono tabular-nums text-[#F5F5F0] mt-1.5">
            {pendingCount}
          </p>
        </div>

        <div className="rounded-xl border border-white/[0.08] p-4 bg-[#171717] shadow-[0_10px_28px_rgba(0,0,0,0.4)]">
          <div className="flex items-center justify-between">
            <p className="text-xs font-medium text-[#9CA3AF]">Approved Switches</p>
            <ShieldCheck className="w-4 h-4 text-[#6EE7B7]" />
          </div>
          <p className="text-2xl font-bold font-mono tabular-nums text-[#F5F5F0] mt-1.5">
            {approvedCount}
          </p>
        </div>

        <div className="rounded-xl border border-white/[0.08] p-4 bg-[#171717] shadow-[0_10px_28px_rgba(0,0,0,0.4)]">
          <div className="flex items-center justify-between">
            <p className="text-xs font-medium text-[#9CA3AF]">Locked Staff Devices</p>
            <Smartphone className="w-4 h-4 text-[#9CA3AF]" />
          </div>
          <p className="text-2xl font-bold font-mono tabular-nums text-[#F5F5F0] mt-1.5">
            {boundDeviceCount}
            <span className="text-xs font-sans font-normal text-[#6B7280] ml-1.5">
              / {trackedStaff.length} staff
            </span>
          </p>
        </div>
      </div>

      {/* Alerts */}
      {error && (
        <div className="flex items-start gap-2.5 p-3.5 rounded-xl bg-[#A31C1B]/20 border border-[#A31C1B]/45 text-xs text-[#FCA5A5]">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}

      {feedback && (
        <div className="flex items-start gap-2.5 p-3.5 rounded-xl bg-[#0F3322] border border-[#4D7C3E]/40 text-xs text-[#86EFAC]">
          <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-[#6EE7B7]" />
          <span>{feedback}</span>
        </div>
      )}

      {/* View Switcher & Search */}
      <div className="bg-[#171717] border border-white/[0.08] rounded-xl p-4 space-y-4 shadow-[0_10px_28px_rgba(0,0,0,0.4)]">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="inline-flex p-1 bg-[#0D1410] border border-white/[0.06] rounded-lg self-start">
            <button
              type="button"
              onClick={() => setView('requests')}
              className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap ${
                view === 'requests'
                  ? 'bg-[#A31C1B] text-[#F5F5F0] shadow-xs'
                  : 'text-[#9CA3AF] hover:text-[#F5F5F0]'
              }`}
            >
              Change Requests ({pendingCount} pending)
            </button>
            <button
              type="button"
              onClick={() => setView('devices')}
              className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap ${
                view === 'devices'
                  ? 'bg-[#A31C1B] text-[#F5F5F0] shadow-xs'
                  : 'text-[#9CA3AF] hover:text-[#F5F5F0]'
              }`}
            >
              Registered Devices ({trackedStaff.length})
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {view === 'requests' && (
              <div className="inline-flex items-center gap-1 bg-[#0D1410] border border-white/[0.06] p-1 rounded-lg">
                {(['pending', 'approved', 'rejected', 'all'] as const).map((status) => (
                  <button
                    key={status}
                    type="button"
                    onClick={() => setStatusFilter(status)}
                    className={`px-2.5 py-1 rounded-md text-xs font-medium capitalize transition-colors ${
                      statusFilter === status
                        ? 'bg-[#A31C1B] text-[#F5F5F0] font-semibold shadow-xs'
                        : 'text-[#9CA3AF] hover:text-[#F5F5F0]'
                    }`}
                  >
                    {status}
                  </button>
                ))}
              </div>
            )}

            <div className="relative min-w-[220px] flex-1 sm:flex-initial">
              <Search className="w-3.5 h-3.5 text-[#6B7280] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search employee or device..."
                className="w-full pl-8 pr-3 py-1.5 text-xs bg-[#0D1410] border border-[#F5F5F0]/14 text-[#F5F5F0] placeholder:text-[#6B7280] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#4D7C3E]/30 focus:border-[#4D7C3E]"
              />
            </div>
          </div>
        </div>

        {/* Content */}
        {loading ? (
          <div className="py-12 flex items-center justify-center gap-2 text-xs text-[#9CA3AF]">
            <Loader2 className="w-4 h-4 animate-spin text-[#6EE7B7]" />
            <span>Loading device records...</span>
          </div>
        ) : view === 'requests' ? (
          filteredRequests.length === 0 ? (
            <div className="py-12 text-center border border-dashed border-white/[0.12] rounded-xl space-y-1.5 bg-[#0D1410]/40">
              <Smartphone className="w-8 h-8 text-[#6B7280] mx-auto" />
              <p className="text-sm font-semibold text-[#F5F5F0]">
                No {statusFilter === 'all' ? '' : statusFilter} device change requests
              </p>
              <p className="text-xs text-[#9CA3AF]">
                When an employee attempts to sign in on a new phone or browser, their request will
                appear here for approval.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-white/[0.06] border border-white/[0.08] rounded-xl overflow-hidden">
              {filteredRequests.map((req) => {
                const emp = userMap.get(req.user_id);
                const reviewer = req.reviewed_by ? userMap.get(req.reviewed_by) : null;
                const isBusy = processingId === req.id;

                return (
                  <div
                    key={req.id}
                    className="p-4 bg-[#171717] hover:bg-white/[0.02] transition-colors flex flex-col lg:flex-row lg:items-center justify-between gap-4"
                  >
                    <div className="space-y-1.5 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="text-sm font-bold text-[#F5F5F0]">
                          {emp?.full_name || 'Unknown Employee'}
                        </p>
                        {emp?.role && (
                          <span className="text-[11px] font-semibold uppercase tracking-wide px-2 py-0.5 rounded bg-[#242424] text-[#D1D5DB] border border-white/[0.08]">
                            {emp.role}
                          </span>
                        )}
                        <span
                          className={`text-[11px] font-semibold capitalize px-2 py-0.5 rounded border ${
                            req.status === 'pending'
                              ? 'bg-amber-950/75 text-amber-300 border-amber-500/35'
                              : req.status === 'approved'
                                ? 'bg-[#0F3322] text-[#6EE7B7] border-[#4D7C3E]/40'
                                : 'bg-[#A31C1B]/25 text-[#FCA5A5] border-[#A31C1B]/45'
                          }`}
                        >
                          {req.status}
                        </span>
                      </div>

                      <p className="text-xs text-[#9CA3AF]">
                        {emp?.email || '—'}
                        {emp?.phone ? ` · ${emp.phone}` : ''}
                        {emp?.branches?.name ? ` · ${emp.branches.name}` : ''}
                      </p>

                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs pt-0.5">
                        <span className="text-[#D1D5DB]">
                          <strong className="text-[#F5F5F0]">Requested Device:</strong>{' '}
                          {req.requested_device_label || 'New Device'}{' '}
                          <span className="font-mono text-[11px] text-[#6B7280]">
                            ({shortenDeviceId(req.requested_device_id)})
                          </span>
                        </span>
                        <span className="text-[#9CA3AF]">
                          Submitted {formatDateTime(req.created_at)}
                        </span>
                      </div>

                      {req.status !== 'pending' && (
                        <p className="text-[11px] text-[#9CA3AF]">
                          {req.status === 'approved' ? 'Approved' : 'Rejected'}
                          {reviewer ? ` by ${reviewer.full_name}` : ''}
                          {req.reviewed_at ? ` on ${formatDateTime(req.reviewed_at)}` : ''}
                        </p>
                      )}
                    </div>

                    {req.status === 'pending' && (
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleResolveRequest(req, true)}
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#1F5E3B] hover:bg-[#277349] disabled:opacity-50 text-[#F5F5F0] text-xs font-semibold transition-colors whitespace-nowrap"
                        >
                          {isBusy ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <CheckCircle2 className="w-3.5 h-3.5" />
                          )}
                          <span>Approve Switch</span>
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleResolveRequest(req, false)}
                          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#A31C1B]/45 bg-[#A31C1B]/15 hover:bg-[#A31C1B]/25 disabled:opacity-50 text-[#FCA5A5] text-xs font-semibold transition-colors whitespace-nowrap"
                        >
                          <XCircle className="w-3.5 h-3.5" />
                          <span>Reject</span>
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )
        ) : filteredDevices.length === 0 ? (
          <div className="py-12 text-center border border-dashed border-white/[0.12] rounded-xl text-xs text-[#9CA3AF] bg-[#0D1410]/40">
            No matching employees found.
          </div>
        ) : (
          <div className="overflow-x-auto border border-white/[0.08] rounded-xl">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#0D1410] border-b border-white/[0.08] text-[#9CA3AF]">
                <tr>
                  <th className="px-4 py-3 font-semibold">Employee</th>
                  <th className="px-4 py-3 font-semibold">Branch</th>
                  <th className="px-4 py-3 font-semibold">Device Lock Status</th>
                  <th className="px-4 py-3 font-semibold">Registered Device</th>
                  {canResetDevices && (
                    <th className="px-4 py-3 font-semibold text-right">Action</th>
                  )}
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.06] bg-[#171717]">
                {filteredDevices.map((emp) => {
                  const isBound = Boolean(normalizeStoredDeviceId(emp.registered_device_id));
                  const isResetting = resettingUserId === emp.id;
                  return (
                    <tr key={emp.id} className="hover:bg-white/[0.03] transition-colors">
                      <td className="px-4 py-3">
                        <p className="font-semibold text-[#F5F5F0]">{emp.full_name}</p>
                        <p className="text-[11px] text-[#9CA3AF]">
                          {emp.email}
                          {emp.phone ? ` · ${emp.phone}` : ''}
                        </p>
                      </td>
                      <td className="px-4 py-3 text-[#D1D5DB]">
                        {emp.branches?.name || 'Unassigned'}
                      </td>
                      <td className="px-4 py-3">
                        {isBound ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#0F3322] text-[#6EE7B7] border border-[#4D7C3E]/40 font-semibold">
                            <Lock className="w-3 h-3" />
                            <span>Locked</span>
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#242424] text-[#D1D5DB] border border-white/[0.08] font-medium">
                            <Unlock className="w-3 h-3" />
                            <span>Unbound</span>
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        {isBound ? (
                          <div>
                            <p className="font-medium text-[#F5F5F0]">
                              {emp.registered_device_label?.trim() || 'Registered Device'}
                            </p>
                            <p className="text-[11px] font-mono text-[#6B7280]">
                              {shortenDeviceId(emp.registered_device_id)}
                            </p>
                          </div>
                        ) : (
                          <span className="text-[#6B7280]">Binds automatically on first login</span>
                        )}
                      </td>
                      {canResetDevices && (
                        <td className="px-4 py-3 text-right">
                          {isBound ? (
                            <button
                              type="button"
                              disabled={isResetting}
                              onClick={() => void handleResetDevice(emp)}
                              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-white/[0.08] bg-white/[0.05] hover:bg-white/[0.1] disabled:opacity-50 text-[#D1D5DB] font-semibold transition-colors whitespace-nowrap"
                            >
                              {isResetting ? (
                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              ) : (
                                <RotateCcw className="w-3.5 h-3.5" />
                              )}
                              <span>Reset Device</span>
                            </button>
                          ) : (
                            <span className="text-[#6B7280]">—</span>
                          )}
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
