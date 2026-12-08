import { handleAdminRequest } from '@/lib/adminHttp';
import { RETENTION_DAYS } from '@/lib/excelReportService';
import { SupabaseExcelReportRepository } from '@/lib/supabaseExcelReportRepo';

export async function GET() {
  return handleAdminRequest(async () => {
    const repo = new SupabaseExcelReportRepository();
    const cutoffIso = new Date(Date.now() - RETENTION_DAYS * 86_400_000).toISOString();

    const [logs, batches, prunableCount] = await Promise.all([
      repo.listBackupLogs(30),
      repo.listBatches(),
      repo.countSessionsOlderThan(cutoffIso),
    ]);

    return {
      gdrive_configured: Boolean(process.env.GDRIVE_BACKUP_WEBHOOK_URL?.trim()),
      retention_days: RETENTION_DAYS,
      prunable_sessions_count: prunableCount,
      logs,
      batches,
    };
  });
}
