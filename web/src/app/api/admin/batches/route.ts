import { z } from 'zod';
import { handleAdminRequest } from '@/lib/adminHttp';
import { createLabBatch } from '@/lib/studentManagementService';
import { SupabaseStudentManagementRepository } from '@/lib/supabaseStudentManagementRepo';

const createBatchSchema = z.object({
  name: z.string().trim().min(1, 'Enter a batch name.').max(80),
});

export async function GET() {
  return handleAdminRequest(async () => {
    const repo = new SupabaseStudentManagementRepository();
    const batches = await repo.listBatchesWithCounts();
    return { batches };
  });
}

export async function POST(request: Request) {
  return handleAdminRequest(async () => {
    const body = createBatchSchema.parse(await request.json());
    const repo = new SupabaseStudentManagementRepository();
    const batch = await createLabBatch(repo, body.name);
    return { batch };
  });
}
