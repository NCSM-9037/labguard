import type { LogoutReason } from './kioskTypes';
import type { AppUsageEntry, WebsiteUsageEntry } from './monitoringTypes';

export interface SessionHistoryItem {
  id: string;
  student_id: string;
  student_name: string;
  student_roll_no: string;
  batch_id: string;
  batch_name: string;
  computer_id: string;
  pc_name: string;
  login_time: string;
  logout_time: string | null;
  last_seen_at: string;
  duration_seconds: number;
  status: 'active' | 'closed';
  logout_reason: LogoutReason | null;
}

export interface SessionHistoryFilters {
  q?: string;
  batch_id?: string;
  computer_id?: string;
  reason?: string;
  from?: string;
  to?: string;
  page: number;
  page_size: number;
}

export interface SessionHistoryDetail {
  session: SessionHistoryItem;
  app_usage: AppUsageEntry[];
  website_usage: WebsiteUsageEntry[];
}

export interface SessionHistoryRepository {
  querySessions(filters: SessionHistoryFilters): Promise<{
    items: SessionHistoryItem[];
    total: number;
    batches: Array<{ id: string; name: string }>;
    computers: Array<{ id: string; pc_name: string }>;
  }>;
  getSessionDetail(sessionId: string): Promise<SessionHistoryDetail | null>;
  recoverSessionAsUnexpectedShutdown(
    sessionId: string,
    computerId: string,
    nowIso: string
  ): Promise<{ id: string; student_id: string } | null>;
  writeAuditLog(
    actorType: 'admin' | 'student' | 'computer' | 'system',
    actorId: string,
    action: string,
    details: Record<string, unknown>
  ): Promise<void>;
}
