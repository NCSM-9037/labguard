import { handleKioskRequest } from '@/lib/kioskHttp';
import { SupabaseWebsiteRepository } from '@/lib/supabaseWebsiteRepo';
import { getComputerBlocklistPayload } from '@/lib/websiteBlockService';

export async function GET(request: Request) {
  return handleKioskRequest(request, async ({ computer }) => {
    const repo = new SupabaseWebsiteRepository();
    return getComputerBlocklistPayload(repo, computer.id);
  });
}
