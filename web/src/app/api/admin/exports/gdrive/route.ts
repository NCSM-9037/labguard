import { z } from 'zod';
import { handleAdminRequest } from '@/lib/adminHttp';
import { backupExcelToGoogleDrive } from '@/lib/excelReportService';
import { SupabaseExcelReportRepository } from '@/lib/supabaseExcelReportRepo';

const gdriveSchema = z.object({
  from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  batch_id: z.string().uuid().optional(),
});

export async function POST(request: Request) {
  return handleAdminRequest(async () => {
    const body = gdriveSchema.parse(await request.json());
    const repo = new SupabaseExcelReportRepository();
    const log = await backupExcelToGoogleDrive(repo, body, {
      webhookUrl: process.env.GDRIVE_BACKUP_WEBHOOK_URL,
      webhookSecret: process.env.GDRIVE_WEBHOOK_SECRET,
    });
    return { log };
  });
}
