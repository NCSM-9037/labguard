import { z } from 'zod';
import { handleAdminRequest } from '@/lib/adminHttp';
import { recordScreenshotDownloadAudit } from '@/lib/screenStreamService';
import { SupabaseScreenStreamRepository } from '@/lib/supabaseScreenStreamRepo';

const logSchema = z.object({
  file_name: z.string().min(1).max(200),
});

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  return handleAdminRequest(async () => {
    const { id } = await context.params;
    const body = logSchema.parse(await request.json());
    const repo = new SupabaseScreenStreamRepository();
    return recordScreenshotDownloadAudit(repo, id, body.file_name);
  });
}
