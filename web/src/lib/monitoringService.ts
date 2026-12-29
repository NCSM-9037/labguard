import { KioskServiceError } from './kioskService';
import type { ClosedSessionSuspensionInfo, LogoutReason } from './kioskTypes';
import { cleanContentTitle, inferDomainFromWindowTitle } from './titleHistory';
import type {
  ComputerLiveView,
  MonitoringRepository,
  TelemetryDeltaInput,
} from './monitoringTypes';

export const OFFLINE_HEARTBEAT_THRESHOLD_MS = 120_000;

/**
 * Normalizes a raw domain/URL string into a clean lowercase hostname without query/path.
 */
export function normalizeDomain(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const trimmed = raw.trim().toLowerCase();
  if (!trimmed) return null;

  try {
    const withScheme = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
    const url = new URL(withScheme);
    if (!url.hostname || url.hostname.includes(' ')) return null;
    return url.hostname.replace(/^www\./, '');
  } catch {
    return null;
  }
}

export async function recordSessionTelemetry(
  repo: MonitoringRepository,
  computerId: string,
  input: TelemetryDeltaInput,
  now: Date = new Date()
): Promise<{
  ok: true;
  force_logout: boolean;
  logout_reason?: LogoutReason;
  suspension?: ClosedSessionSuspensionInfo['suspension'];
}> {
  const nowIso = now.toISOString();
  const active = await repo.findActiveSessionForTelemetry(input.session_id, computerId);
  if (!active) {
    const closedInfo =
      (await repo.findClosedSessionSuspensionInfo?.(input.session_id, computerId)) ?? null;
    return {
      ok: true,
      force_logout: true,
      ...(closedInfo?.logout_reason === 'suspended'
        ? { logout_reason: 'suspended' as const, suspension: closedInfo.suspension }
        : {}),
    };
  }

  for (const app of input.app_deltas) {
    const name = app.app_name.trim().slice(0, 120);
    if (name && app.seconds > 0) {
      await repo.incrementAppUsage(active.id, name, Math.min(app.seconds, 300), nowIso);
    }
  }

  const activeTitle =
    cleanContentTitle(input.active_window_title) ??
    (input.active_window_title?.trim().slice(0, 200) || null);
  const resolvedActiveDomain =
    normalizeDomain(input.active_domain) ?? inferDomainFromWindowTitle(input.active_window_title);

  const recordedDomains = new Set<string>();
  const recordedPairs = new Set<string>();

  for (const site of input.website_deltas) {
    const cleanTitle =
      cleanContentTitle(site.title) ?? (site.title?.trim().slice(0, 160) || null);
    const domain = normalizeDomain(site.domain) ?? inferDomainFromWindowTitle(site.title);
    if (domain && site.seconds > 0) {
      recordedDomains.add(domain);
      if (cleanTitle) {
        recordedPairs.add(`${domain}|${cleanTitle.toLowerCase()}`);
      }
      await repo.incrementWebsiteUsage(
        active.id,
        domain,
        cleanTitle,
        Math.min(site.seconds, 300),
        nowIso
      );
    }
  }

  // Ensure the live active window title (including fullscreen YouTube where URL bar hides) is captured
  if (resolvedActiveDomain && activeTitle) {
    const pairKey = `${resolvedActiveDomain}|${activeTitle.toLowerCase()}`;
    if (!recordedPairs.has(pairKey)) {
      const addSeconds = recordedDomains.has(resolvedActiveDomain) ? 0 : 2;
      await repo.incrementWebsiteUsage(active.id, resolvedActiveDomain, activeTitle, addSeconds, nowIso);
    }
  }

  await repo.updateComputerLiveSnapshot({
    computerId,
    sessionId: active.id,
    status: 'online',
    activeApp: input.active_app?.trim().slice(0, 120) || null,
    activeWindowTitle: activeTitle,
    activeDomain: resolvedActiveDomain,
    runningApps: Array.from(new Set(input.running_apps.map((a) => a.trim()).filter(Boolean))).slice(0, 40),
    lastActivityAt: input.last_activity_at || nowIso,
    heartbeatAt: nowIso,
  });

  return { ok: true, force_logout: false };
}

export async function listComputersLive(
  repo: MonitoringRepository,
  now: Date = new Date()
): Promise<ComputerLiveView[]> {
  const rows = await repo.listAllComputersWithActiveSessions();
  const nowMs = now.getTime();
  const nowIso = now.toISOString();

  const activeSessionIds: string[] = [];
  const results: ComputerLiveView[] = [];

  for (const row of rows) {
    const hbMs = row.last_heartbeat_at ? Date.parse(row.last_heartbeat_at) : NaN;
    const isStale = Number.isNaN(hbMs) || nowMs - hbMs > OFFLINE_HEARTBEAT_THRESHOLD_MS;

    if (isStale) {
      if (row.active_session) {
        await repo.closeComputerActiveSession(row.id, 'disconnect', nowIso);
      }
      if (row.status !== 'offline') {
        await repo.markComputerStatusOfflineOrLocked(row.id, 'offline');
      }

      results.push({
        id: row.id,
        pc_name: row.pc_name,
        effective_status: 'offline',
        last_heartbeat_at: row.last_heartbeat_at,
        last_activity_at: row.last_activity_at,
        active_app: null,
        active_window_title: null,
        active_domain: null,
        running_apps: [],
        active_session: null,
      });
      continue;
    }

    const effectiveStatus = row.active_session ? 'online' : 'locked';
    if (row.active_session) {
      activeSessionIds.push(row.active_session.id);
    }

    results.push({
      id: row.id,
      pc_name: row.pc_name,
      effective_status: effectiveStatus,
      last_heartbeat_at: row.last_heartbeat_at,
      last_activity_at: row.last_activity_at,
      active_app: row.active_session ? row.active_app : null,
      active_window_title: row.active_session ? row.active_window_title : null,
      active_domain: row.active_session ? row.active_domain : null,
      running_apps: row.active_session ? row.running_apps : [],
      active_session: row.active_session
        ? {
            ...row.active_session,
            app_usage: [],
            website_usage: [],
          }
        : null,
    });
  }

  if (activeSessionIds.length > 0) {
    const { appsBySession, websitesBySession } = await repo.listUsageBySessionIds(activeSessionIds);
    for (const comp of results) {
      if (comp.active_session) {
        comp.active_session.app_usage = appsBySession.get(comp.active_session.id) ?? [];
        comp.active_session.website_usage = websitesBySession.get(comp.active_session.id) ?? [];
      }
    }
  }

  return results;
}

export async function forceLogoutComputer(
  repo: MonitoringRepository,
  computerId: string,
  now: Date = new Date()
): Promise<{ ok: true; closed_session_id: string | null }> {
  const nowIso = now.toISOString();
  const closed = await repo.closeComputerActiveSession(computerId, 'forced', nowIso);
  await repo.markComputerStatusOfflineOrLocked(computerId, 'locked');

  if (!closed) {
    throw new KioskServiceError(
      404,
      'NO_ACTIVE_SESSION',
      'No active student session on this computer.'
    );
  }

  await repo.writeAuditLog('admin', 'admin', 'force_logout', {
    computer_id: computerId,
    session_id: closed.session_id,
    student_id: closed.student_id,
  });

  return { ok: true, closed_session_id: closed.session_id };
}
