import { describe, expect, it } from 'vitest';
import {
  forceLogoutComputer,
  listComputersLive,
  normalizeDomain,
  recordSessionTelemetry,
} from '@/lib/monitoringService';
import type { ComputerStatus, LogoutReason } from '@/lib/kioskTypes';
import type {
  AppUsageEntry,
  MonitoringRepository,
  WebsiteUsageEntry,
} from '@/lib/monitoringTypes';

class InMemoryMonitoringRepo implements MonitoringRepository {
  computers: Array<{
    id: string;
    pc_name: string;
    status: ComputerStatus;
    last_heartbeat_at: string | null;
    last_activity_at: string | null;
    active_app: string | null;
    active_window_title: string | null;
    active_domain: string | null;
    running_apps: string[];
  }> = [];

  sessions: Array<{
    id: string;
    student_id: string;
    computer_id: string;
    student_name: string;
    roll_no: string;
    batch_name: string;
    login_time: string;
    status: 'active' | 'closed';
    logout_reason?: LogoutReason;
  }> = [];

  appUsage = new Map<string, AppUsageEntry[]>();
  webUsage = new Map<string, WebsiteUsageEntry[]>();

  async findActiveSessionForTelemetry(sessionId: string, computerId: string) {
    const s = this.sessions.find(
      (item) => item.id === sessionId && item.computer_id === computerId && item.status === 'active'
    );
    return s ? { id: s.id, student_id: s.student_id, computer_id: s.computer_id } : null;
  }

  async incrementAppUsage(sessionId: string, appName: string, addSeconds: number, nowIso: string) {
    const list = this.appUsage.get(sessionId) ?? [];
    const existing = list.find((a) => a.app_name === appName);
    if (existing) {
      existing.total_seconds += addSeconds;
      existing.last_used_at = nowIso;
    } else {
      list.push({ app_name: appName, total_seconds: addSeconds, last_used_at: nowIso });
    }
    this.appUsage.set(sessionId, list);
  }

  async incrementWebsiteUsage(
    sessionId: string,
    domain: string,
    lastTitle: string | null,
    addSeconds: number,
    nowIso: string
  ) {
    const list = this.webUsage.get(sessionId) ?? [];
    const existing = list.find((w) => w.domain === domain);
    if (existing) {
      existing.total_seconds += addSeconds;
      existing.last_title = lastTitle;
      existing.last_visited_at = nowIso;
    } else {
      list.push({ domain, last_title: lastTitle, total_seconds: addSeconds, last_visited_at: nowIso });
    }
    this.webUsage.set(sessionId, list);
  }

  async updateComputerLiveSnapshot(input: {
    computerId: string;
    status: ComputerStatus;
    activeApp: string | null;
    activeWindowTitle: string | null;
    activeDomain: string | null;
    runningApps: string[];
    lastActivityAt: string | null;
    heartbeatAt: string;
  }) {
    const pc = this.computers.find((c) => c.id === input.computerId);
    if (pc) {
      pc.status = input.status;
      pc.active_app = input.activeApp;
      pc.active_window_title = input.activeWindowTitle;
      pc.active_domain = input.activeDomain;
      pc.running_apps = input.runningApps;
      pc.last_activity_at = input.lastActivityAt;
      pc.last_heartbeat_at = input.heartbeatAt;
    }
  }

  async listAllComputersWithActiveSessions() {
    return this.computers.map((pc) => {
      const s = this.sessions.find((item) => item.computer_id === pc.id && item.status === 'active');
      return {
        ...pc,
        active_session: s
          ? {
              id: s.id,
              student_id: s.student_id,
              student_name: s.student_name,
              roll_no: s.roll_no,
              batch_name: s.batch_name,
              login_time: s.login_time,
            }
          : null,
      };
    });
  }

  async listUsageBySessionIds(sessionIds: string[]) {
    const appsBySession = new Map<string, AppUsageEntry[]>();
    const websitesBySession = new Map<string, WebsiteUsageEntry[]>();
    for (const sid of sessionIds) {
      appsBySession.set(sid, this.appUsage.get(sid) ?? []);
      websitesBySession.set(sid, this.webUsage.get(sid) ?? []);
    }
    return { appsBySession, websitesBySession };
  }

  async closeComputerActiveSession(computerId: string, reason: LogoutReason) {
    const s = this.sessions.find((item) => item.computer_id === computerId && item.status === 'active');
    if (!s) return null;
    s.status = 'closed';
    s.logout_reason = reason;
    return { session_id: s.id, student_id: s.student_id };
  }

  async markComputerStatusOfflineOrLocked(computerId: string, status: ComputerStatus) {
    const pc = this.computers.find((c) => c.id === computerId);
    if (pc) {
      pc.status = status;
      pc.active_app = null;
      pc.active_domain = null;
      pc.running_apps = [];
    }
  }

  async findClosedSessionSuspensionInfo(sessionId: string, computerId: string) {
    const s = this.sessions.find((item) => item.id === sessionId && item.computer_id === computerId);
    if (!s || s.logout_reason !== 'suspended') return null;
    return {
      logout_reason: 'suspended' as const,
      suspension: {
        student_name: s.student_name,
        roll_no: s.roll_no,
        is_suspended_indefinitely: true,
        suspended_until: null,
        suspension_reason: 'Misuse during lab session',
      },
    };
  }

  async writeAuditLog() {}
}

describe('Feature 4: Live Computer Monitoring', () => {
  it('normalizes URLs/domains safely and strips query parameters', () => {
    expect(normalizeDomain('https://www.github.com/user/repo?token=secret')).toBe('github.com');
    expect(normalizeDomain('docs.python.org/3/')).toBe('docs.python.org');
    expect(normalizeDomain('not a domain')).toBeNull();
  });

  it('accumulates app and website deltas and marks PC offline after 90s without heartbeat', async () => {
    const repo = new InMemoryMonitoringRepo();
    const t0 = new Date('2026-12-08T10:00:00Z');
    repo.computers.push({
      id: 'pc-1',
      pc_name: 'LAB-PC-01',
      status: 'online',
      last_heartbeat_at: t0.toISOString(),
      last_activity_at: t0.toISOString(),
      active_app: null,
      active_window_title: null,
      active_domain: null,
      running_apps: [],
    });
    repo.sessions.push({
      id: 'sess-1',
      student_id: 'stu-1',
      computer_id: 'pc-1',
      student_name: 'Aarav Sharma',
      roll_no: 'CS01',
      batch_name: 'CS-2026-A',
      login_time: t0.toISOString(),
      status: 'active',
    });

    await recordSessionTelemetry(
      repo,
      'pc-1',
      {
        session_id: 'sess-1',
        active_app: 'Google Chrome',
        active_window_title: 'GitHub',
        active_domain: 'https://www.github.com/trending?foo=bar',
        running_apps: ['Google Chrome', 'Visual Studio Code'],
        app_deltas: [
          { app_name: 'Google Chrome', seconds: 8 },
          { app_name: 'Visual Studio Code', seconds: 2 },
        ],
        website_deltas: [{ domain: 'https://github.com/trending', title: 'GitHub', seconds: 8 }],
        last_activity_at: t0.toISOString(),
      },
      t0
    );

    const liveAt30s = await listComputersLive(repo, new Date(t0.getTime() + 30_000));
    expect(liveAt30s[0].effective_status).toBe('online');
    expect(liveAt30s[0].active_domain).toBe('github.com');
    expect(liveAt30s[0].active_session?.app_usage[0].total_seconds).toBe(8);

    // At +100s without heartbeat -> auto offline & stale session provisionally closed as disconnect
    const liveAt100s = await listComputersLive(repo, new Date(t0.getTime() + 100_000));
    expect(liveAt100s[0].effective_status).toBe('offline');
    expect(repo.sessions[0].status).toBe('closed');
    expect(repo.sessions[0].logout_reason).toBe('disconnect');
  });

  it('force-logs out an active PC and returns force_logout to subsequent telemetry', async () => {
    const repo = new InMemoryMonitoringRepo();
    const t0 = new Date('2026-12-08T10:00:00Z');
    repo.computers.push({
      id: 'pc-1',
      pc_name: 'LAB-PC-01',
      status: 'online',
      last_heartbeat_at: t0.toISOString(),
      last_activity_at: t0.toISOString(),
      active_app: 'VS Code',
      active_window_title: null,
      active_domain: null,
      running_apps: ['VS Code'],
    });
    repo.sessions.push({
      id: 'sess-1',
      student_id: 'stu-1',
      computer_id: 'pc-1',
      student_name: 'Aarav',
      roll_no: 'CS01',
      batch_name: 'Batch A',
      login_time: t0.toISOString(),
      status: 'active',
    });

    await forceLogoutComputer(repo, 'pc-1', t0);
    expect(repo.sessions[0].status).toBe('closed');
    expect(repo.sessions[0].logout_reason).toBe('forced');

    const res = await recordSessionTelemetry(
      repo,
      'pc-1',
      {
        session_id: 'sess-1',
        active_app: 'VS Code',
        active_window_title: null,
        active_domain: null,
        running_apps: [],
        app_deltas: [],
        website_deltas: [],
        last_activity_at: t0.toISOString(),
      },
      t0
    );
    expect(res.force_logout).toBe(true);
  });

  it('includes suspension details on telemetry when an active session was closed due to live suspension', async () => {
    const repo = new InMemoryMonitoringRepo();
    const t0 = new Date('2026-12-08T10:00:00Z');
    repo.sessions.push({
      id: 'sess-susp',
      student_id: 'stu-9',
      computer_id: 'pc-3',
      student_name: 'Ameen',
      roll_no: '9',
      batch_name: 'B19',
      login_time: t0.toISOString(),
      status: 'closed',
      logout_reason: 'suspended',
    });

    const res = await recordSessionTelemetry(
      repo,
      'pc-3',
      {
        session_id: 'sess-susp',
        active_app: 'Chrome',
        active_window_title: null,
        active_domain: null,
        running_apps: [],
        app_deltas: [],
        website_deltas: [],
        last_activity_at: t0.toISOString(),
      },
      t0
    );

    expect(res.force_logout).toBe(true);
    expect(res.logout_reason).toBe('suspended');
    expect(res.suspension?.student_name).toBe('Ameen');
    expect(res.suspension?.suspension_reason).toBe('Misuse during lab session');
  });

  it('captures live cleaned video title and infers youtube.com even when active_domain is null in fullscreen', async () => {
    const repo = new InMemoryMonitoringRepo();
    const t0 = new Date('2026-12-12T10:00:00Z');
    repo.computers.push({
      id: 'pc-5',
      pc_name: 'PC-05',
      status: 'online',
      last_heartbeat_at: t0.toISOString(),
      last_activity_at: t0.toISOString(),
      active_app: null,
      active_window_title: null,
      active_domain: null,
      running_apps: [],
    });
    repo.sessions.push({
      id: 'sess-yt',
      student_id: 'stu-1',
      computer_id: 'pc-5',
      student_name: 'Riya',
      roll_no: '12',
      batch_name: 'B19',
      login_time: t0.toISOString(),
      status: 'active',
    });

    await recordSessionTelemetry(
      repo,
      'pc-5',
      {
        session_id: 'sess-yt',
        active_app: 'Google Chrome',
        active_window_title: 'Node.js Crash Course - YouTube - Google Chrome',
        active_domain: null,
        running_apps: ['Google Chrome'],
        app_deltas: [{ app_name: 'Google Chrome', seconds: 10 }],
        website_deltas: [],
        last_activity_at: t0.toISOString(),
      },
      t0
    );

    expect(repo.computers[0].active_window_title).toBe('Node.js Crash Course - YouTube');
    expect(repo.computers[0].active_domain).toBe('youtube.com');
    const webRows = repo.webUsage.get('sess-yt') ?? [];
    expect(webRows).toHaveLength(1);
    expect(webRows[0].domain).toBe('youtube.com');
    expect(webRows[0].last_title).toBe('Node.js Crash Course - YouTube');
  });
});
