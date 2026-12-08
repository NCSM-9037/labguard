import { z } from 'zod';
import { handleAdminRequest } from '@/lib/adminHttp';
import {
  MAX_PERMISSION_MINUTES,
  MIN_PERMISSION_MINUTES,
  decidePermissionRequest,
} from '@/lib/permissionService';
import { SupabasePermissionRepository } from '@/lib/supabasePermissionRepo';

const decideSchema = z.object({
  decision: z.enum(['approved', 'rejected']),
  duration_minutes: z
    .number()
    .int()
    .min(MIN_PERMISSION_MINUTES)
    .max(MAX_PERMISSION_MINUTES)
    .default(10),
  admin_note: z.string().max(240).nullable().optional(),
});

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  return handleAdminRequest(async () => {
    const { id } = await context.params;
    const body = decideSchema.parse(await request.json());
    const repo = new SupabasePermissionRepository();
    const updated = await decidePermissionRequest(
      repo,
      id,
      body.decision,
      body.duration_minutes,
      body.admin_note ?? null
    );
    return { item: updated };
  });
}
