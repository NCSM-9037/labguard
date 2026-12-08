import { z } from 'zod';
import { handleAdminRequest } from '@/lib/adminHttp';
import { importStudentsFromCsv } from '@/lib/studentManagementService';
import { SupabaseStudentManagementRepository } from '@/lib/supabaseStudentManagementRepo';

const importSchema = z.object({
  csv_text: z.string().min(1, 'Provide CSV content or upload a CSV file.').max(1_000_000),
  default_batch_id: z.string().uuid().nullable().optional(),
});

export async function POST(request: Request) {
  return handleAdminRequest(async () => {
    const body = importSchema.parse(await request.json());
    const repo = new SupabaseStudentManagementRepository();
    return importStudentsFromCsv(repo, body);
  });
}
