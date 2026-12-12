import type { ClosedSessionSuspensionInfo, ComputerStatus, LogoutReason } from './kioskTypes';
import type { WatchedTitleEntry } from './titleHistory';

export type { WatchedTitleEntry };

export interface TelemetryDeltaInput {
  session_id: string;
  active_app: string | null;
  active_window_title: string | null;
  active_domain: string | null;
  running_apps: string[];
  app_deltas: Array<{ app_name: string; seconds: number }>;
  website_deltas: Array<{ domain: string; title?: string | null; seconds: number }>;
  last_activity_at: string;
}

export interface AppUsageEntry {
  app_name: string;
  total_seconds: number;
  last_used_at: string;
}

export interface WebsiteUsageEntry {
  domain: string;
  last_title: string | null;
  watched_titles?: WatchedTitleEntry[];
  total_seconds: number;
  last_visited_at: string;
}

export interface ComputerLiveView {
  id: string;
  pc_name: string;
  effective_status: ComputerStatus;
  last_heartbeat_at: string | null;
  last_activity_at: string | null;
  active_app: string | null;
  active_window_title: string | null;
  active_domain: string | null;
  running_apps: string[];
  active_session: {
    id: string;
    student_id: string;
    student_name: string;
    roll_no: string;
    batch_name: string;
    login_time: string;
    app_usage: AppUsageEntry[];
    website_usage: WebsiteUsageEntry[];
  } | null;
}

export interface MonitoringRepository {
  findActiveSessionForTelemetry(sessionId: string, computerId: string): Promise<{
    id: string;
    student_id: string;
    computer_id: string;
  } | null>;
  incrementAppUsage(sessionId: string, appName: string, addSeconds: number, nowIso: string): Promise<void>;
  incrementWebsiteUsage(
    sessionId: string,
    domain: string,
    lastTitle: string | null,
    addSeconds: number,
    nowIso: string
  ): Promise<void>;
  updateComputerLiveSnapshot(input: {
    computerId: string;
    sessionId: string | null;
    status: ComputerStatus;
    activeApp: string | null;
    activeWindowTitle: string | null;
    activeDomain: string | null;
    runningApps: string[];
    lastActivityAt: string | null;
    heartbeatAt: string;
  }): Promise<void>;
  listAllComputersWithActiveSessions(): Promise<
    Array<{
      id: string;
      pc_name: string;
      status: ComputerStatus;
      last_heartbeat_at: string | null;
      last_activity_at: string | null;
      active_app: string | null;
      active_window_title: string | null;
      active_domain: string | null;
      running_apps: string[];
      active_session: {
        id: string;
        student_id: string;
        student_name: string;
        roll_no: string;
        batch_name: string;
        login_time: string;
      } | null;
    }>
  >;
  listUsageBySessionIds(sessionIds: string[]): Promise<{
    appsBySession: Map<string, AppUsageEntry[]>;
    websitesBySession: Map<string, WebsiteUsageEntry[]>;
  }>;
  closeComputerActiveSession(
    computerId: string,
    reason: LogoutReason,
    nowIso: string
  ): Promise<{ session_id: string; student_id: string } | null>;
  findClosedSessionSuspensionInfo?(
    sessionId: string,
    computerId: string
  ): Promise<ClosedSessionSuspensionInfo | null>;
  markComputerStatusOfflineOrLocked(computerId: string, status: ComputerStatus): Promise<void>;
  writeAuditLog(
    actorType: 'admin' | 'student' | 'computer' | 'system',
    actorId: string,
    action: string,
    details: Record<string, unknown>
  ): Promise<void>;
}
