import { handleAdminRequest } from '@/lib/adminHttp';
import { queueForceShutdown } from '@/lib/forceShutdownService';
import { SupabaseForceShutdownRepository } from '@/lib/supabaseForceShutdownRepo';

export async function POST(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  return handleAdminRequest(async () => {
    const { id } = await context.params;
    const repo = new SupabaseForceShutdownRepository();
    return queueForceShutdown(repo, id);
  });
}
