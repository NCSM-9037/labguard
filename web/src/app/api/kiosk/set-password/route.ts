import { z } from 'zod';
import { handleKioskRequest } from '@/lib/kioskHttp';
import { setFirstTimePasswordAndLogin } from '@/lib/kioskService';
import { assertComputerNotScheduleLocked } from '@/lib/scheduleService';
import {
  MAX_STUDENT_PASSWORD_LENGTH,
  MIN_STUDENT_PASSWORD_LENGTH,
} from '@/lib/security';
import { SupabaseScheduleRepository } from '@/lib/supabaseScheduleRepo';

const setPasswordSchema = z.object({
  student_id: z.string().uuid('Invalid student ID.'),
  password: z
    .string()
    .min(
      MIN_STUDENT_PASSWORD_LENGTH,
      `Password must be at least ${MIN_STUDENT_PASSWORD_LENGTH} characters.`
    )
    .max(MAX_STUDENT_PASSWORD_LENGTH, 'Password is too long.'),
});

export async function POST(request: Request) {
  return handleKioskRequest(request, async ({ repo, computer }) => {
    const body = setPasswordSchema.parse(await request.json());
    await assertComputerNotScheduleLocked(new SupabaseScheduleRepository(), computer.id);
    return setFirstTimePasswordAndLogin(repo, computer, body.student_id, body.password);
  });
}
