'use client';

import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useCallback, useEffect, useState } from 'react';
import { AppWindow, ArrowLeft, BarChart3, Clock, Globe, PlayCircle, User } from 'lucide-react';
import { AdminShell } from '@/components/AdminShell';
import type {
  AnalyticsStudentSummary,
  IndividualStudentReport,
  LeaderboardStudentItem,
} from '@/lib/studentAnalyticsTypes';
import { cleanContentTitle } from '@/lib/titleHistory';

function formatDuration(totalSec: number): string {
  const s = Math.max(0, Math.floor(totalSec));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const rem = s % 60;
  if (h > 0) return `${h}h ${m}m`;
  if (m > 0) return `${m}m ${rem}s`;
  return `${rem}s`;
}

function daysAgoYmd(daysAgo: number): string {
  const d = new Date(Date.now() - daysAgo * 86_400_000);
  return d.toISOString().slice(0, 10);
}

function StudentReportsInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const initialStudent = searchParams.get('student') ?? '';

  const [from, setFrom] = useState(() => daysAgoYmd(29));
  const [to, setTo] = useState(() => daysAgoYmd(0));
  const [batchId, setBatchId] = useState('');
  const [studentId, setStudentId] = useState(initialStudent);
  const [search, setSearch] = useState('');

  const [batches, setBatches] = useState<Array<{ id: string; name: string }>>([]);
  const [students, setStudents] = useState<AnalyticsStudentSummary[]>([]);
  const [leaderboard, setLeaderboard] = useState<LeaderboardStudentItem[]>([]);
  const [individual, setIndividual] = useState<IndividualStudentReport | null>(null);
  const [pendingCount, setPendingCount] = useState(0);
  const [loading, setLoading] = useState(true);

  const loadReports = useCallback(async (silent = false) => {
    if (!silent) {
      setLoading(true);
    }
    try {
      const qs = new URLSearchParams({ from, to });
      if (batchId) qs.set('batch_id', batchId);
      if (studentId) qs.set('student_id', studentId);

      const [repRes, ovRes] = await Promise.all([
        fetch(`/api/admin/reports/students?${qs.toString()}`),
        fetch('/api/admin/overview'),
      ]);

      if (repRes.status === 401 || ovRes.status === 401) {
        router.push('/login');
        return;
      }

      if (repRes.ok) {
        const data = await repRes.json();
        setBatches(data.batches ?? []);
        setStudents(data.students ?? []);
        setLeaderboard(data.leaderboard ?? []);
        setIndividual(data.individual ?? null);
      }
      if (ovRes.ok) {
        const ov = await ovRes.json();
        setPendingCount(ov.pending_permissions ?? 0);
      }
    } finally {
      if (!silent) {
        setLoading(false);
      }
    }
  }, [batchId, from, router, studentId, to]);

  useEffect(() => {
    loadReports(false);
    const poll = setInterval(() => {
      if (document.visibilityState === 'visible') {
        loadReports(true);
      }
    }, 30000);
    const onVisible = () => {
      if (document.visibilityState === 'visible') {
        loadReports(true);
      }
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      clearInterval(poll);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [loadReports]);

  const applyPreset = (daysBack: number) => {
    setFrom(daysAgoYmd(daysBack));
    setTo(daysAgoYmd(0));
  };

  const filteredLeaderboard = leaderboard.filter((item) => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (
      item.full_name.toLowerCase().includes(q) ||
      item.roll_no.toLowerCase().includes(q) ||
      item.batch_name.toLowerCase().includes(q)
    );
  });

  const maxDailyMin = Math.max(
    1,
    ...(individual?.daily_minutes.map((d) => d.minutes) ?? [1])
  );

  return (
    <AdminShell
      title="STUDENT USAGE ANALYTICS"
      subtitleTag="PER-STUDENT APP TIME, WEBSITES VISITED & LAB HOURS (UP TO 90 DAYS)"
      pendingPermissionsCount={pendingCount}
      searchQuery={search}
      onSearchChange={setSearch}
    >
      {/* Filters */}
      <div className="neo-box" style={{ padding: 16, marginBottom: 18 }}>
        <div
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            gap: 10,
            alignItems: 'end',
            justifyContent: 'space-between',
          }}
        >
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'end' }}>
            <div>
              <label className="font-mono-label" style={{ display: 'block', fontSize: 10, fontWeight: 800, marginBottom: 4 }}>
                SELECT STUDENT
              </label>
              <select
                value={studentId}
                onChange={(e) => setStudentId(e.target.value)}
                className="neo-input"
                style={{ minWidth: 'min(100%, 230px)', width: '100%', padding: '7px 10px', fontSize: 12, fontWeight: 700 }}
              >
                <option value="">All Students (Leaderboard)</option>
                {students
                  .filter((s) => !batchId || s.batch_id === batchId)
                  .map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.full_name} ({s.roll_no}) · {s.batch_name}
                    </option>
                  ))}
              </select>
            </div>

            <div>
              <label className="font-mono-label" style={{ display: 'block', fontSize: 10, fontWeight: 800, marginBottom: 4 }}>
                BATCH
              </label>
              <select
                value={batchId}
                onChange={(e) => setBatchId(e.target.value)}
                className="neo-input"
                style={{ padding: '7px 10px', fontSize: 12, fontWeight: 700 }}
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
                FROM
              </label>
              <input
                type="date"
                value={from}
                onChange={(e) => setFrom(e.target.value)}
                className="neo-input"
                style={{ padding: '6px 9px', fontSize: 12 }}
              />
            </div>

            <div>
              <label className="font-mono-label" style={{ display: 'block', fontSize: 10, fontWeight: 800, marginBottom: 4 }}>
                TO
              </label>
              <input
                type="date"
                value={to}
                onChange={(e) => setTo(e.target.value)}
                className="neo-input"
                style={{ padding: '6px 9px', fontSize: 12 }}
              />
            </div>
          </div>

          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            {[
              { label: 'Today', days: 0 },
              { label: '7 Days', days: 6 },
              { label: '30 Days', days: 29 },
              { label: '90 Days', days: 89 },
            ].map((p) => (
              <button
                key={p.label}
                type="button"
                onClick={() => applyPreset(p.days)}
                className="neo-btn"
                style={{ background: '#FDE047', padding: '7px 11px', fontSize: 11, fontWeight: 900 }}
              >
                {p.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {loading && (
        <div className="neo-box" style={{ padding: 24, textAlign: 'center', fontWeight: 800 }}>
          Loading student usage analytics...
        </div>
      )}

      {/* Individual Student Deep-Dive */}
      {!loading && individual && (
        <div style={{ display: 'grid', gap: 18 }}>
          <div
            className="neo-box"
            style={{
              padding: 16,
              background: '#FEF9C3',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              flexWrap: 'wrap',
              gap: 10,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <User size={22} />
              <div>
                <div style={{ fontSize: 18, fontWeight: 900 }}>
                  {individual.student.full_name} ({individual.student.roll_no})
                </div>
                <div className="font-mono-label" style={{ fontSize: 11, fontWeight: 800 }}>
                  {individual.student.batch_name} · {individual.from} to {individual.to}
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={() => setStudentId('')}
              className="neo-btn"
              style={{ background: '#FFFFFF', padding: '7px 12px', fontSize: 11, fontWeight: 900, display: 'inline-flex', alignItems: 'center', gap: 5 }}
            >
              <ArrowLeft size={14} />
              ALL STUDENTS LEADERBOARD
            </button>
          </div>

          {individual.live_watching && (
            <div
              className="neo-box"
              style={{
                padding: 14,
                background: '#A7F3D0',
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                flexWrap: 'wrap',
                gap: 10,
              }}
            >
              <div style={{ minWidth: 0, flex: 1 }}>
                <div className="font-mono-label" style={{ fontSize: 11, fontWeight: 900, display: 'flex', alignItems: 'center', gap: 6, marginBottom: 4 }}>
                  <PlayCircle size={15} />
                  CURRENTLY WATCHING LIVE ON {individual.live_watching.pc_name}
                </div>
                <div style={{ fontSize: 15, fontWeight: 900, wordBreak: 'break-word' }}>
                  {cleanContentTitle(individual.live_watching.active_window_title) ||
                    individual.live_watching.active_app ||
                    'Desktop / Idle'}
                </div>
                <div className="font-mono-label" style={{ fontSize: 11, color: '#065F46', marginTop: 3 }}>
                  App: {individual.live_watching.active_app || 'None'} · Site:{' '}
                  {individual.live_watching.active_domain || 'None'}
                </div>
              </div>
              <span
                className="font-mono-label"
                style={{
                  background: '#FFFFFF',
                  border: '2px solid #111827',
                  padding: '4px 9px',
                  fontSize: 10,
                  fontWeight: 900,
                }}
              >
                LIVE (5s)
              </span>
            </div>
          )}

          {/* 4 KPI Cards */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: 12 }}>
            {[
              { label: 'TOTAL LAB TIME', value: formatDuration(individual.kpis.total_seconds), bg: '#A7F3D0' },
              {
                label: 'SESSIONS / AVG',
                value: `${individual.kpis.session_count} (${formatDuration(individual.kpis.avg_session_seconds)})`,
                bg: '#BFDBFE',
              },
              { label: 'TOP APPLICATION', value: individual.kpis.top_app ?? 'None recorded', bg: '#FDE047' },
              { label: 'TOP WEBSITE', value: individual.kpis.top_website ?? 'None recorded', bg: '#DDD6FE' },
            ].map((card) => (
              <div key={card.label} className="neo-box" style={{ padding: 14, background: card.bg }}>
                <div className="font-mono-label" style={{ fontSize: 10, fontWeight: 900, marginBottom: 4 }}>
                  {card.label}
                </div>
                <div style={{ fontSize: 18, fontWeight: 900, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {card.value}
                </div>
              </div>
            ))}
          </div>

          {/* Daily Usage Trend */}
          <div className="neo-box" style={{ padding: 16 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 12 }}>
              <BarChart3 size={16} />
              <h3 style={{ margin: 0, fontSize: 14, fontWeight: 900 }}>DAILY ACTIVE MINUTES</h3>
            </div>
            <div style={{ display: 'flex', alignItems: 'flex-end', gap: 4, height: 120, overflowX: 'auto', paddingBottom: 6 }}>
              {individual.daily_minutes.map((d) => {
                const h = Math.max(4, Math.round((d.minutes / maxDailyMin) * 100));
                return (
                  <div
                    key={d.date}
                    title={`${d.date}: ${d.minutes} min (${d.session_count} sessions)`}
                    style={{ flex: '1 0 12px', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4 }}
                  >
                    <div
                      style={{
                        width: '100%',
                        maxWidth: 26,
                        height: `${h}px`,
                        background: d.minutes > 0 ? '#111827' : '#E5E7EB',
                        border: '1px solid #111827',
                      }}
                    />
                    <span className="font-mono-label" style={{ fontSize: 9, color: '#6B7280' }}>
                      {d.date.slice(5)}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Apps & Websites Breakdown */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 280px), 1fr))', gap: 16 }}>
            <div className="neo-box" style={{ padding: 16 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 12 }}>
                <AppWindow size={16} />
                <h3 style={{ margin: 0, fontSize: 14, fontWeight: 900 }}>APPLICATIONS USED ({individual.apps.length})</h3>
              </div>
              {individual.apps.length === 0 ? (
                <div style={{ fontSize: 12, color: '#6B7280' }}>No application telemetry in this date range.</div>
              ) : (
                <div style={{ display: 'grid', gap: 10 }}>
                  {individual.apps.map((app) => (
                    <div key={app.app_name}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, fontWeight: 800, marginBottom: 3 }}>
                        <span>{app.app_name}</span>
                        <span className="font-mono-label">{formatDuration(app.total_seconds)} ({app.share_percent}%)</span>
                      </div>
                      <div style={{ height: 10, background: '#F3F4F6', border: '1.5px solid #111827' }}>
                        <div style={{ height: '100%', width: `${app.share_percent}%`, background: '#FDE047' }} />
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="neo-box" style={{ padding: 16 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 12 }}>
                <Globe size={16} />
                <h3 style={{ margin: 0, fontSize: 14, fontWeight: 900 }}>WEBSITES VISITED ({individual.websites.length})</h3>
              </div>
              {individual.websites.length === 0 ? (
                <div style={{ fontSize: 12, color: '#6B7280' }}>No browser websites recorded in this date range.</div>
              ) : (
                <div style={{ display: 'grid', gap: 10 }}>
                  {individual.websites.map((w) => (
                    <div key={w.domain}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, fontWeight: 800, marginBottom: 3 }}>
                        <span>{w.domain}</span>
                        <span className="font-mono-label">{formatDuration(w.total_seconds)} ({w.share_percent}%)</span>
                      </div>
                      {w.last_title && (
                        <div
                          style={{
                            fontSize: 11,
                            color: '#475569',
                            marginBottom: 4,
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                            whiteSpace: 'nowrap',
                          }}
                          title={w.last_title}
                        >
                          {w.last_title}
                        </div>
                      )}
                      <div style={{ height: 10, background: '#F3F4F6', border: '1.5px solid #111827' }}>
                        <div style={{ height: '100%', width: `${w.share_percent}%`, background: '#93C5FD' }} />
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Content & Videos Watched (Live Updating) */}
          <div className="neo-box" style={{ padding: 16 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8, marginBottom: 12 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <PlayCircle size={16} />
                <h3 style={{ margin: 0, fontSize: 14, fontWeight: 900 }}>
                  CONTENT &amp; VIDEOS WATCHED ({individual.watched_content.length})
                </h3>
              </div>
              <span
                className="font-mono-label"
                style={{
                  background: '#FEF9C3',
                  border: '1.5px solid #111827',
                  padding: '2px 8px',
                  fontSize: 10,
                  fontWeight: 900,
                }}
              >
                LIVE AUTO-REFRESH (5s)
              </span>
            </div>

            {individual.watched_content.length === 0 ? (
              <div style={{ fontSize: 12, color: '#6B7280' }}>
                No watched video or content titles recorded in this date range.
              </div>
            ) : (
              <div style={{ display: 'grid', gap: 8 }}>
                {individual.watched_content.map((entry, idx) => {
                  const liveClean = cleanContentTitle(individual.live_watching?.active_window_title)?.toLowerCase() ?? null;
                  const isLiveNow = Boolean(liveClean) && entry.title.toLowerCase() === liveClean;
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
                        background: isLiveNow ? '#FEF9C3' : '#F8FAFC',
                      }}
                    >
                      <div style={{ minWidth: 0, flex: 1 }}>
                        <div style={{ fontSize: 13, fontWeight: 800, wordBreak: 'break-word' }}>
                          {entry.title}
                        </div>
                        <div className="font-mono-label" style={{ fontSize: 10, color: '#475569', marginTop: 2 }}>
                          {entry.domain}
                          {entry.last_seen_at ? ` · ${new Date(entry.last_seen_at).toLocaleString()}` : ''}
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
                          {formatDuration(entry.seconds)}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Student Recent Sessions */}
          <div className="neo-box" style={{ padding: 16 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8, marginBottom: 12 }}>
              <h3 style={{ margin: 0, fontSize: 14, fontWeight: 900 }}>
                <Clock size={15} style={{ verticalAlign: 'middle', marginRight: 6 }} />
                RECENT SESSIONS ({individual.recent_sessions.length})
              </h3>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                {individual.logout_reasons.map((r) => (
                  <span key={r.reason} className="font-mono-label" style={{ padding: '2px 7px', fontSize: 10, fontWeight: 800, border: '2px solid #111827', background: '#F3F4F6' }}>
                    {r.reason.toUpperCase()}: {r.count}
                  </span>
                ))}
              </div>
            </div>

            <div style={{ overflowX: 'auto' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
                <thead>
                  <tr style={{ borderBottom: '2px solid #111827', textAlign: 'left' }}>
                    <th style={{ padding: '8px 6px' }}>COMPUTER</th>
                    <th style={{ padding: '8px 6px' }}>LOGIN</th>
                    <th style={{ padding: '8px 6px' }}>LOGOUT</th>
                    <th style={{ padding: '8px 6px' }}>DURATION</th>
                    <th style={{ padding: '8px 6px' }}>REASON</th>
                  </tr>
                </thead>
                <tbody>
                  {individual.recent_sessions.map((rs) => (
                    <tr key={rs.id} style={{ borderBottom: '1px solid #E5E7EB' }}>
                      <td style={{ padding: '8px 6px', fontWeight: 800 }}>{rs.pc_name}</td>
                      <td style={{ padding: '8px 6px' }}>{new Date(rs.login_time).toLocaleString()}</td>
                      <td style={{ padding: '8px 6px' }}>
                        {rs.logout_time ? new Date(rs.logout_time).toLocaleString() : 'Active now'}
                      </td>
                      <td style={{ padding: '8px 6px', fontWeight: 800 }}>{formatDuration(rs.duration_seconds)}</td>
                      <td style={{ padding: '8px 6px' }}>{(rs.logout_reason ?? rs.status).toUpperCase()}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Leaderboard View */}
      {!loading && !individual && (
        <div className="neo-box" style={{ padding: 18 }}>
          <h2 style={{ margin: '0 0 12px', fontSize: 16, fontWeight: 900 }}>
            STUDENT LAB USAGE LEADERBOARD ({filteredLeaderboard.length})
          </h2>
          <p style={{ fontSize: 12, color: '#4B5563', marginBottom: 14 }}>
            Click any student to inspect their individual apps, websites, daily trend, and sessions.
          </p>

          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12.5 }}>
              <thead>
                <tr style={{ borderBottom: '2px solid #111827', textAlign: 'left' }}>
                  <th style={{ padding: '8px 6px' }}>STUDENT</th>
                  <th style={{ padding: '8px 6px' }}>ROLL NO</th>
                  <th style={{ padding: '8px 6px' }}>BATCH</th>
                  <th style={{ padding: '8px 6px' }}>SESSIONS</th>
                  <th style={{ padding: '8px 6px' }}>TOTAL TIME</th>
                  <th style={{ padding: '8px 6px' }}>AVG SESSION</th>
                  <th style={{ padding: '8px 6px' }}>ACTION</th>
                </tr>
              </thead>
              <tbody>
                {filteredLeaderboard.map((row) => (
                  <tr key={row.student_id} style={{ borderBottom: '1px solid #E5E7EB' }}>
                    <td style={{ padding: '9px 6px', fontWeight: 900 }}>{row.full_name}</td>
                    <td style={{ padding: '9px 6px' }}>{row.roll_no}</td>
                    <td style={{ padding: '9px 6px' }}>{row.batch_name}</td>
                    <td style={{ padding: '9px 6px' }}>{row.session_count}</td>
                    <td style={{ padding: '9px 6px', fontWeight: 900 }}>{formatDuration(row.total_seconds)}</td>
                    <td style={{ padding: '9px 6px' }}>{formatDuration(row.avg_session_seconds)}</td>
                    <td style={{ padding: '9px 6px' }}>
                      <button
                        type="button"
                        onClick={() => setStudentId(row.student_id)}
                        className="neo-btn"
                        style={{ background: '#FDE047', padding: '5px 10px', fontSize: 11, fontWeight: 900 }}
                      >
                        VIEW REPORT
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </AdminShell>
  );
}

export default function ReportsPage() {
  return (
    <Suspense fallback={<div style={{ padding: 24 }}>Loading analytics...</div>}>
      <StudentReportsInner />
    </Suspense>
  );
}
