import { handleAdminRequest } from '@/lib/adminHttp';
import { pruneExpiredSessions } from '@/lib/excelReportService';
import { SupabaseExcelReportRepository } from '@/lib/supabaseExcelReportRepo';

export async function POST() {
  return handleAdminRequest(async () => {
    const repo = new SupabaseExcelReportRepository();
    return pruneExpiredSessions(repo);
  });
}
