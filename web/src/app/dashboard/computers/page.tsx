'use client';

import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { AppWindow, Ban, Camera, Clock, Eye, Globe, Lock, Monitor, PlayCircle, Power, X } from 'lucide-react';
import { AdminShell } from '@/components/AdminShell';
import { SuspendStudentModal } from '@/components/SuspendStudentModal';
import type { ComputerLiveView } from '@/lib/monitoringTypes';
import { buildWatchedContentFeed, cleanContentTitle } from '@/lib/titleHistory';

const STATUS_BADGE: Record<string, { bg: string; label: string }> = {
  online: { bg: '#2DD4BF', label: 'ONLINE' },
  locked: { bg: '#FDE047', label: 'LOCKED' },
  offline: { bg: '#FB7185', label: 'OFFLINE' },
};

function formatDurationSec(totalSec: number): string {
  const s = Math.max(0, Math.floor(totalSec));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const rem = s % 60;
  if (h > 0) {
    return `${h}h ${String(m).padStart(2, '0')}m ${String(rem).padStart(2, '0')}s`;
  }
  return `${m}m ${String(rem).padStart(2, '0')}s`;
}

export default function ComputersMonitoringPage() {
  const router = useRouter();
  const [computers, setComputers] = useState<ComputerLiveView[]>([]);
  const [pendingPermissions, setPendingPermissions] = useState(0);
  const [filter, setFilter] = useState<'all' | 'online' | 'locked' | 'offline'>('all');
  const [search, setSearch] = useState('');
  const [selectedPcId, setSelectedPcId] = useState<string | null>(null);
  const [suspendTarget, setSuspendTarget] = useState<{
    studentId: string;
    studentName: string;
    rollNo: string;
    pcName: string;
  } | null>(null);
  const [busyPcId, setBusyPcId] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());

  const loadComputers = useCallback(async () => {
    const [compRes, ovRes] = await Promise.all([
      fetch('/api/admin/computers'),
      fetch('/api/admin/overview'),
    ]);

    if (compRes.status === 401 || ovRes.status === 401) {
      router.push('/login');
      return;
    }

    if (compRes.ok) {
      const data = await compRes.json();
      setComputers(data.computers ?? []);
    }
    if (ovRes.ok) {
      const ov = await ovRes.json();
      setPendingPermissions(ov.pending_permissions ?? 0);
    }
  }, [router]);

  useEffect(() => {
    loadComputers();
    const poll = setInterval(() => {
      if (document.visibilityState === 'visible') {
        loadComputers();
      }
    }, 15000);
    const tick = setInterval(() => setNowMs(Date.now()), 1000);
    const onVisible = () => {
      if (document.visibilityState === 'visible') {
        loadComputers();
      }
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      clearInterval(poll);
      clearInterval(tick);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [loadComputers]);

  const handleForceLogout = async (pcId: string) => {
    setBusyPcId(pcId);
    try {
      await fetch(`/api/admin/computers/${pcId}/force-logout`, { method: 'POST' });
      await loadComputers();
    } finally {
      setBusyPcId(null);
    }
  };

  const handleForceShutdown = async (pc: ComputerLiveView) => {
    if (
      !window.confirm(
        `Force shut down ${pc.pc_name} immediately? There will be no cancel option on the PC.`
      )
    ) {
      return;
    }
    setBusyPcId(pc.id);
    try {
      const res = await fetch(`/api/admin/computers/${pc.id}/force-shutdown`, { method: 'POST' });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        window.alert(err.error || 'Could not queue force shutdown.');
      }
      await loadComputers();
    } finally {
      setBusyPcId(null);
    }
  };

  const counts = {
    all: computers.length,
    online: computers.filter((c) => c.effective_status === 'online').length,
    locked: computers.filter((c) => c.effective_status === 'locked').length,
    offline: computers.filter((c) => c.effective_status === 'offline').length,
  };

  const filtered = computers.filter((pc) => {
    if (filter !== 'all' && pc.effective_status !== filter) return false;
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (
      pc.pc_name.toLowerCase().includes(q) ||
      pc.id.toLowerCase().includes(q) ||
      (pc.active_session?.student_name.toLowerCase().includes(q) ?? false) ||
      (pc.active_session?.batch_name.toLowerCase().includes(q) ?? false) ||
      (pc.active_app?.toLowerCase().includes(q) ?? false) ||
      (pc.active_domain?.toLowerCase().includes(q) ?? false)
    );
  });

  const inspectedPc = computers.find((c) => c.id === selectedPcId) ?? null;

  return (
    <AdminShell
      title="COMPUTERS"
      subtitleTag="LIVE TELEMETRY & SESSION MONITOR • AUTO-SYNC 3S"
      pendingPermissionsCount={pendingPermissions}
      searchQuery={search}
      onSearchChange={setSearch}
    >
      {/* Status Filter Strip */}
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: 12,
          flexWrap: 'wrap',
          marginBottom: 18,
        }}
      >
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
          {(
            [
              ['all', `ALL (${counts.all})`],
              ['online', `ONLINE (${counts.online})`],
              ['locked', `LOCKED (${counts.locked})`],
              ['offline', `OFFLINE (${counts.offline})`],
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

        <span
          className="font-mono-label"
          style={{
            border: '2px solid #111827',
            background: '#2DD4BF',
            padding: '5px 10px',
            fontSize: 11,
            fontWeight: 900,
          }}
        >
          ● LIVE AUTO-REFRESH ACTIVE
        </span>
      </div>

      {/* Computers Grid */}
      {filtered.length === 0 ? (
        <div
          data-doll-anchor="main-panel"
          className="neo-box font-mono-label"
          style={{ padding: 28, textAlign: 'center', color: '#64748B', fontSize: 13 }}
        >
          NO COMPUTERS MATCH THIS FILTER.
        </div>
      ) : (
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 300px), 1fr))',
            gap: 16,
          }}
        >
          {filtered.map((pc, idx) => {
            const badge = STATUS_BADGE[pc.effective_status] ?? STATUS_BADGE.offline;
            const sess = pc.active_session;
            const sessionElapsedSec = sess
              ? (nowMs - Date.parse(sess.login_time)) / 1000
              : 0;
            const lastBeatSec = pc.last_heartbeat_at
              ? Math.max(0, Math.floor((nowMs - Date.parse(pc.last_heartbeat_at)) / 1000))
              : null;

            return (
              <div
                key={pc.id}
                data-doll-anchor={idx < 3 ? `pc-${idx}` : undefined}
                className="neo-box"
                style={{ padding: 18, display: 'flex', flexDirection: 'column', gap: 12 }}
              >
                {/* Header Row */}
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 10 }}>
                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <Monitor size={17} />
                      <strong style={{ fontSize: 17 }}>{pc.pc_name}</strong>
                    </div>
                    <div className="font-mono-label" style={{ fontSize: 10, color: '#64748B', marginTop: 2 }}>
                      ID: {pc.id.slice(0, 8)}...
                    </div>
                  </div>
                  <span
                    className="font-mono-label"
                    style={{
                      background: badge.bg,
                      border: '2px solid #111827',
                      padding: '2px 8px',
                      fontSize: 11,
                      fontWeight: 900,
                    }}
                  >
                    {badge.label}
                  </span>
                </div>

                {/* Active Student / Status Box */}
                {sess ? (
                  <div
                    style={{
                      background: '#F8FAFC',
                      border: '2px solid #111827',
                      padding: 12,
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 6,
                    }}
                  >
                    <div style={{ fontWeight: 900, fontSize: 14 }}>
                      {sess.student_name} ({sess.roll_no})
                    </div>
                    <div className="font-mono-label" style={{ fontSize: 11, color: '#475569' }}>
                      Batch: <strong>{sess.batch_name}</strong>
                    </div>
                    <div
                      className="font-mono-label"
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        fontSize: 11,
                        marginTop: 2,
                      }}
                    >
                      <span>Login: {new Date(sess.login_time).toLocaleTimeString()}</span>
                      <span style={{ fontWeight: 900, color: '#0F766E' }}>
                        <Clock size={11} style={{ verticalAlign: 'middle', marginRight: 3 }} />
                        {formatDurationSec(sessionElapsedSec)}
                      </span>
                    </div>
                  </div>
                ) : (
                  <div
                    className="font-mono-label"
                    style={{
                      background: '#F8FAFC',
                      border: '2px dashed #CBD5E1',
                      padding: 12,
                      fontSize: 12,
                      color: '#64748B',
                    }}
                  >
                    {pc.effective_status === 'locked'
                      ? 'AT KIOSK LOGIN SCREEN (NO ACTIVE STUDENT)'
                      : 'COMPUTER OFFLINE / UNREACHABLE'}
                  </div>
                )}

                {/* Current App & Website */}
                {sess && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: 12 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                      <AppWindow size={14} />
                      <span>
                        App: <strong>{pc.active_app || 'Desktop / Idle'}</strong>
                      </span>
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                      <Globe size={14} />
                      <span>
                        Site: <strong>{pc.active_domain || 'None active'}</strong>
                      </span>
                    </div>
                    {pc.active_window_title && (
                      <div
                        style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0 }}
                        title={pc.active_window_title}
                      >
                        <PlayCircle size={14} style={{ flexShrink: 0 }} />
                        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          Content:{' '}
                          <strong>{cleanContentTitle(pc.active_window_title) ?? pc.active_window_title}</strong>
                        </span>
                      </div>
                    )}
                    <div className="font-mono-label" style={{ fontSize: 11, color: '#475569' }}>
                      Running ({pc.running_apps.length}):{' '}
                      {pc.running_apps.slice(0, 4).join(', ') || 'None'}
                      {pc.running_apps.length > 4 ? ` +${pc.running_apps.length - 4}` : ''}
                    </div>
                  </div>
                )}

                {/* Footer Activity & Actions */}
                <div
                  style={{
                    marginTop: 'auto',
                    paddingTop: 10,
                    borderTop: '2px dashed #E2E8F0',
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    gap: 8,
                    flexWrap: 'wrap',
                  }}
                >
                  <span className="font-mono-label" style={{ fontSize: 10, color: '#64748B' }}>
                    {lastBeatSec !== null ? `Ping ${lastBeatSec}s ago` : 'Never connected'}
                  </span>

                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                    {pc.effective_status !== 'offline' && (
                      <>
                        <button
                          type="button"
                          onClick={() => router.push(`/dashboard/screens?pc=${pc.id}`)}
                          className="neo-btn"
                          style={{ background: '#BFDBFE', padding: '6px 10px', fontSize: 10 }}
                        >
                          <Camera size={13} />
                          WATCH SCREEN
                        </button>
                        <button
                          type="button"
                          disabled={busyPcId === pc.id}
                          onClick={() => handleForceShutdown(pc)}
                          className="neo-btn"
                          style={{ background: '#DC2626', color: '#FFFFFF', padding: '6px 10px', fontSize: 10 }}
                        >
                          <Power size={13} />
                          SHUTDOWN
                        </button>
                      </>
                    )}
                    {sess && (
                      <>
                        <button
                          type="button"
                          onClick={() => setSelectedPcId(pc.id)}
                          className="neo-btn"
                          style={{ background: '#FDE047', padding: '6px 10px', fontSize: 10 }}
                        >
                          <Eye size={13} />
                          INSPECT
                        </button>
                        <button
                          type="button"
                          disabled={busyPcId === pc.id}
                          onClick={() => handleForceLogout(pc.id)}
                          className="neo-btn"
                          style={{ background: '#FB7185', padding: '6px 10px', fontSize: 10 }}
                        >
                          <Lock size={13} />
                          FORCE LOCK
                        </button>
                        <button
                          type="button"
                          disabled={busyPcId === pc.id}
                          onClick={() =>
                            setSuspendTarget({
                              studentId: sess.student_id,
                              studentName: sess.student_name,
                              rollNo: sess.roll_no,
                              pcName: pc.pc_name,
                            })
                          }
                          className="neo-btn"
                          style={{ background: '#EA580C', color: '#FFFFFF', padding: '6px 10px', fontSize: 10 }}
                        >
                          <Ban size={13} />
                          SUSPEND
                        </button>
                      </>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {suspendTarget && (
        <SuspendStudentModal
          studentId={suspendTarget.studentId}
          studentName={suspendTarget.studentName}
          rollNo={suspendTarget.rollNo}
          pcName={suspendTarget.pcName}
          onClose={() => setSuspendTarget(null)}
          onSuspended={loadComputers}
        />
      )}

      {/* Live App & Website Inspector Modal */}
      {inspectedPc && inspectedPc.active_session && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(17, 24, 39, 0.55)',
            zIndex: 70,
            display: 'grid',
            placeItems: 'center',
            padding: 20,
          }}
        >
          <div
            className="neo-box"
            style={{
              width: '100%',
              maxWidth: 680,
              maxHeight: '85vh',
              overflowY: 'auto',
              padding: 24,
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
              <div>
                <h2 style={{ margin: 0, fontSize: 20, fontWeight: 900 }}>
                  {inspectedPc.pc_name} &mdash; LIVE SESSION BREAKDOWN
                </h2>
                <div className="font-mono-label" style={{ fontSize: 12, color: '#475569', marginTop: 4 }}>
                  {inspectedPc.active_session.student_name} ({inspectedPc.active_session.roll_no}) &bull;{' '}
                  {inspectedPc.active_session.batch_name}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSelectedPcId(null)}
                className="neo-btn"
                style={{ background: '#FFFFFF', padding: '6px 8px' }}
                aria-label="Close inspector"
              >
                <X size={16} />
              </button>
            </div>

            <div
              style={{
                marginBottom: 16,
                border: '2px solid #111827',
                padding: 12,
                background: inspectedPc.active_window_title ? '#FEF9C3' : '#F8FAFC',
              }}
            >
              <div
                className="font-mono-label"
                style={{ fontSize: 11, fontWeight: 900, marginBottom: 6, display: 'flex', alignItems: 'center', gap: 6 }}
              >
                <PlayCircle size={14} />
                CURRENTLY WATCHING / ACTIVE CONTENT
              </div>
              <div style={{ fontSize: 14, fontWeight: 900, wordBreak: 'break-word' }}>
                {cleanContentTitle(inspectedPc.active_window_title) ||
                  inspectedPc.active_app ||
                  'Desktop / Idle'}
              </div>
              {(inspectedPc.active_app || inspectedPc.active_domain) && (
                <div className="font-mono-label" style={{ fontSize: 11, color: '#475569', marginTop: 4 }}>
                  App: {inspectedPc.active_app || 'None'} &bull; Site: {inspectedPc.active_domain || 'None'}
                </div>
              )}
            </div>

            <div style={{ marginBottom: 18 }}>
              <div className="font-mono-label" style={{ fontSize: 11, fontWeight: 900, marginBottom: 8 }}>
                CURRENTLY RUNNING APPLICATIONS ({inspectedPc.running_apps.length})
              </div>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                {inspectedPc.running_apps.length === 0 ? (
                  <span className="font-mono-label" style={{ fontSize: 12, color: '#64748B' }}>
                    None detected
                  </span>
                ) : (
                  inspectedPc.running_apps.map((app) => (
                    <span
                      key={app}
                      className="font-mono-label"
                      style={{
                        border: '2px solid #111827',
                        background: app === inspectedPc.active_app ? '#FDE047' : '#F8FAFC',
                        padding: '4px 9px',
                        fontSize: 11,
                        fontWeight: 800,
                      }}
                    >
                      {app}
                    </span>
                  ))
                )}
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: 16 }}>
              {/* App Usage List */}
              <div style={{ border: '2px solid #111827', padding: 14, background: '#F8FAFC' }}>
                <div className="font-mono-label" style={{ fontSize: 11, fontWeight: 900, marginBottom: 10 }}>
                  TIME PER APPLICATION
                </div>
                {inspectedPc.active_session.app_usage.length === 0 ? (
                  <div className="font-mono-label" style={{ fontSize: 12, color: '#64748B' }}>
                    Collecting telemetry...
                  </div>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                    {inspectedPc.active_session.app_usage.map((item) => (
                      <div key={item.app_name} style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13 }}>
                        <span style={{ fontWeight: 700 }}>{item.app_name}</span>
                        <span className="font-mono-label" style={{ fontWeight: 900 }}>
                          {formatDurationSec(item.total_seconds)}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Website Usage List */}
              <div style={{ border: '2px solid #111827', padding: 14, background: '#F8FAFC' }}>
                <div className="font-mono-label" style={{ fontSize: 11, fontWeight: 900, marginBottom: 10 }}>
                  WEBSITES ACCESSED
                </div>
                {inspectedPc.active_session.website_usage.length === 0 ? (
                  <div className="font-mono-label" style={{ fontSize: 12, color: '#64748B' }}>
                    No browser websites recorded yet
                  </div>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                    {inspectedPc.active_session.website_usage.map((site) => (
                      <div key={site.domain} style={{ display: 'flex', justifyContent: 'space-between', gap: 8, fontSize: 13 }}>
                        <div style={{ minWidth: 0 }}>
                          <div style={{ fontWeight: 700 }}>{site.domain}</div>
                          {site.last_title && (
                            <div
                              style={{
                                fontSize: 11,
                                color: '#475569',
                                overflow: 'hidden',
                                textOverflow: 'ellipsis',
                                whiteSpace: 'nowrap',
                              }}
                              title={site.last_title}
                            >
                              {site.last_title}
                            </div>
                          )}
                        </div>
                        <span className="font-mono-label" style={{ fontWeight: 900, flexShrink: 0 }}>
                          {formatDurationSec(site.total_seconds)}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {/* Watched Video & Content History */}
            {(() => {
              const liveCleanTitle = cleanContentTitle(inspectedPc.active_window_title)?.toLowerCase() ?? null;
              const watchedFeed = buildWatchedContentFeed(inspectedPc.active_session.website_usage);

              return (
                <div style={{ marginTop: 16, border: '2px solid #111827', padding: 14, background: '#F8FAFC' }}>
                  <div className="font-mono-label" style={{ fontSize: 11, fontWeight: 900, marginBottom: 10 }}>
                    CONTENT &amp; VIDEOS WATCHED ({watchedFeed.length})
                  </div>
                  {watchedFeed.length === 0 ? (
                    <div className="font-mono-label" style={{ fontSize: 12, color: '#64748B' }}>
                      No watched video or page titles recorded yet
                    </div>
                  ) : (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                      {watchedFeed.map((entry, idx) => {
                        const isLiveNow =
                          Boolean(liveCleanTitle) && entry.title.toLowerCase() === liveCleanTitle;
                        return (
                          <div
                            key={`${entry.domain}-${entry.title}-${idx}`}
                            style={{
                              display: 'flex',
                              justifyContent: 'space-between',
                              alignItems: 'center',
                              gap: 10,
                              padding: '8px 10px',
                              border: '2px solid #111827',
                              background: isLiveNow ? '#FEF9C3' : '#FFFFFF',
                            }}
                          >
                            <div style={{ minWidth: 0, flex: 1 }}>
                              <div style={{ fontSize: 13, fontWeight: 800, wordBreak: 'break-word' }}>
                                {entry.title}
                              </div>
                              <div className="font-mono-label" style={{ fontSize: 10, color: '#475569', marginTop: 2 }}>
                                {entry.domain}
                                {entry.last_seen_at
                                  ? ` • ${new Date(entry.last_seen_at).toLocaleTimeString()}`
                                  : ''}
                              </div>
                            </div>
                            <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
                              {isLiveNow && (
                                <span
                                  className="font-mono-label"
                                  style={{
                                    background: '#2DD4BF',
                                    border: '1.5px solid #111827',
                                    padding: '2px 6px',
                                    fontSize: 10,
                                    fontWeight: 900,
                                  }}
                                >
                                  WATCHING
                                </span>
                              )}
                              <span className="font-mono-label" style={{ fontSize: 12, fontWeight: 900 }}>
                                {formatDurationSec(entry.seconds)}
                              </span>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })()}
          </div>
        </div>
      )}
    </AdminShell>
  );
}
