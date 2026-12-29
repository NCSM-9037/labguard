'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { ArrowUpRight, Monitor, ShieldAlert, Users, Layers } from 'lucide-react';
import { AdminShell } from '@/components/AdminShell';
import type { PermissionRequestView } from '@/lib/permissionTypes';

interface OverviewStats {
  total_pcs: number;
  online_pcs: number;
  locked_pcs: number;
  active_students: number;
  pending_permissions: number;
  total_batches: number;
  total_students: number;
}

interface CostAuditSummary {
  monthly_cost_inr: number;
  cloud_storage_bytes: number;
  prunable_sessions_count: number;
  total_rows: number;
  table_counts: {
    sessions: number;
    session_app_usage: number;
    session_website_usage: number;
    audit_logs: number;
    backup_logs: number;
  };
  stack: Array<{ component: string; provider: string; cost: string }>;
}

export default function DashboardOverviewPage() {
  const router = useRouter();
  const [stats, setStats] = useState<OverviewStats | null>(null);
  const [costAudit, setCostAudit] = useState<CostAuditSummary | null>(null);
  const [pendingItems, setPendingItems] = useState<PermissionRequestView[]>([]);
  const [search, setSearch] = useState('');

  const loadData = useCallback(async () => {
    const [ovRes, permRes, auditRes] = await Promise.all([
      fetch('/api/admin/overview'),
      fetch('/api/admin/permissions'),
      fetch('/api/admin/cost-audit'),
    ]);

    if (ovRes.status === 401 || permRes.status === 401) {
      router.push('/login');
      return;
    }

    if (ovRes.ok) {
      setStats(await ovRes.json());
    }
    if (permRes.ok) {
      const data = await permRes.json();
      setPendingItems(
        (data.items as PermissionRequestView[]).filter((i) => i.status === 'pending')
      );
    }
    if (auditRes.ok) {
      setCostAudit(await auditRes.json());
    }
  }, [router]);

  useEffect(() => {
    loadData();
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') {
        loadData();
      }
    }, 15000);
    const onVisible = () => {
      if (document.visibilityState === 'visible') {
        loadData();
      }
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [loadData]);

  const cards = [
    {
      title: 'PENDING REQUESTS',
      value: stats?.pending_permissions ?? 0,
      tag: (stats?.pending_permissions ?? 0) > 0 ? 'ACTION NEEDED' : 'ALL CLEAR',
      highlight: true,
      icon: ShieldAlert,
    },
    {
      title: 'ONLINE COMPUTERS',
      value: `${stats?.online_pcs ?? 0} / ${stats?.total_pcs ?? 0}`,
      tag: `${stats?.locked_pcs ?? 0} LOCKED`,
      highlight: false,
      icon: Monitor,
    },
    {
      title: 'ACTIVE STUDENTS',
      value: stats?.active_students ?? 0,
      tag: 'LIVE SESSIONS',
      highlight: false,
      icon: Users,
    },
    {
      title: 'REGISTERED STUDENTS',
      value: stats?.total_students ?? 0,
      tag: `${stats?.total_batches ?? 0} BATCHES`,
      highlight: false,
      icon: Layers,
    },
  ];

  const filteredPending = pendingItems.filter(
    (p) =>
      p.student_name.toLowerCase().includes(search.toLowerCase()) ||
      p.pc_name.toLowerCase().includes(search.toLowerCase()) ||
      p.resource_type.toLowerCase().includes(search.toLowerCase())
  );

  return (
    <AdminShell
      title="DASHBOARD"
      subtitleTag="REAL-TIME LAB CONTROL MODULE v1.0"
      pendingPermissionsCount={stats?.pending_permissions ?? 0}
      searchQuery={search}
      onSearchChange={setSearch}
    >
      {/* 4 Neo-Brutalist KPI Cards */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
          gap: 18,
          marginBottom: 24,
        }}
      >
        {cards.map((card, i) => {
          const Icon = card.icon;
          return (
            <div
              key={card.title}
              data-doll-anchor={`kpi-${i}`}
              className={card.highlight ? 'neo-box-yellow' : 'neo-box'}
              style={{ padding: 18, position: 'relative', overflow: 'hidden' }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                <div
                  style={{
                    width: 36,
                    height: 36,
                    background: '#111827',
                    color: '#FFFFFF',
                    display: 'grid',
                    placeItems: 'center',
                  }}
                >
                  <Icon size={18} />
                </div>
                <span
                  className="font-mono-label"
                  style={{
                    border: '1.5px solid #111827',
                    background: '#FFFFFF',
                    padding: '2px 7px',
                    fontSize: 10,
                    fontWeight: 800,
                  }}
                >
                  {card.tag}
                </span>
              </div>

              <div
                className="font-mono-label"
                style={{
                  marginTop: 18,
                  fontSize: 11,
                  fontWeight: 800,
                  textDecoration: 'underline',
                  letterSpacing: '0.05em',
                }}
              >
                {card.title}
              </div>
              <div style={{ marginTop: 6, fontSize: 28, fontWeight: 900 }}>
                {card.value}
              </div>
            </div>
          );
        })}
      </div>

      {/* Pending Permissions Quick Panel */}
      <div data-doll-anchor="main-panel" className="neo-box" style={{ padding: 20 }}>
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: 12,
            flexWrap: 'wrap',
            marginBottom: 14,
          }}
        >
          <div>
            <h2 style={{ margin: 0, fontSize: 17, fontWeight: 900 }}>
              LIVE PERMISSION REQUESTS
            </h2>
            <p className="font-mono-label" style={{ margin: '4px 0 0', fontSize: 12, color: '#64748B' }}>
              Approve temporary access to Task Manager, Settings, or USB Storage
            </p>
          </div>
          <Link
            href="/dashboard/permissions"
            className="neo-btn"
            style={{ background: '#FDE047', color: '#111827', padding: '8px 14px', fontSize: 11, textDecoration: 'none' }}
          >
            OPEN PERMISSIONS CONSOLE
            <ArrowUpRight size={14} />
          </Link>
        </div>

        {filteredPending.length === 0 ? (
          <div
            className="font-mono-label"
            style={{
              padding: 20,
              border: '2px dashed #CBD5E1',
              textAlign: 'center',
              fontSize: 13,
              color: '#64748B',
            }}
          >
            NO PENDING ADMIN PERMISSION REQUESTS RIGHT NOW.
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {filteredPending.slice(0, 5).map((item) => (
              <div
                key={item.id}
                className="neo-box-sm"
                style={{
                  padding: '12px 14px',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 12,
                  flexWrap: 'wrap',
                  background: '#FEF9C3',
                }}
              >
                <div>
                  <div style={{ fontWeight: 900, fontSize: 14 }}>
                    {item.student_name} ({item.student_roll_no}) &bull; {item.pc_name}
                  </div>
                  <div className="font-mono-label" style={{ fontSize: 12, marginTop: 3 }}>
                    REQUESTING: <strong>{item.resource_type.toUpperCase()}</strong> &mdash; &ldquo;{item.reason}&rdquo;
                  </div>
                </div>
                <Link
                  href="/dashboard/permissions"
                  className="neo-btn"
                  style={{ background: '#111827', color: '#FFFFFF', padding: '7px 12px', fontSize: 11, textDecoration: 'none' }}
                >
                  REVIEW
                </Link>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Zero-Cost & Free-Tier Health Panel */}
      {costAudit && (
        <div className="neo-box" style={{ padding: 20, marginTop: 20 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10, marginBottom: 14 }}>
            <div>
              <h2 style={{ margin: 0, fontSize: 16, fontWeight: 900 }}>
                ₹0 ZERO-COST &amp; FREE-TIER HEALTH
              </h2>
              <p className="font-mono-label" style={{ margin: '4px 0 0', fontSize: 11, color: '#64748B' }}>
                VERIFIED ₹0/MONTH INFRASTRUCTURE &amp; DATABASE FOOTPRINT
              </p>
            </div>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
              <span className="font-mono-label" style={{ padding: '4px 10px', fontSize: 11, fontWeight: 900, background: '#A7F3D0', border: '2px solid #111827' }}>
                CLOUD COST: ₹{costAudit.monthly_cost_inr}/MO
              </span>
              <span className="font-mono-label" style={{ padding: '4px 10px', fontSize: 11, fontWeight: 900, background: '#BFDBFE', border: '2px solid #111827' }}>
                CLOUD SCREENSHOT STORAGE: {costAudit.cloud_storage_bytes} BYTES
              </span>
              <span className="font-mono-label" style={{ padding: '4px 10px', fontSize: 11, fontWeight: 900, background: '#FDE047', border: '2px solid #111827' }}>
                DB ROWS: {costAudit.total_rows}
              </span>
              {costAudit.prunable_sessions_count > 0 && (
                <Link
                  href="/dashboard/exports"
                  className="neo-btn"
                  style={{ background: '#FECACA', color: '#111827', padding: '5px 10px', fontSize: 10, fontWeight: 900, textDecoration: 'none' }}
                >
                  PRUNE {costAudit.prunable_sessions_count} OLD SESSIONS (&gt;90D)
                </Link>
              )}
            </div>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 10 }}>
            {costAudit.stack.map((item) => (
              <div
                key={item.component}
                style={{
                  border: '2px solid #111827',
                  padding: '10px 12px',
                  background: '#F8FAFC',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 900, fontSize: 12 }}>
                  <span>{item.component}</span>
                  <span style={{ color: '#047857' }}>{item.cost}</span>
                </div>
                <div className="font-mono-label" style={{ fontSize: 11, color: '#475569', marginTop: 3 }}>
                  {item.provider}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </AdminShell>
  );
}
