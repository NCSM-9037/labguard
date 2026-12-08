import { z } from 'zod';
import { handleAdminRequest } from '@/lib/adminHttp';
import { updateLabBatchStatus } from '@/lib/studentManagementService';
import { SupabaseStudentManagementRepository } from '@/lib/supabaseStudentManagementRepo';

const patchBatchSchema = z.object({
  is_active: z.boolean(),
});

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  return handleAdminRequest(async () => {
    const { id } = await context.params;
    const body = patchBatchSchema.parse(await request.json());
    const repo = new SupabaseStudentManagementRepository();
    const batch = await updateLabBatchStatus(repo, id, body.is_active);
    return { batch };
  });
}
