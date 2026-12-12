import type { LogoutReason } from './kioskTypes';
import type { WatchedContentFeedItem } from './titleHistory';

export interface AnalyticsSessionRow {
  id: string;
  student_id: string;
  computer_id: string;
  pc_name: string;
  login_time: string;
  logout_time: string | null;
  last_seen_at: string;
  status: 'active' | 'closed';
  logout_reason: LogoutReason | null;
}

export interface AnalyticsAppRow {
  session_id: string;
  app_name: string;
  total_seconds: number;
}

export interface AnalyticsWebsiteRow {
  session_id: string;
  domain: string;
  last_title: string | null;
  total_seconds: number;
  last_visited_at?: string;
}

export interface StudentLiveWatchingInfo {
  pc_name: string;
  active_app: string | null;
  active_window_title: string | null;
  active_domain: string | null;
}

export interface AnalyticsStudentSummary {
  id: string;
  roll_no: string;
  full_name: string;
  batch_id: string;
  batch_name: string;
}

export interface LeaderboardStudentItem {
  student_id: string;
  roll_no: string;
  full_name: string;
  batch_id: string;
  batch_name: string;
  session_count: number;
  total_seconds: number;
  avg_session_seconds: number;
  abnormal_logout_count: number;
  last_login_at: string | null;
}

export interface IndividualStudentReport {
  student: AnalyticsStudentSummary;
  from: string;
  to: string;
  kpis: {
    total_seconds: number;
    session_count: number;
    avg_session_seconds: number;
    top_app: string | null;
    top_website: string | null;
    abnormal_logout_count: number;
  };
  apps: Array<{ app_name: string; total_seconds: number; share_percent: number }>;
  websites: Array<{
    domain: string;
    last_title: string | null;
    total_seconds: number;
    share_percent: number;
  }>;
  watched_content: WatchedContentFeedItem[];
  live_watching: StudentLiveWatchingInfo | null;
  daily_minutes: Array<{ date: string; minutes: number; session_count: number }>;
  logout_reasons: Array<{ reason: string; count: number }>;
  recent_sessions: Array<{
    id: string;
    pc_name: string;
    login_time: string;
    logout_time: string | null;
    duration_seconds: number;
    status: 'active' | 'closed';
    logout_reason: LogoutReason | null;
  }>;
}

export interface StudentAnalyticsRepository {
  listFilterOptions(): Promise<{
    batches: Array<{ id: string; name: string }>;
    students: AnalyticsStudentSummary[];
  }>;
  listSessionsInRange(input: {
    fromIso: string;
    toIso: string;
    batchId?: string;
    studentId?: string;
  }): Promise<AnalyticsSessionRow[]>;
  listAppUsageForSessions(sessionIds: string[]): Promise<AnalyticsAppRow[]>;
  listWebsiteUsageForSessions(sessionIds: string[]): Promise<AnalyticsWebsiteRow[]>;
  findStudentLiveWatching?(studentId: string): Promise<StudentLiveWatchingInfo | null>;
}
