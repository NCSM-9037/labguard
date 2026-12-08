import { z } from 'zod';
import { handleKioskRequest } from '@/lib/kioskHttp';
import { getSessionPermissionStatus } from '@/lib/permissionService';
import { SupabasePermissionRepository } from '@/lib/supabasePermissionRepo';

const querySchema = z.object({
  session_id: z.string().uuid('Invalid session ID.'),
});

export async function GET(request: Request) {
  return handleKioskRequest(request, async ({ computer }) => {
    const url = new URL(request.url);
    const { session_id } = querySchema.parse({
      session_id: url.searchParams.get('session_id'),
    });
    const permRepo = new SupabasePermissionRepository();
    return getSessionPermissionStatus(permRepo, computer.id, session_id);
  });
}
