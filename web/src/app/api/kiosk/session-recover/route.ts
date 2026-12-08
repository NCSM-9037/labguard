import { z } from 'zod';
import { handleKioskRequest } from '@/lib/kioskHttp';
import { recoverUnexpectedShutdownSession } from '@/lib/sessionHistoryService';
import { SupabaseSessionHistoryRepository } from '@/lib/supabaseSessionHistoryRepo';

const recoverSchema = z.object({
  session_id: z.string().uuid(),
});

export async function POST(request: Request) {
  return handleKioskRequest(request, async ({ computer }) => {
    const body = recoverSchema.parse(await request.json());
    const repo = new SupabaseSessionHistoryRepository();
    return recoverUnexpectedShutdownSession(repo, computer.id, body.session_id);
  });
}
