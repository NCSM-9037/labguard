import { getSupabaseAdmin } from './supabaseAdmin';
import type { LogoutReason } from './kioskTypes';
import type { AppUsageEntry, WebsiteUsageEntry } from './monitoringTypes';
import { computeSessionDurationSeconds } from './sessionHistoryService';
import { decodeTitleHistory } from './titleHistory';
import type {
  SessionHistoryDetail,
  SessionHistoryFilters,
  SessionHistoryItem,
  SessionHistoryRepository,
} from './sessionHistoryTypes';

export class SupabaseSessionHistoryRepository implements SessionHistoryRepository {
  private get db() {
    return getSupabaseAdmin();
  }

  async querySessions(filters: SessionHistoryFilters) {
    const [batchesRes, computersRes] = await Promise.all([
      this.db.from('batches').select('id, name').order('name', { ascending: true }),
      this.db.from('computers').select('id, pc_name').order('pc_name', { ascending: true }),
    ]);

    let query = this.db
      .from('sessions')
      .select(
        'id, student_id, computer_id, login_time, logout_time, last_seen_at, status, logout_reason, students!inner(full_name, roll_no, batch_id, batches(name)), computers!sessions_computer_id_fkey(pc_name)',
        { count: 'exact' }
      )
      .order('login_time', { ascending: false });

    if (filters.computer_id) {
      query = query.eq('computer_id', filters.computer_id);
    }
    if (filters.reason) {
      query = query.eq('logout_reason', filters.reason);
    }
    if (filters.batch_id) {
      query = query.eq('students.batch_id', filters.batch_id);
    }
    if (filters.from) {
      query = query.gte('login_time', `${filters.from}T00:00:00.000Z`);
    }
    if (filters.to) {
      query = query.lte('login_time', `${filters.to}T23:59:59.999Z`);
    }
    if (filters.q) {
      const safeQ = filters.q.replace(/[%_,]/g, '');
      if (safeQ) {
        query = query.or(`full_name.ilike.%${safeQ}%,roll_no.ilike.%${safeQ}%`, {
          referencedTable: 'students',
        });
      }
    }

    const fromIdx = (filters.page - 1) * filters.page_size;
    const toIdx = fromIdx + filters.page_size - 1;
    const { data, count, error } = await query.range(fromIdx, toIdx);
    if (error) throw new Error(error.message);

    const now = new Date();
    const items: SessionHistoryItem[] = (data ?? []).map((row: Record<string, unknown>) =>
      this.mapRow(row, now)
    );

    return {
      items,
      total: count ?? items.length,
      batches: (batchesRes.data ?? []) as Array<{ id: string; name: string }>,
      computers: (computersRes.data ?? []) as Array<{ id: string; pc_name: string }>,
    };
  }

  async getSessionDetail(sessionId: string): Promise<SessionHistoryDetail | null> {
    const [sessRes, appsRes, webRes] = await Promise.all([
      this.db
        .from('sessions')
        .select(
          'id, student_id, computer_id, login_time, logout_time, last_seen_at, status, logout_reason, students(full_name, roll_no, batch_id, batches(name)), computers!sessions_computer_id_fkey(pc_name)'
        )
        .eq('id', sessionId)
        .maybeSingle(),
      this.db
        .from('session_app_usage')
        .select('app_name, total_seconds, last_used_at')
        .eq('session_id', sessionId)
        .order('total_seconds', { ascending: false }),
      this.db
        .from('session_website_usage')
        .select('domain, last_title, total_seconds, last_visited_at')
        .eq('session_id', sessionId)
        .order('total_seconds', { ascending: false }),
    ]);

    if (sessRes.error) throw new Error(sessRes.error.message);
    if (!sessRes.data) return null;

    const websiteUsage: WebsiteUsageEntry[] = (webRes.data ?? []).map((row: Record<string, unknown>) => {
      const totalSeconds = row.total_seconds as number;
      const lastVisitedAt = row.last_visited_at as string;
      const decoded = decodeTitleHistory(
        (row.last_title as string | null) ?? null,
        totalSeconds,
        lastVisitedAt
      );
      return {
        domain: row.domain as string,
        last_title: decoded.latestTitle,
        watched_titles: decoded.watchedTitles,
        total_seconds: totalSeconds,
        last_visited_at: lastVisitedAt,
      };
    });

    return {
      session: this.mapRow(sessRes.data as Record<string, unknown>, new Date()),
      app_usage: (appsRes.data ?? []) as AppUsageEntry[],
      website_usage: websiteUsage,
    };
  }

  async recoverSessionAsUnexpectedShutdown(
    sessionId: string,
    computerId: string,
    nowIso: string
  ) {
    const { data: existing, error: selErr } = await this.db
      .from('sessions')
      .select('id, student_id, status, logout_reason, last_seen_at')
      .eq('id', sessionId)
      .eq('computer_id', computerId)
      .maybeSingle();

    if (selErr) throw new Error(selErr.message);
    if (!existing) return null;

    const canRecover =
      existing.status === 'active' || existing.logout_reason === 'disconnect';
    if (!canRecover) return null;

    const logoutAt = (existing.last_seen_at as string | null) ?? nowIso;
    const { error: updErr } = await this.db
      .from('sessions')
      .update({
        status: 'closed',
        logout_time: logoutAt,
        logout_reason: 'unexpected_shutdown',
      })
      .eq('id', sessionId);

    if (updErr) throw new Error(updErr.message);
    return { id: existing.id as string, student_id: existing.student_id as string };
  }

  async writeAuditLog(
    actorType: 'admin' | 'student' | 'computer' | 'system',
    actorId: string,
    action: string,
    details: Record<string, unknown>
  ) {
    const { error } = await this.db.from('audit_logs').insert({
      actor_type: actorType,
      actor_id: actorId,
      action,
      details,
    });
    if (error) throw new Error(error.message);
  }

  private mapRow(row: Record<string, unknown>, now: Date): SessionHistoryItem {
    const stu = row.students as {
      full_name?: string;
      roll_no?: string;
      batch_id?: string;
      batches?: { name?: string } | null;
    } | null;
    const comp = row.computers as { pc_name?: string } | null;
    const loginTime = row.login_time as string;
    const logoutTime = (row.logout_time as string | null) ?? null;
    const lastSeenAt = row.last_seen_at as string;

    return {
      id: row.id as string,
      student_id: row.student_id as string,
      student_name: stu?.full_name ?? 'Unknown Student',
      student_roll_no: stu?.roll_no ?? '-',
      batch_id: stu?.batch_id ?? '',
      batch_name: stu?.batches?.name ?? '-',
      computer_id: row.computer_id as string,
      pc_name: comp?.pc_name ?? 'Unknown PC',
      login_time: loginTime,
      logout_time: logoutTime,
      last_seen_at: lastSeenAt,
      duration_seconds: computeSessionDurationSeconds(loginTime, logoutTime, lastSeenAt, now),
      status: row.status as 'active' | 'closed',
      logout_reason: (row.logout_reason as LogoutReason | null) ?? null,
    };
  }
}
