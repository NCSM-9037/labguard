import { handleAdminRequest } from '@/lib/adminHttp';
import { listComputersLive } from '@/lib/monitoringService';
import { SupabaseMonitoringRepository } from '@/lib/supabaseMonitoringRepo';

export async function GET() {
  return handleAdminRequest(async () => {
    const repo = new SupabaseMonitoringRepository();
    const computers = await listComputersLive(repo);
    return { computers };
  });
}
