import { z } from 'zod';
import { handleAdminRequest } from '@/lib/adminHttp';
import { createSchedule, listSchedulesWithStatus } from '@/lib/scheduleService';
import { clearSchedulesHashCache } from '@/lib/supabaseHotCache';
import { SupabaseScheduleRepository } from '@/lib/supabaseScheduleRepo';

const createScheduleSchema = z.object({
  title: z.string().trim().min(1, 'Enter a schedule title.').max(120),
  scope: z.enum(['global', 'selected']).default('global'),
  days_of_week: z.array(z.number().int().min(0).max(6)).min(1, 'Select at least one day.'),
  start_time: z.string().regex(/^([01]\d|2[0-3]):([0-5]\d)$/, 'Use HH:mm format.'),
  end_time: z.string().regex(/^([01]\d|2[0-3]):([0-5]\d)$/, 'Use HH:mm format.'),
  timezone: z.string().max(80).optional(),
  computer_ids: z.array(z.string().uuid()).optional(),
});

export async function GET() {
  return handleAdminRequest(async () => {
    const repo = new SupabaseScheduleRepository();
    return listSchedulesWithStatus(repo);
  });
}

export async function POST(request: Request) {
  return handleAdminRequest(async () => {
    const body = createScheduleSchema.parse(await request.json());
    const repo = new SupabaseScheduleRepository();
    const schedule = await createSchedule(repo, body);
    clearSchedulesHashCache();
    return { schedule };
  });
}
