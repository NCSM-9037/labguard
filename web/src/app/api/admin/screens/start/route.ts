import { z } from 'zod';
import { handleAdminRequest } from '@/lib/adminHttp';
import { startScreenView } from '@/lib/screenStreamService';
import { SupabaseScreenStreamRepository } from '@/lib/supabaseScreenStreamRepo';

const startSchema = z.object({
  computer_id: z.string().uuid('Invalid computer ID.'),
});

export async function POST(request: Request) {
  return handleAdminRequest(async () => {
    const body = startSchema.parse(await request.json());
    const repo = new SupabaseScreenStreamRepository();
    const session = await startScreenView(repo, body.computer_id);
    return { session };
  });
}
