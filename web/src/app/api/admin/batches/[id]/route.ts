import { z } from 'zod';
import { handleAdminRequest } from '@/lib/adminHttp';
import {
  deleteLabBatch,
  renameLabBatch,
  updateLabBatchStatus,
} from '@/lib/studentManagementService';
import { SupabaseStudentManagementRepository } from '@/lib/supabaseStudentManagementRepo';

const patchBatchSchema = z.object({
  is_active: z.boolean().optional(),
  name: z.string().trim().min(1).max(80).optional(),
});

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  return handleAdminRequest(async () => {
    const { id } = await context.params;
    const body = patchBatchSchema.parse(await request.json());
    const repo = new SupabaseStudentManagementRepository();
    let batch = null;
    if (body.name !== undefined) {
      batch = await renameLabBatch(repo, id, body.name);
    }
    if (body.is_active !== undefined) {
      batch = await updateLabBatchStatus(repo, id, body.is_active);
    }
    return { batch };
  });
}

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  return handleAdminRequest(async () => {
    const { id } = await context.params;
    const repo = new SupabaseStudentManagementRepository();
    return deleteLabBatch(repo, id);
  });
}
