import { handleAdminRequest } from '@/lib/adminHttp';
import { stopScreenView } from '@/lib/screenStreamService';
import { SupabaseScreenStreamRepository } from '@/lib/supabaseScreenStreamRepo';

export async function POST(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  return handleAdminRequest(async () => {
    const { id } = await context.params;
    const repo = new SupabaseScreenStreamRepository();
    const session = await stopScreenView(repo, id);
    return { session };
  });
}
