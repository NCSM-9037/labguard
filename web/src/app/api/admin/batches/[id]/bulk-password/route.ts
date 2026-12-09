import { z } from 'zod';
import { handleAdminRequest } from '@/lib/adminHttp';
import { MAX_STUDENT_PASSWORD_LENGTH, MIN_STUDENT_PASSWORD_LENGTH } from '@/lib/security';
import { setBatchBulkPassword } from '@/lib/studentManagementService';
import { SupabaseStudentManagementRepository } from '@/lib/supabaseStudentManagementRepo';

const bulkPasswordSchema = z.object({
  password: z
    .string()
    .trim()
    .min(
      MIN_STUDENT_PASSWORD_LENGTH,
      `Password must be at least ${MIN_STUDENT_PASSWORD_LENGTH} characters.`
    )
    .max(MAX_STUDENT_PASSWORD_LENGTH),
  overwrite_existing: z.boolean().default(false),
});

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  return handleAdminRequest(async () => {
    const { id } = await context.params;
    const body = bulkPasswordSchema.parse(await request.json());
    const repo = new SupabaseStudentManagementRepository();
    return setBatchBulkPassword(repo, id, body.password, body.overwrite_existing);
  });
}
