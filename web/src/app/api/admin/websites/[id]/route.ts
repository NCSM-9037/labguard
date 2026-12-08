import { handleAdminRequest } from '@/lib/adminHttp';
import { SupabaseWebsiteRepository } from '@/lib/supabaseWebsiteRepo';
import { removeBlockedWebsite } from '@/lib/websiteBlockService';

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  return handleAdminRequest(async () => {
    const { id } = await context.params;
    const repo = new SupabaseWebsiteRepository();
    const removed = await removeBlockedWebsite(repo, id);
    return { rule: removed };
  });
}
