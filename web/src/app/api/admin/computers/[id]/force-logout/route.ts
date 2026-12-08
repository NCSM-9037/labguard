import { handleAdminRequest } from '@/lib/adminHttp';
import { forceLogoutComputer } from '@/lib/monitoringService';
import { SupabaseMonitoringRepository } from '@/lib/supabaseMonitoringRepo';

export async function POST(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  return handleAdminRequest(async () => {
    const { id } = await context.params;
    const repo = new SupabaseMonitoringRepository();
    return forceLogoutComputer(repo, id);
  });
}
