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
          <h2 className="font-serif text-xl font-bold text-slate-900">Device Lock &amp; Change Requests</h2>
          <p className="text-sm text-slate-600 mt-0.5">
            Review employee device switch approvals and manage single-device attendance bindings.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadData()}
          disabled={loading}
          className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-medium shadow-xs transition-colors self-start sm:self-auto whitespace-nowrap"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>Refresh</span>
        </button>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div
          className={`rounded-xl border p-4 shadow-xs ${
            pendingCount > 0
              ? 'border-amber-200 bg-amber-50'
              : 'border-slate-200 bg-white'
          }`}
        >
          <div className="flex items-center justify-between">
            <p className={`text-xs font-medium ${pendingCount > 0 ? 'text-amber-800' : 'text-slate-500'}`}>
              Pending Approvals
            </p>
            <Clock
              className={`w-4 h-4 ${pendingCount > 0 ? 'text-amber-600' : 'text-slate-400'}`}
            />
          </div>
          <p className="text-2xl font-bold font-mono tabular-nums text-slate-900 mt-1.5">
            {pendingCount}
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 p-4 bg-white shadow-xs">
          <div className="flex items-center justify-between">
            <p className="text-xs font-medium text-slate-500">Approved Switches</p>
            <ShieldCheck className="w-4 h-4 text-[#15803D]" />
          </div>
          <p className="text-2xl font-bold font-mono tabular-nums text-slate-900 mt-1.5">
            {approvedCount}
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 p-4 bg-white shadow-xs">
          <div className="flex items-center justify-between">
            <p className="text-xs font-medium text-slate-500">Locked Staff Devices</p>
            <Smartphone className="w-4 h-4 text-slate-400" />
          </div>
          <p className="text-2xl font-bold font-mono tabular-nums text-slate-900 mt-1.5">
            {boundDeviceCount}
            <span className="text-xs font-sans font-normal text-slate-500 ml-1.5">
              / {trackedStaff.length} staff
            </span>
          </p>
        </div>
      </div>

      {/* Alerts */}
      {error && (
        <div className="flex items-start gap-2.5 p-3.5 rounded-xl bg-red-50 border border-red-200 text-xs text-[#A31C1B]">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}

      {feedback && (
        <div className="flex items-start gap-2.5 p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-[#15803D]">
          <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-[#15803D]" />
          <span>{feedback}</span>
        </div>
      )}

      {/* View Switcher & Search */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-4 shadow-xs">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="inline-flex p-1 bg-slate-100 border border-slate-200 rounded-lg self-start">
            <button
              type="button"
              onClick={() => setView('requests')}
              className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap ${
                view === 'requests'
                  ? 'bg-[#A31C1B] text-white shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Change Requests ({pendingCount} pending)
            </button>
            <button
              type="button"
              onClick={() => setView('devices')}
              className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap ${
                view === 'devices'
                  ? 'bg-[#A31C1B] text-white shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Registered Devices ({trackedStaff.length})
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {view === 'requests' && (
              <div className="inline-flex items-center gap-1 bg-slate-100 border border-slate-200 p-1 rounded-lg">
                {(['pending', 'approved', 'rejected', 'all'] as const).map((status) => (
                  <button
                    key={status}
                    type="button"
                    onClick={() => setStatusFilter(status)}
                    className={`px-2.5 py-1 rounded-md text-xs font-medium capitalize transition-colors ${
                      statusFilter === status
                        ? 'bg-[#A31C1B] text-white font-semibold shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {status}
                  </button>
                ))}
              </div>
            )}

            <div className="relative min-w-[220px] flex-1 sm:flex-initial">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search employee or device..."
                className="w-full pl-8 pr-3 py-1.5 text-xs bg-white border border-slate-300 text-slate-900 placeholder:text-slate-400 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0E68B3]/20 focus:border-[#0E68B3]"
              />
            </div>
          </div>
        </div>

        {/* Content */}
        {loading ? (
          <div className="py-12 flex items-center justify-center gap-2 text-xs text-slate-500">
            <Loader2 className="w-4 h-4 animate-spin text-[#15803D]" />
            <span>Loading device records...</span>
          </div>
        ) : view === 'requests' ? (
          filteredRequests.length === 0 ? (
            <div className="py-12 text-center border border-dashed border-slate-200 rounded-xl space-y-1.5 bg-slate-50">
              <Smartphone className="w-8 h-8 text-slate-400 mx-auto" />
              <p className="text-sm font-semibold text-slate-900">
                No {statusFilter === 'all' ? '' : statusFilter} device change requests
              </p>
              <p className="text-xs text-slate-600">
                When an employee attempts to sign in on a new phone or browser, their request will
                appear here for approval.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden">
              {filteredRequests.map((req) => {
                const emp = userMap.get(req.user_id);
                const reviewer = req.reviewed_by ? userMap.get(req.reviewed_by) : null;
                const isBusy = processingId === req.id;

                return (
                  <div
                    key={req.id}
                    className="p-4 bg-white hover:bg-slate-50 transition-colors flex flex-col lg:flex-row lg:items-center justify-between gap-4"
                  >
                    <div className="space-y-1.5 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="text-sm font-bold text-slate-900">
                          {emp?.full_name || 'Unknown Employee'}
                        </p>
                        {emp?.role && (
                          <span className="text-[11px] font-semibold uppercase tracking-wide px-2 py-0.5 rounded bg-slate-100 text-slate-700 border border-slate-200">
                            {emp.role}
                          </span>
                        )}
                        <span
                          className={`text-[11px] font-semibold capitalize px-2 py-0.5 rounded border ${
                            req.status === 'pending'
                              ? 'bg-amber-50 text-amber-800 border-amber-200'
                              : req.status === 'approved'
                                ? 'bg-emerald-50 text-[#15803D] border-emerald-200'
                                : 'bg-red-50 text-[#A31C1B] border-red-200'
                          }`}
                        >
                          {req.status}
                        </span>
                      </div>

                      <p className="text-xs text-slate-600">
                        {emp?.email || '—'}
                        {emp?.phone ? ` · ${emp.phone}` : ''}
                        {emp?.branches?.name ? ` · ${emp.branches.name}` : ''}
                      </p>

                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs pt-0.5">
                        <span className="text-slate-700">
                          <strong className="text-slate-900">Requested Device:</strong>{' '}
                          {req.requested_device_label || 'New Device'}{' '}
                          <span className="font-mono text-[11px] text-slate-500">
                            ({shortenDeviceId(req.requested_device_id)})
                          </span>
                        </span>
                        <span className="text-slate-500">
                          Submitted {formatDateTime(req.created_at)}
                        </span>
                      </div>

                      {req.status !== 'pending' && (
                        <p className="text-[11px] text-slate-500">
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
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#15803D] hover:bg-[#166534] disabled:opacity-50 text-white text-xs font-semibold transition-colors whitespace-nowrap"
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
                          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-red-200 bg-red-50 hover:bg-red-100 disabled:opacity-50 text-[#A31C1B] text-xs font-semibold transition-colors whitespace-nowrap"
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
          <div className="py-12 text-center border border-dashed border-slate-200 rounded-xl text-xs text-slate-500 bg-slate-50">
            No matching employees found.
          </div>
        ) : (
          <div className="overflow-x-auto border border-slate-200 rounded-xl">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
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
              <tbody className="divide-y divide-slate-100 bg-white">
                {filteredDevices.map((emp) => {
                  const isBound = Boolean(normalizeStoredDeviceId(emp.registered_device_id));
                  const isResetting = resettingUserId === emp.id;
                  return (
                    <tr key={emp.id} className="hover:bg-slate-50 transition-colors">
                      <td className="px-4 py-3">
                        <p className="font-semibold text-slate-900">{emp.full_name}</p>
                        <p className="text-[11px] text-slate-500">
                          {emp.email}
                          {emp.phone ? ` · ${emp.phone}` : ''}
                        </p>
                      </td>
                      <td className="px-4 py-3 text-slate-700">
                        {emp.branches?.name || 'Unassigned'}
                      </td>
                      <td className="px-4 py-3">
                        {isBound ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-50 text-[#15803D] border border-emerald-200 font-semibold">
                            <Lock className="w-3 h-3" />
                            <span>Locked</span>
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-slate-100 text-slate-600 border border-slate-200 font-medium">
                            <Unlock className="w-3 h-3" />
                            <span>Unbound</span>
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        {isBound ? (
                          <div>
                            <p className="font-medium text-slate-900">
                              {emp.registered_device_label?.trim() || 'Registered Device'}
                            </p>
                            <p className="text-[11px] font-mono text-slate-500">
                              {shortenDeviceId(emp.registered_device_id)}
                            </p>
                          </div>
                        ) : (
                          <span className="text-slate-400">Binds automatically on first login</span>
                        )}
                      </td>
                      {canResetDevices && (
                        <td className="px-4 py-3 text-right">
                          {isBound ? (
                            <button
                              type="button"
                              disabled={isResetting}
                              onClick={() => void handleResetDevice(emp)}
                              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 disabled:opacity-50 text-slate-700 font-semibold transition-colors whitespace-nowrap"
                            >
                              {isResetting ? (
                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              ) : (
                                <RotateCcw className="w-3.5 h-3.5" />
                              )}
                              <span>Reset Device</span>
                            </button>
                          ) : (
                            <span className="text-slate-400">—</span>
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
