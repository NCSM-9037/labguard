import { z } from 'zod';
import { handleAdminRequest } from '@/lib/adminHttp';
import { buildStudentAnalyticsReport } from '@/lib/studentAnalyticsService';
import { SupabaseStudentAnalyticsRepository } from '@/lib/supabaseStudentAnalyticsRepo';

const querySchema = z.object({
  from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  batch_id: z.string().uuid().optional(),
  student_id: z.string().uuid().optional(),
});

function defaultRange() {
  const now = new Date();
  const to = now.toISOString().slice(0, 10);
  const fromDate = new Date(now.getTime() - 29 * 86_400_000);
  const from = fromDate.toISOString().slice(0, 10);
  return { from, to };
}

export async function GET(request: Request) {
  return handleAdminRequest(async () => {
    const url = new URL(request.url);
    const parsed = querySchema.parse({
      from: url.searchParams.get('from') || undefined,
      to: url.searchParams.get('to') || undefined,
      batch_id: url.searchParams.get('batch_id') || undefined,
      student_id: url.searchParams.get('student_id') || undefined,
    });

    const fallback = defaultRange();
    const repo = new SupabaseStudentAnalyticsRepository();
    return buildStudentAnalyticsReport(repo, {
      from: parsed.from ?? fallback.from,
      to: parsed.to ?? fallback.to,
      batch_id: parsed.batch_id,
      student_id: parsed.student_id,
    });
  });
}
