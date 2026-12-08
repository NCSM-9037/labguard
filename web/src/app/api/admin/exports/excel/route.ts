import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireAdminOr401 } from '@/lib/adminAuth';
import { exportExcelDownload } from '@/lib/excelReportService';
import { SupabaseExcelReportRepository } from '@/lib/supabaseExcelReportRepo';

const excelQuerySchema = z.object({
  from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  batch_id: z.string().uuid().optional(),
});

export async function GET(request: Request) {
  const unauthorized = await requireAdminOr401();
  if (unauthorized) return unauthorized;

  try {
    const url = new URL(request.url);
    const parsed = excelQuerySchema.parse({
      from: url.searchParams.get('from'),
      to: url.searchParams.get('to'),
      batch_id: url.searchParams.get('batch_id') || undefined,
    });

    const repo = new SupabaseExcelReportRepository();
    const { buffer, fileName } = await exportExcelDownload(repo, parsed);

    return new NextResponse(new Uint8Array(buffer), {
      status: 200,
      headers: {
        'Content-Type':
          'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'Content-Disposition': `attachment; filename="${fileName}"`,
        'Cache-Control': 'no-store',
      },
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to generate Excel report.';
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
