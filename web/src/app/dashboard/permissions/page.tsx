'use client';

import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { Check, Clock, ShieldOff, X } from 'lucide-react';
import { AdminShell } from '@/components/AdminShell';
import type { PermissionRequestView } from '@/lib/permissionTypes';

const RESOURCE_LABELS: Record<string, string> = {
  task_manager: 'Task Manager',
  settings: 'Windows Settings',
  usb_storage: 'USB Storage',
  command_prompt: 'Command Prompt',
};

const STATUS_COLORS: Record<string, string> = {
  pending: '#FDE047',
  approved: '#2DD4BF',
  rejected: '#FB7185',
  expired: '#E2E8F0',
  revoked: '#FCA5A5',
};

export default function PermissionsPage() {
  const router = useRouter();
  const [items, setItems] = useState<PermissionRequestView[]>([]);
  const [filter, setFilter] = useState<'all' | 'pending' | 'approved' | 'history'>('all');
  const [search, setSearch] = useState('');
  const [durations, setDurations] = useState<Record<string, number>>({});
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());

  const loadPermissions = useCallback(async () => {
    const res = await fetch('/api/admin/permissions');
    if (res.status === 401) {
      router.push('/login');
      return;
    }
    if (res.ok) {
      const data = await res.json();
      setItems(data.items ?? []);
    }
  }, [router]);

  useEffect(() => {
    loadPermissions();
    const poll = setInterval(() => {
      if (document.visibilityState === 'visible') {
        loadPermissions();
      }
    }, 15000);
    const tick = setInterval(() => setNowMs(Date.now()), 1000);
    const onVisible = () => {
      if (document.visibilityState === 'visible') {
        loadPermissions();
      }
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      clearInterval(poll);
      clearInterval(tick);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [loadPermissions]);

  const handleDecide = async (id: string, decision: 'approved' | 'rejected') => {
    setBusyId(id);
    try {
      const duration_minutes = durations[id] ?? 10;
      const admin_note = notes[id] ?? '';
      await fetch(`/api/admin/permissions/${id}/decide`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ decision, duration_minutes, admin_note }),
      });
      await loadPermissions();
    } finally {
      setBusyId(null);
    }
  };

  const handleRevoke = async (id: string) => {
    setBusyId(id);
    try {
      await fetch(`/api/admin/permissions/${id}/revoke`, { method: 'POST' });
      await loadPermissions();
    } finally {
      setBusyId(null);
    }
  };

  const pendingCount = items.filter((i) => i.status === 'pending').length;

  const filtered = items.filter((item) => {
    if (filter === 'pending' && item.status !== 'pending') return false;
    if (filter === 'approved' && item.status !== 'approved') return false;
    if (filter === 'history' && !['rejected', 'expired', 'revoked'].includes(item.status)) {
      return false;
    }
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (
      item.student_name.toLowerCase().includes(q) ||
      item.pc_name.toLowerCase().includes(q) ||
      item.batch_name.toLowerCase().includes(q) ||
      item.resource_type.toLowerCase().includes(q)
    );
  });

  const formatRemaining = (expiresAt: string | null) => {
    if (!expiresAt) return '-';
    const diffSec = Math.max(0, Math.floor((Date.parse(expiresAt) - nowMs) / 1000));
    const m = Math.floor(diffSec / 60);
    const s = diffSec % 60;
    return `${m}m ${String(s).padStart(2, '0')}s`;
  };

  return (
    <AdminShell
      title="PERMISSIONS"
      subtitleTag="TEMPORARY ELEVATION & APPROVAL LOGS"
      pendingPermissionsCount={pendingCount}
      searchQuery={search}
      onSearchChange={setSearch}
    >
      {/* Filter Tabs */}
      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginBottom: 18 }}>
        {(
          [
            ['all', 'ALL REQUESTS'],
            ['pending', `PENDING (${pendingCount})`],
            ['approved', 'ACTIVE GRANTS'],
            ['history', 'HISTORY'],
          ] as const
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => setFilter(key)}
            className="neo-btn"
            style={{
              padding: '8px 14px',
              fontSize: 11,
              background: filter === key ? '#111827' : '#FFFFFF',
              color: filter === key ? '#FFFFFF' : '#111827',
            }}
          >
            {label}
          </button>
        ))}
      </div>

      {/* Request Cards */}
      <div data-doll-anchor="main-panel" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        {filtered.length === 0 ? (
          <div
            className="neo-box font-mono-label"
            style={{ padding: 28, textAlign: 'center', color: '#64748B', fontSize: 13 }}
          >
            NO PERMISSION REQUESTS MATCH THIS VIEW.
          </div>
        ) : (
          filtered.map((item) => {
            const isPending = item.status === 'pending';
            const isApproved = item.status === 'approved';
            const dur = durations[item.id] ?? 10;

            return (
              <div key={item.id} className="neo-box" style={{ padding: 18 }}>
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'flex-start',
                    gap: 16,
                    flexWrap: 'wrap',
                  }}
                >
                  <div style={{ flex: '1 1 240px', minWidth: 0 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                      <span
                        className="font-mono-label"
                        style={{
                          background: STATUS_COLORS[item.status] ?? '#E2E8F0',
                          border: '2px solid #111827',
                          padding: '2px 8px',
                          fontSize: 11,
                          fontWeight: 900,
                          textTransform: 'uppercase',
                        }}
                      >
                        {item.status}
                      </span>
                      <strong style={{ fontSize: 16 }}>
                        {RESOURCE_LABELS[item.resource_type] ?? item.resource_type}
                      </strong>
                      <span className="font-mono-label" style={{ fontSize: 12, color: '#475569' }}>
                        on {item.pc_name}
                      </span>
                    </div>

                    <div style={{ marginTop: 8, fontSize: 14, fontWeight: 700 }}>
                      {item.student_name} ({item.student_roll_no}) &mdash; {item.batch_name}
                    </div>
                    <div
                      className="font-mono-label"
                      style={{
                        marginTop: 6,
                        padding: '8px 10px',
                        background: '#F8FAFC',
                        border: '1.5px solid #CBD5E1',
                        fontSize: 12,
                      }}
                    >
                      Reason: &ldquo;{item.reason}&rdquo;
                    </div>

                    <div className="font-mono-label" style={{ marginTop: 8, fontSize: 11, color: '#64748B' }}>
                      Requested: {new Date(item.requested_at).toLocaleString()}
                      {isApproved && (
                        <span style={{ marginLeft: 12, color: '#0F766E', fontWeight: 800 }}>
                          <Clock size={12} style={{ verticalAlign: 'middle', marginRight: 4 }} />
                          Time Left: {formatRemaining(item.expires_at)}
                        </span>
                      )}
                      {item.admin_note && (
                        <span style={{ marginLeft: 12 }}>Note: {item.admin_note}</span>
                      )}
                    </div>
                  </div>

                  {/* Action Controls */}
                  {isPending && (
                    <div
                      style={{
                        display: 'flex',
                        flexDirection: 'column',
                        gap: 8,
                        flex: '1 1 240px',
                        minWidth: 0,
                      }}
                    >
                      <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                        <label className="font-mono-label" style={{ fontSize: 11, fontWeight: 800 }}>
                          DURATION (MIN):
                        </label>
                        {[5, 10, 15, 30].map((m) => (
                          <button
                            key={m}
                            type="button"
                            onClick={() => setDurations((d) => ({ ...d, [item.id]: m }))}
                            style={{
                              border: '2px solid #111827',
                              background: dur === m ? '#FDE047' : '#FFFFFF',
                              fontWeight: 800,
                              fontSize: 11,
                              padding: '3px 7px',
                              cursor: 'pointer',
                            }}
                          >
                            {m}m
                          </button>
                        ))}
                        <input
                          type="number"
                          min={1}
                          max={120}
                          value={dur}
                          onChange={(e) =>
                            setDurations((d) => ({
                              ...d,
                              [item.id]: Math.max(1, Math.min(120, Number(e.target.value) || 1)),
                            }))
                          }
                          style={{
                            width: 52,
                            border: '2px solid #111827',
                            padding: '3px 5px',
                            fontWeight: 800,
                            fontSize: 12,
                          }}
                        />
                      </div>

                      <input
                        type="text"
                        placeholder="Optional note..."
                        value={notes[item.id] ?? ''}
                        onChange={(e) => setNotes((n) => ({ ...n, [item.id]: e.target.value }))}
                        className="neo-input"
                        style={{ padding: '6px 10px', fontSize: 12 }}
                      />

                      <div style={{ display: 'flex', gap: 8 }}>
                        <button
                          type="button"
                          disabled={busyId === item.id}
                          onClick={() => handleDecide(item.id, 'approved')}
                          className="neo-btn"
                          style={{ flex: 1, background: '#2DD4BF', padding: '8px 10px', fontSize: 11 }}
                        >
                          <Check size={14} />
                          APPROVE
                        </button>
                        <button
                          type="button"
                          disabled={busyId === item.id}
                          onClick={() => handleDecide(item.id, 'rejected')}
                          className="neo-btn"
                          style={{ flex: 1, background: '#FB7185', padding: '8px 10px', fontSize: 11 }}
                        >
                          <X size={14} />
                          REJECT
                        </button>
                      </div>
                    </div>
                  )}

                  {isApproved && (
                    <button
                      type="button"
                      disabled={busyId === item.id}
                      onClick={() => handleRevoke(item.id)}
                      className="neo-btn"
                      style={{ background: '#FB7185', padding: '9px 14px', fontSize: 11 }}
                    >
                      <ShieldOff size={14} />
                      REVOKE NOW
                    </button>
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>
    </AdminShell>
  );
}
