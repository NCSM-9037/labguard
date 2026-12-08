import { handleAdminRequest } from '@/lib/adminHttp';
import { getScreensOverview } from '@/lib/screenStreamService';
import { SupabaseScreenStreamRepository } from '@/lib/supabaseScreenStreamRepo';

export async function GET() {
  return handleAdminRequest(async () => {
    const repo = new SupabaseScreenStreamRepository();
    return getScreensOverview(repo);
  });
}
