import { NextResponse } from 'next/server';
import { backupExcelToGoogleDrive, getPreviousMonthRange } from '@/lib/excelReportService';
import { SupabaseExcelReportRepository } from '@/lib/supabaseExcelReportRepo';

export async function GET(request: Request) {
  const cronSecret = process.env.CRON_SECRET?.trim();
  const auth = request.headers.get('authorization') ?? '';

  if (cronSecret && auth !== `Bearer ${cronSecret}`) {
    return NextResponse.json({ error: 'Unauthorized cron caller.' }, { status: 401 });
  }

  if (!process.env.GDRIVE_BACKUP_WEBHOOK_URL?.trim()) {
    return NextResponse.json({
      ok: true,
      skipped: true,
      reason: 'GDRIVE_BACKUP_WEBHOOK_URL not configured.',
    });
  }

  try {
    const repo = new SupabaseExcelReportRepository();
    const { from, to } = getPreviousMonthRange(new Date());
    const log = await backupExcelToGoogleDrive(
      repo,
      { from, to, backupType: 'monthly_cron' },
      {
        webhookUrl: process.env.GDRIVE_BACKUP_WEBHOOK_URL,
        webhookSecret: process.env.GDRIVE_WEBHOOK_SECRET,
      }
    );
    return NextResponse.json({ ok: true, log });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Monthly backup failed.';
    return NextResponse.json({ ok: false, error: msg }, { status: 500 });
  }
}
