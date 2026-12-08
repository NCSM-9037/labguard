import { handleAdminRequest } from '@/lib/adminHttp';
import { getSessionHistoryDetailOrThrow } from '@/lib/sessionHistoryService';
import { SupabaseSessionHistoryRepository } from '@/lib/supabaseSessionHistoryRepo';

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  return handleAdminRequest(async () => {
    const { id } = await context.params;
    const repo = new SupabaseSessionHistoryRepository();
    return getSessionHistoryDetailOrThrow(repo, id);
  });
}
