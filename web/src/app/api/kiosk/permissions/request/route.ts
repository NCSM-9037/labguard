import { z } from 'zod';
import { handleKioskRequest } from '@/lib/kioskHttp';
import { submitPermissionRequest } from '@/lib/permissionService';
import { SupabasePermissionRepository } from '@/lib/supabasePermissionRepo';

const requestSchema = z.object({
  session_id: z.string().uuid('Invalid session ID.'),
  resource_type: z.enum(['task_manager', 'settings', 'usb_storage', 'command_prompt']),
  reason: z.string().trim().min(3, 'Please provide a brief reason.').max(200),
});

export async function POST(request: Request) {
  return handleKioskRequest(request, async ({ computer }) => {
    const body = requestSchema.parse(await request.json());
    const permRepo = new SupabasePermissionRepository();
    const created = await submitPermissionRequest(
      permRepo,
      computer.id,
      body.session_id,
      body.resource_type,
      body.reason
    );
    return { request: created };
  });
}
