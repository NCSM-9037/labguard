import { z } from 'zod';
import { handleAdminRequest } from '@/lib/adminHttp';
import { KioskServiceError } from '@/lib/kioskService';
import {
  importStudentsFromCsv,
  importStudentsFromExcel,
} from '@/lib/studentManagementService';
import { SupabaseStudentManagementRepository } from '@/lib/supabaseStudentManagementRepo';

const importSchema = z.object({
  csv_text: z.string().min(1, 'Provide CSV content or upload a file.').max(1_000_000),
  default_batch_id: z.string().uuid().nullable().optional(),
});

export async function POST(request: Request) {
  return handleAdminRequest(async () => {
    const repo = new SupabaseStudentManagementRepository();
    const contentType = request.headers.get('content-type') ?? '';

    if (contentType.includes('multipart/form-data')) {
      const formData = await request.formData();
      const file = formData.get('file');
      const rawBatchId = formData.get('default_batch_id');
      const defaultBatchId =
        typeof rawBatchId === 'string' && rawBatchId.trim() ? rawBatchId.trim() : null;

      if (!(file instanceof File)) {
        throw new KioskServiceError(400, 'FILE_REQUIRED', 'Choose an .xlsx or .csv file.');
      }

      const nameLower = file.name.toLowerCase();
      if (nameLower.endsWith('.xlsx')) {
        const arr = await file.arrayBuffer();
        return importStudentsFromExcel(repo, {
          buffer: Buffer.from(arr),
          default_batch_id: defaultBatchId,
        });
      }

      const text = await file.text();
      return importStudentsFromCsv(repo, {
        csv_text: text,
        default_batch_id: defaultBatchId,
      });
    }

    const body = importSchema.parse(await request.json());
    return importStudentsFromCsv(repo, body);
  });
}
