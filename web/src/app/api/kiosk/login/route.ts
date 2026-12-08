import { z } from 'zod';
import { handleKioskRequest } from '@/lib/kioskHttp';
import { loginStudent } from '@/lib/kioskService';
import { assertComputerNotScheduleLocked } from '@/lib/scheduleService';
import { SupabaseScheduleRepository } from '@/lib/supabaseScheduleRepo';

const loginSchema = z.object({
  student_id: z.string().uuid('Invalid student ID.'),
  password: z.string().min(1, 'Password is required.'),
});

export async function POST(request: Request) {
  return handleKioskRequest(request, async ({ repo, computer }) => {
    const body = loginSchema.parse(await request.json());
    await assertComputerNotScheduleLocked(new SupabaseScheduleRepository(), computer.id);
    return loginStudent(repo, computer, body.student_id, body.password);
  });
}
