import { handleAdminRequest } from '@/lib/adminHttp';
import { buildZeroCostAuditReport } from '@/lib/costAuditService';
import { SupabaseCostAuditRepository } from '@/lib/supabaseCostAuditRepo';

export async function GET() {
  return handleAdminRequest(async () => {
    const repo = new SupabaseCostAuditRepository();
    return buildZeroCostAuditReport(repo);
  });
}
