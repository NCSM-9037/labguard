import { getSupabaseAdmin } from './supabaseAdmin';
import { queryClosedSessionSuspensionInfo } from './supabaseKioskRepo';
import { decodeTitleHistory, mergeWatchedTitle } from './titleHistory';
import type { ClosedSessionSuspensionInfo, ComputerStatus, LogoutReason } from './kioskTypes';
import type {
  AppUsageEntry,
  MonitoringRepository,
  WebsiteUsageEntry,
} from './monitoringTypes';

export class SupabaseMonitoringRepository implements MonitoringRepository {
  private get db() {
    return getSupabaseAdmin();
  }

  async findActiveSessionForTelemetry(sessionId: string, computerId: string) {
    const { data, error } = await this.db
      .from('sessions')
      .select('id, student_id, computer_id')
      .eq('id', sessionId)
      .eq('computer_id', computerId)
      .eq('status', 'active')
      .maybeSingle();

    if (error) throw new Error(error.message);
    return data as { id: string; student_id: string; computer_id: string } | null;
  }

  async incrementAppUsage(
    sessionId: string,
    appName: string,
    addSeconds: number,
    nowIso: string
  ): Promise<void> {
    const { data: existing, error: selErr } = await this.db
      .from('session_app_usage')
      .select('id, total_seconds')
      .eq('session_id', sessionId)
      .eq('app_name', appName)
      .maybeSingle();

    if (selErr) throw new Error(selErr.message);

    if (existing) {
      const { error } = await this.db
        .from('session_app_usage')
        .update({
          total_seconds: (existing.total_seconds as number) + addSeconds,
          last_used_at: nowIso,
        })
        .eq('id', existing.id);
      if (error) throw new Error(error.message);
    } else {
      const { error } = await this.db.from('session_app_usage').insert({
        session_id: sessionId,
        app_name: appName,
        total_seconds: addSeconds,
        last_used_at: nowIso,
      });
      if (error) throw new Error(error.message);
    }
  }

  async incrementWebsiteUsage(
    sessionId: string,
    domain: string,
    lastTitle: string | null,
    addSeconds: number,
    nowIso: string
  ): Promise<void> {
    const { data: existing, error: selErr } = await this.db
      .from('session_website_usage')
      .select('id, total_seconds, last_title')
      .eq('session_id', sessionId)
      .eq('domain', domain)
      .maybeSingle();

    if (selErr) throw new Error(selErr.message);

    if (existing) {
      const mergedLastTitle = mergeWatchedTitle(
        existing.last_title as string | null,
        lastTitle,
        addSeconds,
        nowIso
      );
      const { error } = await this.db
        .from('session_website_usage')
        .update({
          total_seconds: (existing.total_seconds as number) + addSeconds,
          last_title: mergedLastTitle,
          last_visited_at: nowIso,
        })
        .eq('id', existing.id);
      if (error) throw new Error(error.message);
    } else {
      const mergedLastTitle = mergeWatchedTitle(null, lastTitle, addSeconds, nowIso);
      const { error } = await this.db.from('session_website_usage').insert({
        session_id: sessionId,
        domain,
        last_title: mergedLastTitle,
        total_seconds: addSeconds,
        last_visited_at: nowIso,
      });
      if (error) throw new Error(error.message);
    }
  }

  async updateComputerLiveSnapshot(input: {
    computerId: string;
    sessionId: string | null;
    status: ComputerStatus;
    activeApp: string | null;
    activeWindowTitle: string | null;
    activeDomain: string | null;
    runningApps: string[];
    lastActivityAt: string | null;
    heartbeatAt: string;
  }): Promise<void> {
    const { error } = await this.db
      .from('computers')
      .update({
        active_session_id: input.sessionId,
        status: input.status,
        active_app: input.activeApp,
        active_window_title: input.activeWindowTitle,
        active_domain: input.activeDomain,
        running_apps: input.runningApps,
        last_activity_at: input.lastActivityAt,
        last_heartbeat_at: input.heartbeatAt,
      })
      .eq('id', input.computerId);

    if (error) throw new Error(error.message);
  }

  async listAllComputersWithActiveSessions() {
    const [pcsRes, sessionsRes] = await Promise.all([
      this.db
        .from('computers')
        .select(
          'id, pc_name, status, last_heartbeat_at, last_activity_at, active_app, active_window_title, active_domain, running_apps'
        )
        .order('pc_name', { ascending: true }),
      this.db
        .from('sessions')
        .select('id, student_id, computer_id, login_time, students(full_name, roll_no, batches(name))')
        .eq('status', 'active'),
    ]);

    if (pcsRes.error) throw new Error(pcsRes.error.message);
    if (sessionsRes.error) throw new Error(sessionsRes.error.message);

    const sessionByComputer = new Map<
      string,
      {
        id: string;
        student_id: string;
        student_name: string;
        roll_no: string;
        batch_name: string;
        login_time: string;
      }
    >();

    for (const row of sessionsRes.data ?? []) {
      const r = row as Record<string, unknown>;
      const stu = r.students as {
        full_name?: string;
        roll_no?: string;
        batches?: { name?: string } | null;
      } | null;

      sessionByComputer.set(r.computer_id as string, {
        id: r.id as string,
        student_id: r.student_id as string,
        student_name: stu?.full_name ?? 'Unknown Student',
        roll_no: stu?.roll_no ?? '-',
        batch_name: stu?.batches?.name ?? '-',
        login_time: r.login_time as string,
      });
    }

    return (pcsRes.data ?? []).map((pc: Record<string, unknown>) => ({
      id: pc.id as string,
      pc_name: pc.pc_name as string,
      status: pc.status as ComputerStatus,
      last_heartbeat_at: (pc.last_heartbeat_at as string | null) ?? null,
      last_activity_at: (pc.last_activity_at as string | null) ?? null,
      active_app: (pc.active_app as string | null) ?? null,
      active_window_title: (pc.active_window_title as string | null) ?? null,
      active_domain: (pc.active_domain as string | null) ?? null,
      running_apps: Array.isArray(pc.running_apps) ? (pc.running_apps as string[]) : [],
      active_session: sessionByComputer.get(pc.id as string) ?? null,
    }));
  }

  async listUsageBySessionIds(sessionIds: string[]) {
    const appsBySession = new Map<string, AppUsageEntry[]>();
    const websitesBySession = new Map<string, WebsiteUsageEntry[]>();
    if (sessionIds.length === 0) return { appsBySession, websitesBySession };

    const [appsRes, webRes] = await Promise.all([
      this.db
        .from('session_app_usage')
        .select('session_id, app_name, total_seconds, last_used_at')
        .in('session_id', sessionIds)
        .order('total_seconds', { ascending: false }),
      this.db
        .from('session_website_usage')
        .select('session_id, domain, last_title, total_seconds, last_visited_at')
        .in('session_id', sessionIds)
        .order('total_seconds', { ascending: false }),
    ]);

    if (appsRes.error) throw new Error(appsRes.error.message);
    if (webRes.error) throw new Error(webRes.error.message);

    for (const row of appsRes.data ?? []) {
      const sid = row.session_id as string;
      const list = appsBySession.get(sid) ?? [];
      list.push({
        app_name: row.app_name as string,
        total_seconds: row.total_seconds as number,
        last_used_at: row.last_used_at as string,
      });
      appsBySession.set(sid, list);
    }

    for (const row of webRes.data ?? []) {
      const sid = row.session_id as string;
      const totalSeconds = row.total_seconds as number;
      const lastVisitedAt = row.last_visited_at as string;
      const decoded = decodeTitleHistory(
        row.last_title as string | null,
        totalSeconds,
        lastVisitedAt
      );
      const list = websitesBySession.get(sid) ?? [];
      list.push({
        domain: row.domain as string,
        last_title: decoded.latestTitle,
        watched_titles: decoded.watchedTitles,
        total_seconds: totalSeconds,
        last_visited_at: lastVisitedAt,
      });
      websitesBySession.set(sid, list);
    }

    return { appsBySession, websitesBySession };
  }

  async closeComputerActiveSession(
    computerId: string,
    reason: LogoutReason,
    nowIso: string
  ) {
    const { data, error } = await this.db
      .from('sessions')
      .update({
        status: 'closed',
        logout_time: nowIso,
        last_seen_at: nowIso,
        logout_reason: reason,
      })
      .eq('computer_id', computerId)
      .eq('status', 'active')
      .select('id, student_id')
      .maybeSingle();

    if (error) throw new Error(error.message);
    return data ? { session_id: data.id as string, student_id: data.student_id as string } : null;
  }

  async findClosedSessionSuspensionInfo(
    sessionId: string,
    computerId: string
  ): Promise<ClosedSessionSuspensionInfo | null> {
    return queryClosedSessionSuspensionInfo(this.db, sessionId, computerId);
  }

  async markComputerStatusOfflineOrLocked(computerId: string, status: ComputerStatus) {
    const { error } = await this.db
      .from('computers')
      .update({
        status,
        active_session_id: null,
        active_app: null,
        active_window_title: null,
        active_domain: null,
        running_apps: [],
      })
      .eq('id', computerId);

    if (error) throw new Error(error.message);
  }

  async writeAuditLog(
    actorType: 'admin' | 'student' | 'computer' | 'system',
    actorId: string,
    action: string,
    details: Record<string, unknown>
  ) {
    const { error } = await this.db.from('audit_logs').insert({
      actor_type: actorType,
      actor_id: actorId,
      action,
      details,
    });
    if (error) throw new Error(error.message);
  }
}
