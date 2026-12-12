import { getSupabaseAdmin } from './supabaseAdmin';
import type { LogoutReason } from './kioskTypes';
import type {
  AnalyticsAppRow,
  AnalyticsSessionRow,
  AnalyticsStudentSummary,
  AnalyticsWebsiteRow,
  StudentAnalyticsRepository,
  StudentLiveWatchingInfo,
} from './studentAnalyticsTypes';

export class SupabaseStudentAnalyticsRepository implements StudentAnalyticsRepository {
  private get db() {
    return getSupabaseAdmin();
  }

  async listFilterOptions(): Promise<{
    batches: Array<{ id: string; name: string }>;
    students: AnalyticsStudentSummary[];
  }> {
    const [batchesRes, studentsRes] = await Promise.all([
      this.db.from('batches').select('id, name').order('name'),
      this.db.from('students').select('id, roll_no, full_name, batch_id').order('full_name'),
    ]);

    if (batchesRes.error) throw new Error(batchesRes.error.message);
    if (studentsRes.error) throw new Error(studentsRes.error.message);

    const batches = (batchesRes.data ?? []) as Array<{ id: string; name: string }>;
    const batchMap = new Map(batches.map((b) => [b.id, b.name]));

    const students: AnalyticsStudentSummary[] = (studentsRes.data ?? []).map(
      (row: Record<string, unknown>) => ({
        id: row.id as string,
        roll_no: row.roll_no as string,
        full_name: row.full_name as string,
        batch_id: row.batch_id as string,
        batch_name: batchMap.get(row.batch_id as string) ?? 'Unknown Batch',
      })
    );

    return { batches, students };
  }

  async listSessionsInRange(input: {
    fromIso: string;
    toIso: string;
    batchId?: string;
    studentId?: string;
  }): Promise<AnalyticsSessionRow[]> {
    let query = this.db
      .from('sessions')
      .select(
        'id, student_id, computer_id, login_time, logout_time, last_seen_at, status, logout_reason, students!inner(batch_id), computers!sessions_computer_id_fkey(pc_name)'
      )
      .gte('login_time', input.fromIso)
      .lte('login_time', input.toIso)
      .order('login_time', { ascending: false })
      .limit(2000);

    if (input.batchId) {
      query = query.eq('students.batch_id', input.batchId);
    }
    if (input.studentId) {
      query = query.eq('student_id', input.studentId);
    }

    const { data, error } = await query;
    if (error) throw new Error(error.message);

    return (data ?? []).map((row: Record<string, unknown>) => {
      const comp = row.computers as { pc_name?: string } | null;
      return {
        id: row.id as string,
        student_id: row.student_id as string,
        computer_id: row.computer_id as string,
        pc_name: comp?.pc_name ?? 'LAB-PC',
        login_time: row.login_time as string,
        logout_time: (row.logout_time as string | null) ?? null,
        last_seen_at: row.last_seen_at as string,
        status: row.status as 'active' | 'closed',
        logout_reason: (row.logout_reason as LogoutReason | null) ?? null,
      };
    });
  }

  async listAppUsageForSessions(sessionIds: string[]): Promise<AnalyticsAppRow[]> {
    if (sessionIds.length === 0) return [];
    const { data, error } = await this.db
      .from('session_app_usage')
      .select('session_id, app_name, total_seconds')
      .in('session_id', sessionIds);

    if (error) throw new Error(error.message);
    return (data ?? []) as AnalyticsAppRow[];
  }

  async listWebsiteUsageForSessions(sessionIds: string[]): Promise<AnalyticsWebsiteRow[]> {
    if (sessionIds.length === 0) return [];
    const { data, error } = await this.db
      .from('session_website_usage')
      .select('session_id, domain, last_title, total_seconds, last_visited_at')
      .in('session_id', sessionIds);

    if (error) throw new Error(error.message);
    return (data ?? []) as AnalyticsWebsiteRow[];
  }

  async findStudentLiveWatching(studentId: string): Promise<StudentLiveWatchingInfo | null> {
    const { data: activeSess, error: sessErr } = await this.db
      .from('sessions')
      .select('id, computer_id')
      .eq('student_id', studentId)
      .eq('status', 'active')
      .order('login_time', { ascending: false })
      .limit(1)
      .maybeSingle();

    if (sessErr) throw new Error(sessErr.message);
    if (!activeSess) return null;

    const { data: comp, error: compErr } = await this.db
      .from('computers')
      .select('pc_name, active_app, active_window_title, active_domain')
      .eq('id', activeSess.computer_id as string)
      .maybeSingle();

    if (compErr) throw new Error(compErr.message);
    if (!comp) return null;

    return {
      pc_name: (comp.pc_name as string) ?? 'LAB-PC',
      active_app: (comp.active_app as string | null) ?? null,
      active_window_title: (comp.active_window_title as string | null) ?? null,
      active_domain: (comp.active_domain as string | null) ?? null,
    };
  }
}
