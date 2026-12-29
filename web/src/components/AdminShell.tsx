'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import {
  Activity,
  BarChart3,
  Bell,
  Bot,
  CalendarClock,
  FileSpreadsheet,
  GlobeLock,
  History,
  KeyRound,
  LayoutDashboard,
  LogOut,
  Menu,
  Monitor,
  Search,
  ShieldCheck,
  Users,
  X,
} from 'lucide-react';

interface AdminShellProps {
  title: string;
  subtitleTag: string;
  pendingPermissionsCount?: number;
  pendingAiRecommendationsCount?: number;
  searchQuery?: string;
  onSearchChange?: (q: string) => void;
  children: React.ReactNode;
}

const NAV_GROUPS = [
  {
    label: 'MONITORING',
    items: [
      { href: '/dashboard', label: 'OVERVIEW', icon: LayoutDashboard },
      { href: '/dashboard/permissions', label: 'PERMISSIONS', icon: ShieldCheck, badgeKey: 'permissions' as const },
      { href: '/dashboard/ai-guard', label: 'AI GUARDRAILS', icon: Bot, badgeKey: 'ai' as const },
      { href: '/dashboard/computers', label: 'COMPUTERS', icon: Monitor },
      { href: '/dashboard/sessions', label: 'SESSION HISTORY', icon: History },
      { href: '/dashboard/screens', label: 'LIVE SCREENS', icon: Activity },
    ],
  },
  {
    label: 'MANAGEMENT',
    items: [
      { href: '/dashboard/students', label: 'STUDENTS & BATCHES', icon: Users },
      { href: '/dashboard/websites', label: 'WEBSITE BLOCKING', icon: GlobeLock },
      { href: '/dashboard/schedules', label: 'SCHEDULES', icon: CalendarClock },
    ],
  },
  {
    label: 'ANALYTICS',
    items: [
      { href: '/dashboard/reports', label: 'USAGE REPORTS', icon: BarChart3 },
      { href: '/dashboard/exports', label: 'EXPORTS & BACKUP', icon: FileSpreadsheet },
    ],
  },
];

export function AdminShell({
  title,
  subtitleTag,
  pendingPermissionsCount = 0,
  pendingAiRecommendationsCount,
  searchQuery = '',
  onSearchChange,
  children,
}: AdminShellProps) {
  const pathname = usePathname();
  const router = useRouter();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [autoAiCount, setAutoAiCount] = useState(0);
  const [showPwModal, setShowPwModal] = useState(false);
  const [currPw, setCurrPw] = useState('');
  const [newPw, setNewPw] = useState('');
  const [confPw, setConfPw] = useState('');
  const [pwBusy, setPwBusy] = useState(false);
  const [pwMsg, setPwMsg] = useState<string | null>(null);
  const [pwErr, setPwErr] = useState<string | null>(null);

  useEffect(() => {
    if (typeof pendingAiRecommendationsCount === 'number') return;
    let active = true;
    const pollAi = async () => {
      try {
        const res = await fetch('/api/admin/overview');
        if (res.ok && active) {
          const ov = await res.json();
          setAutoAiCount(ov.pending_ai_recommendations ?? 0);
        }
      } catch {
        // Ignore transient poll errors
      }
    };
    pollAi();
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') {
        pollAi();
      }
    }, 60000);
    const onVisible = () => {
      if (document.visibilityState === 'visible') {
        pollAi();
      }
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      active = false;
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [pendingAiRecommendationsCount]);

  const effectiveAiCount =
    typeof pendingAiRecommendationsCount === 'number'
      ? pendingAiRecommendationsCount
      : autoAiCount;

  const handleLogout = async () => {
    await fetch('/api/admin/auth/logout', { method: 'POST' });
    router.push('/login');
  };

  const openPwModal = () => {
    setCurrPw('');
    setNewPw('');
    setConfPw('');
    setPwMsg(null);
    setPwErr(null);
    setShowPwModal(true);
  };

  const handlePasswordChange = async (e: React.FormEvent) => {
    e.preventDefault();
    setPwMsg(null);
    setPwErr(null);
    setPwBusy(true);
    try {
      const res = await fetch('/api/admin/auth/change-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          current_password: currPw,
          new_password: newPw,
          confirm_password: confPw,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setPwErr(data.error ?? 'Failed to update password');
      } else {
        setPwMsg('Admin password updated successfully.');
        setCurrPw('');
        setNewPw('');
        setConfPw('');
      }
    } catch {
      setPwErr('Network error while updating password');
    } finally {
      setPwBusy(false);
    }
  };

  const renderNav = () => (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
      <div
        style={{
          background: '#FDE047',
          borderBottom: '2px solid #111827',
          padding: '18px 20px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <div
            style={{
              width: 28,
              height: 28,
              background: '#111827',
              color: '#FDE047',
              display: 'grid',
              placeItems: 'center',
              fontWeight: 900,
              fontSize: 15,
            }}
          >
            L
          </div>
          <span style={{ fontWeight: 900, fontSize: 18, letterSpacing: '0.06em' }}>
            LABGUARD
          </span>
        </div>
        {mobileMenuOpen && (
          <button
            type="button"
            onClick={() => setMobileMenuOpen(false)}
            style={{ background: 'none', border: 'none', cursor: 'pointer' }}
            aria-label="Close navigation"
          >
            <X size={20} />
          </button>
        )}
      </div>

      <nav style={{ padding: '16px 14px', flex: 1, overflowY: 'auto' }}>
        {NAV_GROUPS.map((group) => (
          <div key={group.label} style={{ marginBottom: 20 }}>
            <div
              className="font-mono-label"
              style={{
                fontSize: 11,
                fontWeight: 700,
                color: '#64748B',
                letterSpacing: '0.08em',
                marginBottom: 8,
                paddingLeft: 4,
              }}
            >
              {group.label}
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {group.items.map((item) => {
                const Icon = item.icon;
                const active =
                  item.href === '/dashboard'
                    ? pathname === '/dashboard'
                    : pathname.startsWith(item.href);

                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    onClick={() => setMobileMenuOpen(false)}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      padding: '10px 12px',
                      border: '2px solid #111827',
                      boxShadow: active ? 'none' : '3px 3px 0 #111827',
                      background: active ? '#111827' : '#FFFFFF',
                      color: active ? '#FFFFFF' : '#111827',
                      textDecoration: 'none',
                      fontSize: 12,
                      fontWeight: 800,
                      letterSpacing: '0.04em',
                    }}
                  >
                    <span style={{ display: 'flex', alignItems: 'center', gap: 9 }}>
                      <Icon size={15} />
                      {item.label}
                    </span>
                    {item.badgeKey === 'permissions' && pendingPermissionsCount > 0 && (
                      <span
                        style={{
                          background: '#FDE047',
                          color: '#111827',
                          border: '1.5px solid #111827',
                          padding: '1px 6px',
                          fontSize: 11,
                          fontWeight: 900,
                        }}
                      >
                        {pendingPermissionsCount}
                      </span>
                    )}
                    {item.badgeKey === 'ai' && effectiveAiCount > 0 && (
                      <span
                        style={{
                          background: '#FB7185',
                          color: '#111827',
                          border: '1.5px solid #111827',
                          padding: '1px 6px',
                          fontSize: 11,
                          fontWeight: 900,
                        }}
                      >
                        {effectiveAiCount}
                      </span>
                    )}
                  </Link>
                );
              })}
            </div>
          </div>
        ))}
      </nav>
    </div>
  );

  return (
    <div style={{ minHeight: '100vh', display: 'flex', background: '#F8FAFC' }}>
      {/* Desktop Sidebar */}
      <aside
        className="desktop-sidebar"
        style={{
          width: 248,
          flexShrink: 0,
          background: '#FFFFFF',
          borderRight: '2px solid #111827',
          position: 'sticky',
          top: 0,
          height: '100vh',
        }}
      >
        {renderNav()}
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div
          onClick={() => setMobileMenuOpen(false)}
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(17, 24, 39, 0.45)',
            zIndex: 60,
            display: 'flex',
          }}
        >
          <aside
            onClick={(e) => e.stopPropagation()}
            style={{
              width: 'min(270px, 85vw)',
              background: '#FFFFFF',
              borderRight: '2px solid #111827',
              height: '100%',
            }}
          >
            {renderNav()}
          </aside>
        </div>
      )}

      {/* Main Content */}
      <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column' }}>
        <header className="admin-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="neo-btn mobile-menu-btn"
              style={{
                padding: '6px 8px',
                background: '#FFFFFF',
              }}
              aria-label="Open menu"
            >
              <Menu size={18} />
            </button>
            <span
              className="admin-header-title-text"
              style={{
                fontWeight: 900,
                fontSize: 18,
                letterSpacing: '0.04em',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
              }}
            >
              {title}
            </span>
          </div>

          <div className="admin-header-actions">
            {onSearchChange && (
              <div className="admin-header-search-wrap" style={{ position: 'relative' }}>
                <Search
                  size={15}
                  style={{
                    position: 'absolute',
                    left: 10,
                    top: '50%',
                    transform: 'translateY(-50%)',
                    color: '#64748B',
                  }}
                />
                <input
                  className="neo-input font-mono-label admin-header-search"
                  value={searchQuery}
                  onChange={(e) => onSearchChange(e.target.value)}
                  placeholder="SEARCH..."
                />
              </div>
            )}

            <Link
              href="/dashboard/permissions"
              className="neo-box-sm"
              style={{
                width: 38,
                height: 38,
                display: 'grid',
                placeItems: 'center',
                position: 'relative',
                color: '#111827',
              }}
              aria-label="Permission notifications"
            >
              <Bell size={17} />
              {pendingPermissionsCount > 0 && (
                <span
                  style={{
                    position: 'absolute',
                    top: -6,
                    right: -6,
                    background: '#FB7185',
                    color: '#111827',
                    border: '2px solid #111827',
                    fontSize: 10,
                    fontWeight: 900,
                    padding: '0 4px',
                  }}
                >
                  {pendingPermissionsCount}
                </span>
              )}
            </Link>

            <button
              type="button"
              onClick={openPwModal}
              className="neo-btn"
              style={{
                background: '#FFFFFF',
                padding: 0,
                width: 38,
                height: 38,
                justifyContent: 'center',
              }}
              aria-label="Change Admin Password"
              title="Change Admin Password"
            >
              <KeyRound size={16} />
            </button>

            <div
              className="neo-box-sm"
              style={{
                width: 38,
                height: 38,
                background: '#A78BFA',
                color: '#FFFFFF',
                display: 'grid',
                placeItems: 'center',
                fontWeight: 900,
                fontSize: 13,
              }}
            >
              AD
            </div>

            <button
              type="button"
              onClick={handleLogout}
              className="neo-btn"
              style={{ background: '#FFFFFF', padding: '8px 12px', fontSize: 11 }}
              aria-label="Logout"
            >
              <LogOut size={14} />
              <span className="admin-logout-label">LOGOUT</span>
            </button>
          </div>
        </header>

        <main className="admin-main">
          <div style={{ marginBottom: 8 }}>
            <h1 className="admin-page-title">
              {title}
            </h1>
            <span
              className="font-mono-label"
              style={{
                display: 'inline-block',
                marginTop: 6,
                background: '#FEF08A',
                padding: '2px 8px',
                fontSize: 11,
                fontWeight: 800,
                letterSpacing: '0.05em',
              }}
            >
              {subtitleTag}
            </span>
          </div>

          <hr className="neo-dashed-hr" />
          {children}
        </main>
      </div>

      {showPwModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="change-pw-title"
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 60,
            background: 'rgba(17, 17, 17, 0.55)',
            display: 'grid',
            placeItems: 'center',
            padding: 16,
          }}
        >
          <div
            className="neo-card"
            style={{
              width: '100%',
              maxWidth: 420,
              background: '#FFFFFF',
              padding: 22,
            }}
          >
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 12,
                marginBottom: 14,
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <div
                  className="neo-box-sm"
                  style={{
                    width: 34,
                    height: 34,
                    background: '#FACC15',
                    display: 'grid',
                    placeItems: 'center',
                  }}
                >
                  <KeyRound size={16} />
                </div>
                <h2
                  id="change-pw-title"
                  style={{ fontSize: 15, fontWeight: 900, textTransform: 'uppercase' }}
                >
                  Change Admin Password
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setShowPwModal(false)}
                className="neo-btn"
                style={{ width: 32, height: 32, padding: 0, justifyContent: 'center' }}
                aria-label="Close modal"
              >
                <X size={15} />
              </button>
            </div>

            <form
              onSubmit={handlePasswordChange}
              style={{ display: 'flex', flexDirection: 'column', gap: 12 }}
            >
              <label style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                <span style={{ fontSize: 11, fontWeight: 900, textTransform: 'uppercase' }}>
                  Current Password
                </span>
                <input
                  type="password"
                  className="neo-input"
                  value={currPw}
                  onChange={(e) => setCurrPw(e.target.value)}
                  required
                  autoComplete="current-password"
                />
              </label>

              <label style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                <span style={{ fontSize: 11, fontWeight: 900, textTransform: 'uppercase' }}>
                  New Password (min 6 chars)
                </span>
                <input
                  type="password"
                  className="neo-input"
                  value={newPw}
                  onChange={(e) => setNewPw(e.target.value)}
                  minLength={6}
                  required
                  autoComplete="new-password"
                />
              </label>

              <label style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                <span style={{ fontSize: 11, fontWeight: 900, textTransform: 'uppercase' }}>
                  Confirm New Password
                </span>
                <input
                  type="password"
                  className="neo-input"
                  value={confPw}
                  onChange={(e) => setConfPw(e.target.value)}
                  minLength={6}
                  required
                  autoComplete="new-password"
                />
              </label>

              {pwErr && (
                <div
                  className="neo-box-sm"
                  style={{
                    background: '#FEE2E2',
                    color: '#991B1B',
                    padding: '8px 10px',
                    fontSize: 12,
                    fontWeight: 800,
                  }}
                >
                  {pwErr}
                </div>
              )}

              {pwMsg && (
                <div
                  className="neo-box-sm"
                  style={{
                    background: '#DCFCE7',
                    color: '#166534',
                    padding: '8px 10px',
                    fontSize: 12,
                    fontWeight: 800,
                  }}
                >
                  {pwMsg}
                </div>
              )}

              <div
                style={{
                  display: 'flex',
                  justifyContent: 'flex-end',
                  gap: 10,
                  marginTop: 4,
                }}
              >
                <button
                  type="button"
                  onClick={() => setShowPwModal(false)}
                  className="neo-btn"
                  style={{ background: '#FFFFFF', padding: '8px 14px', fontSize: 12 }}
                >
                  CANCEL
                </button>
                <button
                  type="submit"
                  disabled={pwBusy}
                  className="neo-btn"
                  style={{ background: '#FACC15', padding: '8px 14px', fontSize: 12 }}
                >
                  {pwBusy ? 'SAVING...' : 'UPDATE PASSWORD'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
