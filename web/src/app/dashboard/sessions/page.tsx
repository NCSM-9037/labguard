'use client';

import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight, Eye, X } from 'lucide-react';
import { AdminShell } from '@/components/AdminShell';
import type { SessionHistoryDetail, SessionHistoryItem } from '@/lib/sessionHistoryTypes';
import { buildWatchedContentFeed } from '@/lib/titleHistory';

const REASON_BADGES: Record<string, { bg: string; label: string }> = {
  normal: { bg: '#2DD4BF', label: 'NORMAL LOGOUT' },
  forced: { bg: '#FB7185', label: 'FORCED LOGOUT' },
  shutdown: { bg: '#E2E8F0', label: 'CLEAN SHUTDOWN' },
  unexpected_shutdown: { bg: '#FDBA74', label: 'UNEXPECTED SHUTDOWN' },
  disconnect: { bg: '#FCA5A5', label: 'NETWORK DISCONNECT' },
  idle: { bg: '#FDE047', label: 'IDLE TIMEOUT' },
  schedule: { bg: '#C4B5FD', label: 'SCHEDULE LOCK' },
};

function formatDuration(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const rem = s % 60;
  if (h > 0) return `${h}h ${String(m).padStart(2, '0')}m ${String(rem).padStart(2, '0')}s`;
  return `${m}m ${String(rem).padStart(2, '0')}s`;
}

export default function SessionHistoryPage() {
  const router = useRouter();
  const [items, setItems] = useState<SessionHistoryItem[]>([]);
  const [total, setTotal] = useState(0);
  const [batches, setBatches] = useState<Array<{ id: string; name: string }>>([]);
  const [computers, setComputers] = useState<Array<{ id: string; pc_name: string }>>([]);
  const [pendingCount, setPendingCount] = useState(0);

  const [q, setQ] = useState('');
  const [batchId, setBatchId] = useState('');
  const [computerId, setComputerId] = useState('');
  const [reason, setReason] = useState('');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [page, setPage] = useState(1);
  const pageSize = 25;

  const [detail, setDetail] = useState<SessionHistoryDetail | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);

  const loadSessions = useCallback(async () => {
    const params = new URLSearchParams({
      page: String(page),
      page_size: String(pageSize),
    });
    if (q.trim()) params.set('q', q.trim());
    if (batchId) params.set('batch_id', batchId);
    if (computerId) params.set('computer_id', computerId);
    if (reason) params.set('reason', reason);
    if (fromDate) params.set('from', fromDate);
    if (toDate) params.set('to', toDate);

    const [sessRes, ovRes] = await Promise.all([
      fetch(`/api/admin/sessions?${params.toString()}`),
      fetch('/api/admin/overview'),
    ]);

    if (sessRes.status === 401 || ovRes.status === 401) {
      router.push('/login');
      return;
    }

    if (sessRes.ok) {
      const data = await sessRes.json();
      setItems(data.items ?? []);
      setTotal(data.total ?? 0);
      setBatches(data.batches ?? []);
      setComputers(data.computers ?? []);
    }
    if (ovRes.ok) {
      const ov = await ovRes.json();
      setPendingCount(ov.pending_permissions ?? 0);
    }
  }, [page, q, batchId, computerId, reason, fromDate, toDate, router]);

  useEffect(() => {
    loadSessions();
  }, [loadSessions]);

  const openSessionDetail = async (id: string) => {
    setLoadingDetail(true);
    try {
      const res = await fetch(`/api/admin/sessions/${id}`);
      if (res.ok) {
        setDetail(await res.json());
      }
    } finally {
      setLoadingDetail(false);
    }
  };

  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  return (
    <AdminShell
      title="SESSION HISTORY"
      subtitleTag="HISTORICAL STUDENT LOGINS, APPS & DISCONNECT AUDIT"
      pendingPermissionsCount={pendingCount}
      searchQuery={q}
      onSearchChange={(val) => {
        setQ(val);
        setPage(1);
      }}
    >
      {/* Filters Bar */}
      <div
        className="neo-box"
        style={{
          padding: 16,
          marginBottom: 18,
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))',
          gap: 12,
          alignItems: 'end',
        }}
      >
        <div>
          <label className="font-mono-label" style={{ display: 'block', fontSize: 10, fontWeight: 800, marginBottom: 4 }}>
            BATCH
          </label>
          <select
            value={batchId}
            onChange={(e) => {
              setBatchId(e.target.value);
              setPage(1);
            }}
            className="neo-input"
            style={{ width: '100%', padding: '7px 8px', fontSize: 12 }}
          >
            <option value="">All Batches</option>
            {batches.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="font-mono-label" style={{ display: 'block', fontSize: 10, fontWeight: 800, marginBottom: 4 }}>
            COMPUTER
          </label>
          <select
            value={computerId}
            onChange={(e) => {
              setComputerId(e.target.value);
              setPage(1);
            }}
            className="neo-input"
            style={{ width: '100%', padding: '7px 8px', fontSize: 12 }}
          >
            <option value="">All Computers</option>
            {computers.map((c) => (
              <option key={c.id} value={c.id}>
                {c.pc_name}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="font-mono-label" style={{ display: 'block', fontSize: 10, fontWeight: 800, marginBottom: 4 }}>
            LOGOUT REASON
          </label>
          <select
            value={reason}
            onChange={(e) => {
              setReason(e.target.value);
              setPage(1);
            }}
            className="neo-input"
            style={{ width: '100%', padding: '7px 8px', fontSize: 12 }}
          >
            <option value="">All Reasons</option>
            <option value="normal">Normal Logout</option>
            <option value="forced">Forced Logout</option>
            <option value="shutdown">Clean Shutdown</option>
            <option value="unexpected_shutdown">Unexpected Shutdown</option>
            <option value="disconnect">Network Disconnect</option>
            <option value="idle">Idle Timeout</option>
            <option value="schedule">Schedule Lock</option>
          </select>
        </div>

        <div>
          <label className="font-mono-label" style={{ display: 'block', fontSize: 10, fontWeight: 800, marginBottom: 4 }}>
            FROM DATE
          </label>
          <input
            type="date"
            value={fromDate}
            onChange={(e) => {
              setFromDate(e.target.value);
              setPage(1);
            }}
            className="neo-input"
            style={{ width: '100%', padding: '6px 8px', fontSize: 12 }}
          />
        </div>

        <div>
          <label className="font-mono-label" style={{ display: 'block', fontSize: 10, fontWeight: 800, marginBottom: 4 }}>
            TO DATE
          </label>
          <input
            type="date"
            value={toDate}
            onChange={(e) => {
              setToDate(e.target.value);
              setPage(1);
            }}
            className="neo-input"
            style={{ width: '100%', padding: '6px 8px', fontSize: 12 }}
          />
        </div>
      </div>

      {/* Sessions Table */}
      <div data-doll-anchor="main-panel" className="neo-box" style={{ overflowX: 'auto' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', fontSize: 13 }}>
          <thead>
            <tr style={{ background: '#FDE047', borderBottom: '2px solid #111827' }}>
              <th style={{ padding: '12px 14px' }}>STUDENT</th>
              <th style={{ padding: '12px 14px' }}>BATCH</th>
              <th style={{ padding: '12px 14px' }}>COMPUTER</th>
              <th style={{ padding: '12px 14px' }}>LOGIN</th>
              <th style={{ padding: '12px 14px' }}>LOGOUT</th>
              <th style={{ padding: '12px 14px' }}>DURATION</th>
              <th style={{ padding: '12px 14px' }}>REASON</th>
              <th style={{ padding: '12px 14px' }}>ACTIVITY</th>
            </tr>
          </thead>
          <tbody>
            {items.length === 0 ? (
              <tr>
                <td colSpan={8} className="font-mono-label" style={{ padding: 28, textAlign: 'center', color: '#64748B' }}>
                  NO SESSIONS MATCH YOUR FILTERS.
                </td>
              </tr>
            ) : (
              items.map((item) => {
                const badge =
                  item.status === 'active'
                    ? { bg: '#2DD4BF', label: 'ACTIVE NOW' }
                    : REASON_BADGES[item.logout_reason ?? ''] ?? { bg: '#E2E8F0', label: 'CLOSED' };

                return (
                  <tr key={item.id} style={{ borderBottom: '1.5px solid #E2E8F0' }}>
                    <td style={{ padding: '11px 14px' }}>
                      <div style={{ fontWeight: 800 }}>{item.student_name}</div>
                      <div className="font-mono-label" style={{ fontSize: 11, color: '#64748B' }}>
                        {item.student_roll_no}
                      </div>
                    </td>
                    <td style={{ padding: '11px 14px', fontWeight: 600 }}>{item.batch_name}</td>
                    <td className="font-mono-label" style={{ padding: '11px 14px', fontWeight: 700 }}>
                      {item.pc_name}
                    </td>
                    <td className="font-mono-label" style={{ padding: '11px 14px', fontSize: 12 }}>
                      {new Date(item.login_time).toLocaleString()}
                    </td>
                    <td className="font-mono-label" style={{ padding: '11px 14px', fontSize: 12 }}>
                      {item.logout_time ? new Date(item.logout_time).toLocaleString() : '-'}
                    </td>
                    <td className="font-mono-label" style={{ padding: '11px 14px', fontWeight: 800 }}>
                      {formatDuration(item.duration_seconds)}
                    </td>
                    <td style={{ padding: '11px 14px' }}>
                      <span
                        className="font-mono-label"
                        style={{
                          background: badge.bg,
                          border: '1.5px solid #111827',
                          padding: '2px 7px',
                          fontSize: 10,
                          fontWeight: 900,
                          whiteSpace: 'nowrap',
                        }}
                      >
                        {badge.label}
                      </span>
                    </td>
                    <td style={{ padding: '11px 14px' }}>
                      <button
                        type="button"
                        disabled={loadingDetail}
                        onClick={() => openSessionDetail(item.id)}
                        className="neo-btn"
                        style={{ background: '#FFFFFF', padding: '5px 9px', fontSize: 10 }}
                      >
                        <Eye size={12} />
                        DETAILS
                      </button>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {/* Pagination */}
      <div
        style={{
          marginTop: 16,
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: 12,
        }}
      >
        <span className="font-mono-label" style={{ fontSize: 12, color: '#475569' }}>
          Showing page {page} of {totalPages} ({total} total sessions)
        </span>
        <div style={{ display: 'flex', gap: 8 }}>
          <button
            type="button"
            disabled={page <= 1}
            onClick={() => setPage((p) => Math.max(1, p - 1))}
            className="neo-btn"
            style={{ background: '#FFFFFF', padding: '6px 12px', fontSize: 11 }}
          >
            <ChevronLeft size={14} />
            PREV
          </button>
          <button
            type="button"
            disabled={page >= totalPages}
            onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
            className="neo-btn"
            style={{ background: '#FFFFFF', padding: '6px 12px', fontSize: 11 }}
          >
            NEXT
            <ChevronRight size={14} />
          </button>
        </div>
      </div>

      {/* Detail Modal */}
      {detail && (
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
            style={{ width: '100%', maxWidth: 680, maxHeight: '85vh', overflowY: 'auto', padding: 24 }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
              <div>
                <h2 style={{ margin: 0, fontSize: 19, fontWeight: 900 }}>
                  {detail.session.student_name} ({detail.session.student_roll_no})
                </h2>
                <div className="font-mono-label" style={{ fontSize: 12, color: '#475569', marginTop: 4 }}>
                  {detail.session.pc_name} &bull; {detail.session.batch_name} &bull; Duration:{' '}
                  {formatDuration(detail.session.duration_seconds)}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setDetail(null)}
                className="neo-btn"
                style={{ background: '#FFFFFF', padding: '6px 8px' }}
                aria-label="Close session detail"
              >
                <X size={16} />
              </button>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: 16 }}>
              <div style={{ border: '2px solid #111827', padding: 14, background: '#F8FAFC' }}>
                <div className="font-mono-label" style={{ fontSize: 11, fontWeight: 900, marginBottom: 10 }}>
                  APPLICATIONS USED ({detail.app_usage.length})
                </div>
                {detail.app_usage.length === 0 ? (
                  <div className="font-mono-label" style={{ fontSize: 12, color: '#64748B' }}>
                    No application activity recorded
                  </div>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                    {detail.app_usage.map((a) => (
                      <div key={a.app_name} style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13 }}>
                        <span style={{ fontWeight: 700 }}>{a.app_name}</span>
                        <span className="font-mono-label" style={{ fontWeight: 900 }}>
                          {formatDuration(a.total_seconds)}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div style={{ border: '2px solid #111827', padding: 14, background: '#F8FAFC' }}>
                <div className="font-mono-label" style={{ fontSize: 11, fontWeight: 900, marginBottom: 10 }}>
                  WEBSITES VISITED ({detail.website_usage.length})
                </div>
                {detail.website_usage.length === 0 ? (
                  <div className="font-mono-label" style={{ fontSize: 12, color: '#64748B' }}>
                    No websites recorded
                  </div>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                    {detail.website_usage.map((w) => (
                      <div key={w.domain} style={{ display: 'flex', justifyContent: 'space-between', gap: 8, fontSize: 13 }}>
                        <div style={{ minWidth: 0 }}>
                          <div style={{ fontWeight: 700 }}>{w.domain}</div>
                          {w.last_title && (
                            <div
                              style={{
                                fontSize: 11,
                                color: '#475569',
                                overflow: 'hidden',
                                textOverflow: 'ellipsis',
                                whiteSpace: 'nowrap',
                              }}
                              title={w.last_title}
                            >
                              {w.last_title}
                            </div>
                          )}
                        </div>
                        <span className="font-mono-label" style={{ fontWeight: 900, flexShrink: 0 }}>
                          {formatDuration(w.total_seconds)}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {(() => {
              const watchedFeed = buildWatchedContentFeed(detail.website_usage);

              return (
                <div style={{ marginTop: 16, border: '2px solid #111827', padding: 14, background: '#F8FAFC' }}>
                  <div className="font-mono-label" style={{ fontSize: 11, fontWeight: 900, marginBottom: 10 }}>
                    CONTENT &amp; VIDEOS WATCHED ({watchedFeed.length})
                  </div>
                  {watchedFeed.length === 0 ? (
                    <div className="font-mono-label" style={{ fontSize: 12, color: '#64748B' }}>
                      No watched content or video titles recorded
                    </div>
                  ) : (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                      {watchedFeed.map((entry, idx) => (
                        <div
                          key={`${entry.domain}-${entry.title}-${idx}`}
                          style={{
                            display: 'flex',
                            justifyContent: 'space-between',
                            alignItems: 'center',
                            gap: 10,
                            padding: '8px 10px',
                            border: '2px solid #111827',
                            background: '#FFFFFF',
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
                          <span className="font-mono-label" style={{ fontSize: 12, fontWeight: 900, flexShrink: 0 }}>
                            {formatDuration(entry.seconds)}
                          </span>
                        </div>
                      ))}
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
