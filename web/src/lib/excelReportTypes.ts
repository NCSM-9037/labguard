import type { LogoutReason } from './kioskTypes';

export type BackupType = 'manual_download' | 'google_drive' | 'monthly_cron';
export type BackupStatus = 'success' | 'failed';

export interface BackupLogRecord {
  id: string;
  backup_type: BackupType;
  period_from: string;
  period_to: string;
  file_name: string;
  status: BackupStatus;
  drive_file_url: string | null;
  session_count: number;
  error_message: string | null;
  created_at: string;
}

export interface ExportSessionDetailRow {
  id: string;
  student_id: string;
  student_name: string;
  roll_no: string;
  batch_name: string;
  pc_name: string;
  login_time: string;
  logout_time: string | null;
  last_seen_at: string;
  status: 'active' | 'closed';
  logout_reason: LogoutReason | null;
  top_apps: string;
  top_websites: string;
}

export interface ExportAuditRow {
  created_at: string;
  actor_type: string;
  actor_id: string;
  action: string;
  details_json: string;
}

export interface ExportStudentSummaryRow {
  student_id: string;
  roll_no: string;
  full_name: string;
  batch_name: string;
  session_count: number;
  total_seconds: number;
  normal_logouts: number;
  abnormal_logouts: number;
  last_login: string | null;
}

export interface ExcelReportDataset {
  from: string;
  to: string;
  batch_name: string | null;
  sessions: ExportSessionDetailRow[];
  student_summaries: ExportStudentSummaryRow[];
  top_apps: Array<{ app_name: string; total_seconds: number }>;
  top_websites: Array<{ domain: string; total_seconds: number }>;
  audits: ExportAuditRow[];
}

export interface ExcelReportRepository {
  loadDataset(input: {
    fromIso: string;
    toIso: string;
    fromYmd: string;
    toYmd: string;
    batchId?: string;
  }): Promise<ExcelReportDataset>;
  listBackupLogs(limit?: number): Promise<BackupLogRecord[]>;
  listBatches(): Promise<Array<{ id: string; name: string }>>;
  recordBackupLog(input: {
    backup_type: BackupType;
    period_from: string;
    period_to: string;
    file_name: string;
    status: BackupStatus;
    drive_file_url: string | null;
    session_count: number;
    error_message: string | null;
    nowIso: string;
  }): Promise<BackupLogRecord>;
  countSessionsOlderThan(cutoffIso: string): Promise<number>;
  deleteClosedSessionsOlderThan(cutoffIso: string): Promise<number>;
  writeAuditLog(
    actorType: 'admin' | 'student' | 'computer' | 'system',
    actorId: string,
    action: string,
    details: Record<string, unknown>
  ): Promise<void>;
}
