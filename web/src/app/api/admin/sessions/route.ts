import { handleAdminRequest } from '@/lib/adminHttp';
import { getSessionHistoryPage } from '@/lib/sessionHistoryService';
import { SupabaseSessionHistoryRepository } from '@/lib/supabaseSessionHistoryRepo';

export async function GET(request: Request) {
  return handleAdminRequest(async () => {
    const url = new URL(request.url);
    const repo = new SupabaseSessionHistoryRepository();
    return getSessionHistoryPage(repo, {
      q: url.searchParams.get('q') ?? undefined,
      batch_id: url.searchParams.get('batch_id') ?? undefined,
      computer_id: url.searchParams.get('computer_id') ?? undefined,
      reason: url.searchParams.get('reason') ?? undefined,
      from: url.searchParams.get('from') ?? undefined,
      to: url.searchParams.get('to') ?? undefined,
      page: Number(url.searchParams.get('page') ?? 1),
      page_size: Number(url.searchParams.get('page_size') ?? 25),
    });
  });
}
