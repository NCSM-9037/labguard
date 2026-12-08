import ExcelJS from 'exceljs';
import { KioskServiceError } from './kioskService';
import { computeSessionDurationSeconds } from './sessionHistoryService';
import type { BackupType, ExcelReportRepository } from './excelReportTypes';

export const RETENTION_DAYS = 90;
const EXCEL_MIME =
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

function formatHoursMinutes(totalSec: number): string {
  const hrs = (Math.max(0, totalSec) / 3600).toFixed(2);
  return `${hrs} hrs`;
}

export function buildReportFileName(fromYmd: string, toYmd: string): string {
  return `LabGuard_Report_${fromYmd}_to_${toYmd}.xlsx`;
}

/**
 * Returns the previous calendar month's YYYY-MM-01 .. YYYY-MM-DD range in UTC.
 */
export function getPreviousMonthRange(now: Date = new Date()): { from: string; to: string } {
  const year = now.getUTCFullYear();
  const month = now.getUTCMonth(); // 0..11
  const prevStart = new Date(Date.UTC(month === 0 ? year - 1 : year, month === 0 ? 11 : month - 1, 1));
  const prevEnd = new Date(Date.UTC(year, month, 0));
  return {
    from: prevStart.toISOString().slice(0, 10),
    to: prevEnd.toISOString().slice(0, 10),
  };
}

function styleHeaderRow(row: ExcelJS.Row) {
  row.eachCell((cell) => {
    cell.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 11 };
    cell.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: 'FF111827' },
    };
    cell.alignment = { vertical: 'middle', horizontal: 'left' };
  });
  row.height = 24;
}

export async function generateExcelWorkbookBuffer(
  repo: ExcelReportRepository,
  input: { from: string; to: string; batch_id?: string },
  now: Date = new Date()
): Promise<{
  buffer: Buffer;
  fileName: string;
  sessionCount: number;
}> {
  const fromIso = `${input.from}T00:00:00.000Z`;
  const toIso = `${input.to}T23:59:59.999Z`;

  const dataset = await repo.loadDataset({
    fromIso,
    toIso,
    fromYmd: input.from,
    toYmd: input.to,
    batchId: input.batch_id,
  });

  const wb = new ExcelJS.Workbook();
  wb.creator = 'LabGuard Lab Management';
  wb.created = now;

  // Sheet 1: Summary
  const sumSheet = wb.addWorksheet('Summary');
  sumSheet.columns = [
    { header: 'Metric', key: 'metric', width: 32 },
    { header: 'Value', key: 'value', width: 42 },
  ];
  styleHeaderRow(sumSheet.getRow(1));

  const totalSessionSeconds = dataset.sessions.reduce(
    (acc, s) => acc + computeSessionDurationSeconds(s.login_time, s.logout_time, s.last_seen_at, now),
    0
  );
  const abnormalTotal = dataset.student_summaries.reduce(
    (acc, s) => acc + s.abnormal_logouts,
    0
  );

  sumSheet.addRows([
    { metric: 'Report Period', value: `${dataset.from} to ${dataset.to}` },
    { metric: 'Batch Filter', value: dataset.batch_name ?? 'All Batches' },
    { metric: 'Generated At (UTC)', value: now.toISOString() },
    { metric: 'Total Sessions', value: dataset.sessions.length },
    { metric: 'Total Lab Usage Time', value: formatHoursMinutes(totalSessionSeconds) },
    { metric: 'Active Students Count', value: dataset.student_summaries.filter((s) => s.session_count > 0).length },
    { metric: 'Abnormal / Forced Logouts', value: abnormalTotal },
    { metric: 'Audit Events Logged', value: dataset.audits.length },
  ]);

  sumSheet.addRow({});
  const topAppHdr = sumSheet.addRow({ metric: 'Top Applications', value: 'Usage Time' });
  styleHeaderRow(topAppHdr);
  for (const app of dataset.top_apps.slice(0, 10)) {
    sumSheet.addRow({
      metric: app.app_name,
      value: `${Math.round(app.total_seconds / 60)} min (${formatHoursMinutes(app.total_seconds)})`,
    });
  }

  sumSheet.addRow({});
  const topWebHdr = sumSheet.addRow({ metric: 'Top Websites', value: 'Usage Time' });
  styleHeaderRow(topWebHdr);
  for (const w of dataset.top_websites.slice(0, 10)) {
    sumSheet.addRow({
      metric: w.domain,
      value: `${Math.round(w.total_seconds / 60)} min (${formatHoursMinutes(w.total_seconds)})`,
    });
  }

  // Sheet 2: Student Usage Summary
  const stuSheet = wb.addWorksheet('Student Usage');
  stuSheet.columns = [
    { header: 'Roll No', key: 'roll_no', width: 16 },
    { header: 'Full Name', key: 'full_name', width: 26 },
    { header: 'Batch', key: 'batch_name', width: 18 },
    { header: 'Total Sessions', key: 'session_count', width: 15 },
    { header: 'Total Minutes', key: 'total_minutes', width: 15 },
    { header: 'Total Hours', key: 'total_hours', width: 14 },
    { header: 'Normal Logouts', key: 'normal_logouts', width: 15 },
    { header: 'Abnormal Logouts', key: 'abnormal_logouts', width: 17 },
    { header: 'Last Login', key: 'last_login', width: 26 },
  ];
  styleHeaderRow(stuSheet.getRow(1));

  for (const s of dataset.student_summaries) {
    stuSheet.addRow({
      roll_no: s.roll_no,
      full_name: s.full_name,
      batch_name: s.batch_name,
      session_count: s.session_count,
      total_minutes: Math.round(s.total_seconds / 60),
      total_hours: Number((s.total_seconds / 3600).toFixed(2)),
      normal_logouts: s.normal_logouts,
      abnormal_logouts: s.abnormal_logouts,
      last_login: s.last_login ?? 'Never',
    });
  }

  // Sheet 3: Session History
  const sessSheet = wb.addWorksheet('Session History');
  sessSheet.columns = [
    { header: 'Session ID', key: 'id', width: 38 },
    { header: 'Date', key: 'date', width: 14 },
    { header: 'Roll No', key: 'roll_no', width: 14 },
    { header: 'Student', key: 'student_name', width: 24 },
    { header: 'Batch', key: 'batch_name', width: 16 },
    { header: 'Computer', key: 'pc_name', width: 16 },
    { header: 'Login Time (UTC)', key: 'login_time', width: 26 },
    { header: 'Logout Time (UTC)', key: 'logout_time', width: 26 },
    { header: 'Duration (min)', key: 'duration_min', width: 15 },
    { header: 'Status', key: 'status', width: 12 },
    { header: 'Logout Reason', key: 'logout_reason', width: 20 },
    { header: 'Apps Used', key: 'top_apps', width: 36 },
    { header: 'Websites Visited', key: 'top_websites', width: 36 },
  ];
  styleHeaderRow(sessSheet.getRow(1));

  for (const row of dataset.sessions) {
    const durSec = computeSessionDurationSeconds(
      row.login_time,
      row.logout_time,
      row.last_seen_at,
      now
    );
    sessSheet.addRow({
      id: row.id,
      date: row.login_time.slice(0, 10),
      roll_no: row.roll_no,
      student_name: row.student_name,
      batch_name: row.batch_name,
      pc_name: row.pc_name,
      login_time: row.login_time,
      logout_time: row.logout_time ?? 'Active',
      duration_min: Math.round(durSec / 60),
      status: row.status,
      logout_reason: row.logout_reason ?? 'active',
      top_apps: row.top_apps,
      top_websites: row.top_websites,
    });
  }

  // Sheet 4: Audit Logs
  const auditSheet = wb.addWorksheet('Audit Logs');
  auditSheet.columns = [
    { header: 'Timestamp (UTC)', key: 'created_at', width: 28 },
    { header: 'Actor Type', key: 'actor_type', width: 14 },
    { header: 'Actor ID', key: 'actor_id', width: 28 },
    { header: 'Action', key: 'action', width: 26 },
    { header: 'Details', key: 'details_json', width: 64 },
  ];
  styleHeaderRow(auditSheet.getRow(1));
  for (const a of dataset.audits) {
    auditSheet.addRow(a);
  }

  const rawBuf = await wb.xlsx.writeBuffer();
  return {
    buffer: Buffer.from(rawBuf),
    fileName: buildReportFileName(input.from, input.to),
    sessionCount: dataset.sessions.length,
  };
}

export async function exportExcelDownload(
  repo: ExcelReportRepository,
  input: { from: string; to: string; batch_id?: string },
  now: Date = new Date()
) {
  const { buffer, fileName, sessionCount } = await generateExcelWorkbookBuffer(repo, input, now);
  await repo.recordBackupLog({
    backup_type: 'manual_download',
    period_from: input.from,
    period_to: input.to,
    file_name: fileName,
    status: 'success',
    drive_file_url: null,
    session_count: sessionCount,
    error_message: null,
    nowIso: now.toISOString(),
  });
  return { buffer, fileName, sessionCount };
}

export async function backupExcelToGoogleDrive(
  repo: ExcelReportRepository,
  input: { from: string; to: string; batch_id?: string; backupType?: BackupType },
  config: {
    webhookUrl?: string;
    webhookSecret?: string;
    fetchImpl?: typeof fetch;
  },
  now: Date = new Date()
) {
  const webhookUrl = (config.webhookUrl ?? '').trim();
  if (!webhookUrl) {
    throw new KioskServiceError(
      400,
      'GDRIVE_NOT_CONFIGURED',
      'Set GDRIVE_BACKUP_WEBHOOK_URL in environment variables first.'
    );
  }

  const backupType = input.backupType ?? 'google_drive';
  const { buffer, fileName, sessionCount } = await generateExcelWorkbookBuffer(repo, input, now);
  const fetcher = config.fetchImpl ?? fetch;

  try {
    const resp = await fetcher(webhookUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        secret: config.webhookSecret ?? '',
        fileName,
        mimeType: EXCEL_MIME,
        base64Data: buffer.toString('base64'),
        periodFrom: input.from,
        periodTo: input.to,
      }),
    });

    const text = await resp.text();
    let parsed: { ok?: boolean; fileUrl?: string; error?: string } = {};
    try {
      parsed = JSON.parse(text);
    } catch {
      // Non-JSON response
    }

    if (!resp.ok || parsed.ok === false) {
      const msg = parsed.error || `Google Drive webhook returned ${resp.status}.`;
      await repo.recordBackupLog({
        backup_type: backupType,
        period_from: input.from,
        period_to: input.to,
        file_name: fileName,
        status: 'failed',
        drive_file_url: null,
        session_count: sessionCount,
        error_message: msg,
        nowIso: now.toISOString(),
      });
      throw new KioskServiceError(502, 'GDRIVE_UPLOAD_FAILED', msg);
    }

    const log = await repo.recordBackupLog({
      backup_type: backupType,
      period_from: input.from,
      period_to: input.to,
      file_name: fileName,
      status: 'success',
      drive_file_url: parsed.fileUrl ?? null,
      session_count: sessionCount,
      error_message: null,
      nowIso: now.toISOString(),
    });

    await repo.writeAuditLog('admin', 'admin', 'gdrive_backup_completed', {
      backup_id: log.id,
      file_name: fileName,
      drive_file_url: log.drive_file_url,
      session_count: sessionCount,
    });

    return log;
  } catch (err) {
    if (err instanceof KioskServiceError) throw err;
    const msg = err instanceof Error ? err.message : 'Network error reaching Google Drive webhook.';
    await repo.recordBackupLog({
      backup_type: backupType,
      period_from: input.from,
      period_to: input.to,
      file_name: fileName,
      status: 'failed',
      drive_file_url: null,
      session_count: sessionCount,
      error_message: msg,
      nowIso: now.toISOString(),
    });
    throw new KioskServiceError(502, 'GDRIVE_UPLOAD_FAILED', msg);
  }
}

export async function pruneExpiredSessions(
  repo: ExcelReportRepository,
  now: Date = new Date()
) {
  const cutoffIso = new Date(now.getTime() - RETENTION_DAYS * 86_400_000).toISOString();
  const deletedCount = await repo.deleteClosedSessionsOlderThan(cutoffIso);
  await repo.writeAuditLog('admin', 'admin', 'retention_pruned', {
    cutoff_iso: cutoffIso,
    deleted_sessions: deletedCount,
    retention_days: RETENTION_DAYS,
  });
  return { deleted_sessions: deletedCount, cutoff_iso: cutoffIso };
}
