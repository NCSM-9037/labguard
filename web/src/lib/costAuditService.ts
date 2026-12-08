import { RETENTION_DAYS } from './excelReportService';
import { SCREEN_HEARTBEAT_STALE_MS } from './screenStreamService';

export interface CostAuditTableCounts {
  computers: number;
  students: number;
  sessions: number;
  session_app_usage: number;
  session_website_usage: number;
  audit_logs: number;
  backup_logs: number;
  screen_view_sessions: number;
}

export interface CostAuditRepository {
  closeStaleScreenSessions(cutoffIso: string, nowIso: string): Promise<number>;
  getTableCounts(): Promise<CostAuditTableCounts>;
  countPrunableSessions(cutoffIso: string): Promise<number>;
}

export async function buildZeroCostAuditReport(
  repo: CostAuditRepository,
  now: Date = new Date()
) {
  const nowIso = now.toISOString();
  const staleCutoff = new Date(now.getTime() - SCREEN_HEARTBEAT_STALE_MS).toISOString();
  const retentionCutoff = new Date(now.getTime() - RETENTION_DAYS * 86_400_000).toISOString();

  const [staleStreamsCleaned, tableCounts, prunableSessionsCount] = await Promise.all([
    repo.closeStaleScreenSessions(staleCutoff, nowIso),
    repo.getTableCounts(),
    repo.countPrunableSessions(retentionCutoff),
  ]);

  const totalRows = Object.values(tableCounts).reduce((acc, n) => acc + n, 0);

  return {
    monthly_cost_inr: 0,
    cloud_storage_bytes: 0,
    retention_days: RETENTION_DAYS,
    prunable_sessions_count: prunableSessionsCount,
    stale_streams_cleaned: staleStreamsCleaned,
    total_rows: totalRows,
    table_counts: tableCounts,
    stack: [
      { component: 'Admin Web & APIs', provider: 'Vercel Hobby Tier', cost: '₹0/mo' },
      { component: 'Database & Auth', provider: 'Supabase Free Tier (500 MB DB)', cost: '₹0/mo' },
      { component: 'Live Screen Stream', provider: 'P2P WebRTC + Public Google STUN', cost: '₹0/mo' },
      { component: 'Screenshots', provider: 'Direct Browser PNG Download (0 Cloud Storage)', cost: '₹0/mo' },
      { component: 'Excel & Drive Backup', provider: 'ExcelJS (MIT) + Google Apps Script', cost: '₹0/mo' },
      { component: 'Windows Kiosk Client', provider: '.NET 8 + WebView2 + SQLite', cost: '₹0/mo' },
    ],
  };
}
