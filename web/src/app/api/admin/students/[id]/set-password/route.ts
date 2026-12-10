import { z } from 'zod';
import { handleAdminRequest } from '@/lib/adminHttp';
import { setStudentPassword } from '@/lib/studentSuspensionService';
import { SupabaseStudentRepository } from '@/lib/supabaseStudentRepo';

const SetPasswordSchema = z.object({
  new_password: z.string(),
});

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  return handleAdminRequest(async () => {
    const { id } = await context.params;
    const raw = await request.json();
    const body = SetPasswordSchema.parse(raw);
    const repo = new SupabaseStudentRepository();
    return setStudentPassword(repo, id, body.new_password);
  });
}
