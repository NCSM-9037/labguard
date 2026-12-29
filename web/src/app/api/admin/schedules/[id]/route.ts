import { z } from 'zod';
import { handleAdminRequest } from '@/lib/adminHttp';
import { deleteSchedule, updateSchedule } from '@/lib/scheduleService';
import { clearSchedulesHashCache } from '@/lib/supabaseHotCache';
import { SupabaseScheduleRepository } from '@/lib/supabaseScheduleRepo';

const patchScheduleSchema = z.object({
  title: z.string().trim().min(1).max(120).optional(),
  scope: z.enum(['global', 'selected']).optional(),
  days_of_week: z.array(z.number().int().min(0).max(6)).min(1).optional(),
  start_time: z
    .string()
    .regex(/^([01]\d|2[0-3]):([0-5]\d)$/)
    .optional(),
  end_time: z
    .string()
    .regex(/^([01]\d|2[0-3]):([0-5]\d)$/)
    .optional(),
  timezone: z.string().max(80).optional(),
  is_paused: z.boolean().optional(),
  computer_ids: z.array(z.string().uuid()).optional(),
});

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  return handleAdminRequest(async () => {
    const { id } = await context.params;
    const body = patchScheduleSchema.parse(await request.json());
    const repo = new SupabaseScheduleRepository();
    const schedule = await updateSchedule(repo, id, body);
    clearSchedulesHashCache();
    return { schedule };
  });
}

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  return handleAdminRequest(async () => {
    const { id } = await context.params;
    const repo = new SupabaseScheduleRepository();
    const schedule = await deleteSchedule(repo, id);
    clearSchedulesHashCache();
    return { schedule };
  });
}
