import { z } from 'zod';
import { handleAdminRequest } from '@/lib/adminHttp';
import { suspendStudentAccount } from '@/lib/studentSuspensionService';
import { SupabaseStudentRepository } from '@/lib/supabaseStudentRepo';

const suspendSchema = z.object({
  mode: z.enum(['duration', 'indefinite']),
  duration_minutes: z.number().int().min(1).max(525600).optional(),
  suspended_until: z.string().datetime({ offset: true }).optional(),
  reason: z.string().max(250).nullable().optional(),
});

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  return handleAdminRequest(async () => {
    const { id } = await context.params;
    const body = suspendSchema.parse(await request.json());
    const repo = new SupabaseStudentRepository();
    return suspendStudentAccount(repo, id, body);
  });
}
