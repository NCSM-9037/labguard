import { getSupabaseAdmin } from './supabaseAdmin';
import type { LogoutReason } from './kioskTypes';
import type {
  BackupLogRecord,
  BackupStatus,
  BackupType,
  ExcelReportDataset,
  ExcelReportRepository,
  ExportAuditRow,
  ExportSessionDetailRow,
  ExportStudentSummaryRow,
} from './excelReportTypes';
import { computeSessionDurationSeconds } from './sessionHistoryService';

const ABNORMAL_REASONS = new Set(['forced', 'unexpected_shutdown', 'suspended', 'disconnect']);

export class SupabaseExcelReportRepository implements ExcelReportRepository {
  private get db() {
    return getSupabaseAdmin();
  }

  async loadDataset(input: {
    fromIso: string;
    toIso: string;
    fromYmd: string;
    toYmd: string;
    batchId?: string;
  }): Promise<ExcelReportDataset> {
    const [batchesRes, studentsRes, auditsRes] = await Promise.all([
      this.db.from('batches').select('id, name').order('name'),
      this.db.from('students').select('id, roll_no, full_name, batch_id').order('full_name'),
      this.db
        .from('audit_logs')
        .select('created_at, actor_type, actor_id, action, details')
        .gte('created_at', input.fromIso)
        .lte('created_at', input.toIso)
        .order('created_at', { ascending: false })
        .limit(1000),
    ]);

    if (batchesRes.error) throw new Error(batchesRes.error.message);
    if (studentsRes.error) throw new Error(studentsRes.error.message);
    if (auditsRes.error) throw new Error(auditsRes.error.message);

    const batches = (batchesRes.data ?? []) as Array<{ id: string; name: string }>;
    const batchMap = new Map(batches.map((b) => [b.id, b.name]));
    const batchName = input.batchId ? batchMap.get(input.batchId) ?? 'Selected Batch' : null;

    let sessQuery = this.db
      .from('sessions')
      .select(
        'id, student_id, login_time, logout_time, last_seen_at, status, logout_reason, students!inner(roll_no, full_name, batch_id), computers!sessions_computer_id_fkey(pc_name)'
      )
      .gte('login_time', input.fromIso)
      .lte('login_time', input.toIso)
      .order('login_time', { ascending: false })
      .limit(5000);

    if (input.batchId) {
      sessQuery = sessQuery.eq('students.batch_id', input.batchId);
    }

    const { data: rawSessions, error: sessErr } = await sessQuery;
    if (sessErr) throw new Error(sessErr.message);

    const sessionIds = (rawSessions ?? []).map((r) => r.id as string);
    const [appRes, webRes] =
      sessionIds.length > 0
        ? await Promise.all([
            this.db
              .from('session_app_usage')
              .select('session_id, app_name, total_seconds')
              .in('session_id', sessionIds),
            this.db
              .from('session_website_usage')
              .select('session_id, domain, total_seconds')
              .in('session_id', sessionIds),
          ])
        : [{ data: [], error: null }, { data: [], error: null }];

    if (appRes.error) throw new Error(appRes.error.message);
    if (webRes.error) throw new Error(webRes.error.message);

    const appsBySess = new Map<string, Array<{ name: string; sec: number }>>();
    const globalAppTotals = new Map<string, number>();
    for (const row of appRes.data ?? []) {
      const sid = row.session_id as string;
      const name = row.app_name as string;
      const sec = Number(row.total_seconds ?? 0);
      const list = appsBySess.get(sid) ?? [];
      list.push({ name, sec });
      appsBySess.set(sid, list);
      globalAppTotals.set(name, (globalAppTotals.get(name) ?? 0) + sec);
    }

    const websBySess = new Map<string, Array<{ domain: string; sec: number }>>();
    const globalWebTotals = new Map<string, number>();
    for (const row of webRes.data ?? []) {
      const sid = row.session_id as string;
      const dom = row.domain as string;
      const sec = Number(row.total_seconds ?? 0);
      const list = websBySess.get(sid) ?? [];
      list.push({ domain: dom, sec });
      websBySess.set(sid, list);
      globalWebTotals.set(dom, (globalWebTotals.get(dom) ?? 0) + sec);
    }

    const now = new Date();
    const stuSummaryMap = new Map<string, ExportStudentSummaryRow>();
    for (const s of studentsRes.data ?? []) {
      if (input.batchId && s.batch_id !== input.batchId) continue;
      stuSummaryMap.set(s.id as string, {
        student_id: s.id as string,
        roll_no: s.roll_no as string,
        full_name: s.full_name as string,
        batch_name: batchMap.get(s.batch_id as string) ?? 'Unknown',
        session_count: 0,
        total_seconds: 0,
        normal_logouts: 0,
        abnormal_logouts: 0,
        last_login: null,
      });
    }

    const sessions: ExportSessionDetailRow[] = (rawSessions ?? []).map((row: Record<string, unknown>) => {
      const stu = row.students as { roll_no?: string; full_name?: string; batch_id?: string } | null;
      const comp = row.computers as { pc_name?: string } | null;
      const sid = row.id as string;
      const studentId = row.student_id as string;
      const bName = stu?.batch_id ? batchMap.get(stu.batch_id) ?? 'Unknown' : 'Unknown';
      const loginTime = row.login_time as string;
      const logoutTime = (row.logout_time as string | null) ?? null;
      const lastSeenAt = row.last_seen_at as string;
      const reason = (row.logout_reason as LogoutReason | null) ?? null;

      const summary = stuSummaryMap.get(studentId);
      if (summary) {
        summary.session_count += 1;
        summary.total_seconds += computeSessionDurationSeconds(loginTime, logoutTime, lastSeenAt, now);
        if (reason && ABNORMAL_REASONS.has(reason)) {
          summary.abnormal_logouts += 1;
        } else if (row.status === 'closed') {
          summary.normal_logouts += 1;
        }
        if (!summary.last_login || loginTime > summary.last_login) {
          summary.last_login = loginTime;
        }
      }

      const appList = (appsBySess.get(sid) ?? [])
        .sort((a, b) => b.sec - a.sec)
        .slice(0, 5)
        .map((a) => `${a.name} (${Math.round(a.sec / 60)}m)`)
        .join(', ');

      const webList = (websBySess.get(sid) ?? [])
        .sort((a, b) => b.sec - a.sec)
        .slice(0, 5)
        .map((w) => `${w.domain} (${Math.round(w.sec / 60)}m)`)
        .join(', ');

      return {
        id: sid,
        student_id: studentId,
        student_name: stu?.full_name ?? 'Unknown',
        roll_no: stu?.roll_no ?? '',
        batch_name: bName,
        pc_name: comp?.pc_name ?? 'LAB-PC',
        login_time: loginTime,
        logout_time: logoutTime,
        last_seen_at: lastSeenAt,
        status: row.status as 'active' | 'closed',
        logout_reason: reason,
        top_apps: appList || 'None',
        top_websites: webList || 'None',
      };
    });

    const audits: ExportAuditRow[] = (auditsRes.data ?? []).map((a: Record<string, unknown>) => ({
      created_at: a.created_at as string,
      actor_type: a.actor_type as string,
      actor_id: a.actor_id as string,
      action: a.action as string,
      details_json: JSON.stringify(a.details ?? {}),
    }));

    return {
      from: input.fromYmd,
      to: input.toYmd,
      batch_name: batchName,
      sessions,
      student_summaries: Array.from(stuSummaryMap.values()).sort(
        (a, b) => b.total_seconds - a.total_seconds
      ),
      top_apps: Array.from(globalAppTotals.entries())
        .map(([app_name, total_seconds]) => ({ app_name, total_seconds }))
        .sort((a, b) => b.total_seconds - a.total_seconds),
      top_websites: Array.from(globalWebTotals.entries())
        .map(([domain, total_seconds]) => ({ domain, total_seconds }))
        .sort((a, b) => b.total_seconds - a.total_seconds),
      audits,
    };
  }

  async listBackupLogs(limit: number = 30): Promise<BackupLogRecord[]> {
    const { data, error } = await this.db
      .from('backup_logs')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(limit);

    if (error) throw new Error(error.message);
    return (data ?? []) as BackupLogRecord[];
  }

  async listBatches(): Promise<Array<{ id: string; name: string }>> {
    const { data, error } = await this.db.from('batches').select('id, name').order('name');
    if (error) throw new Error(error.message);
    return (data ?? []) as Array<{ id: string; name: string }>;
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
  }): Promise<BackupLogRecord> {
    const { data, error } = await this.db
      .from('backup_logs')
      .insert({
        backup_type: input.backup_type,
        period_from: input.period_from,
        period_to: input.period_to,
        file_name: input.file_name,
        status: input.status,
        drive_file_url: input.drive_file_url,
        session_count: input.session_count,
        error_message: input.error_message,
        created_at: input.nowIso,
      })
      .select('*')
      .single();

    if (error) throw new Error(error.message);
    return data as BackupLogRecord;
  }

  async countSessionsOlderThan(cutoffIso: string): Promise<number> {
    const { count, error } = await this.db
      .from('sessions')
      .select('id', { count: 'exact', head: true })
      .eq('status', 'closed')
      .lt('login_time', cutoffIso);

    if (error) throw new Error(error.message);
    return count ?? 0;
  }

  async deleteClosedSessionsOlderThan(cutoffIso: string): Promise<number> {
    const { data, error } = await this.db
      .from('sessions')
      .delete()
      .eq('status', 'closed')
      .lt('login_time', cutoffIso)
      .select('id');

    if (error) throw new Error(error.message);
    return data?.length ?? 0;
  }

  async writeAuditLog(
    actorType: 'admin' | 'student' | 'computer' | 'system',
    actorId: string,
    action: string,
    details: Record<string, unknown>
  ): Promise<void> {
    const { error } = await this.db.from('audit_logs').insert({
      actor_type: actorType,
      actor_id: actorId,
      action,
      details,
    });
    if (error) throw new Error(error.message);
  }
}
