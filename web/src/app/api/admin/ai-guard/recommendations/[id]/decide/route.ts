import { z } from 'zod';
import { handleAdminRequest } from '@/lib/adminHttp';
import { decideAiRecommendation } from '@/lib/aiGuardService';
import { SupabaseAiGuardRepository } from '@/lib/supabaseAiGuardRepo';
import { SupabaseStudentRepository } from '@/lib/supabaseStudentRepo';

const decideSchema = z.object({
  decision: z.enum(['approve', 'dismiss']),
  duration_unit: z.enum(['hours', 'days']).optional(),
  duration_value: z.number().int().min(1).max(365).optional(),
  reason: z.string().max(250).nullable().optional(),
});

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  return handleAdminRequest(async () => {
    const { id } = await context.params;
    const body = decideSchema.parse(await request.json());
    const repo = new SupabaseAiGuardRepository();
    const studentRepo = new SupabaseStudentRepository();
    const recommendation = await decideAiRecommendation(repo, studentRepo, id, body);
    return { ok: true, recommendation };
  });
}
