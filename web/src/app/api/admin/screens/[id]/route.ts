import { handleAdminRequest } from '@/lib/adminHttp';
import { pollAdminScreenView } from '@/lib/screenStreamService';
import { SupabaseScreenStreamRepository } from '@/lib/supabaseScreenStreamRepo';

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  return handleAdminRequest(async () => {
    const { id } = await context.params;
    const repo = new SupabaseScreenStreamRepository();
    const session = await pollAdminScreenView(repo, id);
    return { session };
  });
}
