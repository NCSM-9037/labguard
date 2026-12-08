import ExcelJS from 'exceljs';
import { describe, expect, it, vi } from 'vitest';
import {
  backupExcelToGoogleDrive,
  exportExcelDownload,
  getPreviousMonthRange,
  pruneExpiredSessions,
} from '../src/lib/excelReportService';
import type {
  BackupLogRecord,
  BackupStatus,
  BackupType,
  ExcelReportDataset,
  ExcelReportRepository,
} from '../src/lib/excelReportTypes';

class FakeExcelRepo implements ExcelReportRepository {
  logs: BackupLogRecord[] = [];
  audits: Array<{ action: string; details: Record<string, unknown> }> = [];
  deletedCalls: string[] = [];

  async loadDataset(input: { fromYmd: string; toYmd: string }): Promise<ExcelReportDataset> {
    return {
      from: input.fromYmd,
      to: input.toYmd,
      batch_name: 'BCA 2026',
      sessions: [
        {
          id: 'sess-1',
          student_id: 'stu-1',
          student_name: 'Aarav Sharma',
          roll_no: 'CS01',
          batch_name: 'BCA 2026',
          pc_name: 'LAB-PC-01',
          login_time: '2026-11-10T09:00:00.000Z',
          logout_time: '2026-11-10T10:30:00.000Z',
          last_seen_at: '2026-11-10T10:30:00.000Z',
          status: 'closed',
          logout_reason: 'normal',
          top_apps: 'VS Code (90m)',
          top_websites: 'github.com (15m)',
        },
      ],
      student_summaries: [
        {
          student_id: 'stu-1',
          roll_no: 'CS01',
          full_name: 'Aarav Sharma',
          batch_name: 'BCA 2026',
          session_count: 1,
          total_seconds: 5400,
          normal_logouts: 1,
          abnormal_logouts: 0,
          last_login: '2026-11-10T09:00:00.000Z',
        },
      ],
      top_apps: [{ app_name: 'VS Code', total_seconds: 5400 }],
      top_websites: [{ domain: 'github.com', total_seconds: 900 }],
      audits: [
        {
          created_at: '2026-11-10T09:00:00.000Z',
          actor_type: 'student',
          actor_id: 'stu-1',
          action: 'kiosk_login',
          details_json: '{}',
        },
      ],
    };
  }

  async listBackupLogs() {
    return this.logs;
  }

  async listBatches() {
    return [{ id: 'b-1', name: 'BCA 2026' }];
  }

  async recordBackupLog(input: {
    backup_type: BackupType;
    period_from: string;
    period_to: string;
    file_name: string;
    status: BackupStatus;
    drive_file_url: string | null;
    session_count: number;
    error_message: string | null;
    nowIso: string;
  }) {
    const rec: BackupLogRecord = { id: `bk-${this.logs.length + 1}`, ...input, created_at: input.nowIso };
    this.logs.push(rec);
    return rec;
  }

  async countSessionsOlderThan() {
    return 12;
  }

  async deleteClosedSessionsOlderThan(cutoffIso: string) {
    this.deletedCalls.push(cutoffIso);
    return 12;
  }

  async writeAuditLog(
    _actorType: 'admin' | 'student' | 'computer' | 'system',
    _actorId: string,
    action: string,
    details: Record<string, unknown>
  ) {
    this.audits.push({ action, details });
  }
}

describe('excelReportService', () => {
  it('generates a readable 4-sheet .xlsx workbook and records backup logs', async () => {
    const repo = new FakeExcelRepo();
    const res = await exportExcelDownload(repo, { from: '2026-11-01', to: '2026-11-30' });

    expect(res.fileName).toBe('LabGuard_Report_2026-11-01_to_2026-11-30.xlsx');
    expect(res.sessionCount).toBe(1);

    const parsed = new ExcelJS.Workbook();
    await parsed.xlsx.load(res.buffer as unknown as Parameters<ExcelJS.Workbook['xlsx']['load']>[0]);
    expect(parsed.worksheets.map((w) => w.name)).toEqual([
      'Summary',
      'Student Usage',
      'Session History',
      'Audit Logs',
    ]);
    expect(parsed.getWorksheet('Session History')?.rowCount).toBe(2);
    expect(repo.logs[0].backup_type).toBe('manual_download');
  });

  it('computes previous calendar month boundaries cleanly including January wrap', () => {
    expect(getPreviousMonthRange(new Date('2026-01-01T01:00:00Z'))).toEqual({
      from: '2025-12-01',
      to: '2025-12-31',
    });
    expect(getPreviousMonthRange(new Date('2024-03-01T01:00:00Z'))).toEqual({
      from: '2024-02-01',
      to: '2024-02-29',
    });
  });

  it('uploads .xlsx to Google Drive webhook and prunes >90-day sessions', async () => {
    const repo = new FakeExcelRepo();
    const mockFetch = vi.fn(async () =>
      new Response(JSON.stringify({ ok: true, fileUrl: 'https://drive.google.com/file/d/abc' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    );

    const log = await backupExcelToGoogleDrive(
      repo,
      { from: '2026-11-01', to: '2026-11-30' },
      { webhookUrl: 'https://script.google.com/macros/s/demo/exec', fetchImpl: mockFetch as unknown as typeof fetch }
    );

    expect(log.status).toBe('success');
    expect(log.drive_file_url).toBe('https://drive.google.com/file/d/abc');

    const pruned = await pruneExpiredSessions(repo, new Date('2026-12-09T00:00:00Z'));
    expect(pruned.deleted_sessions).toBe(12);
    expect(repo.deletedCalls[0]).toBe('2026-09-10T00:00:00.000Z');
  });
});
