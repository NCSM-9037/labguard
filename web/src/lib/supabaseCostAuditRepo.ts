import { getSupabaseAdmin } from './supabaseAdmin';
import type { CostAuditRepository, CostAuditTableCounts } from './costAuditService';

export class SupabaseCostAuditRepository implements CostAuditRepository {
  private get db() {
    return getSupabaseAdmin();
  }

  private async countTable(table: string): Promise<number> {
    const { count, error } = await this.db
      .from(table)
      .select('*', { count: 'exact', head: true });
    if (error) return 0;
    return count ?? 0;
  }

  async closeStaleScreenSessions(cutoffIso: string, nowIso: string): Promise<number> {
    const { data, error } = await this.db
      .from('screen_view_sessions')
      .update({ status: 'closed', fallback_frame_data: null, closed_at: nowIso })
      .neq('status', 'closed')
      .lt('heartbeat_at', cutoffIso)
      .select('id');

    if (error) return 0;
    return data?.length ?? 0;
  }

  async getTableCounts(): Promise<CostAuditTableCounts> {
    const [
      computers,
      students,
      sessions,
      session_app_usage,
      session_website_usage,
      audit_logs,
      backup_logs,
      screen_view_sessions,
    ] = await Promise.all([
      this.countTable('computers'),
      this.countTable('students'),
      this.countTable('sessions'),
      this.countTable('session_app_usage'),
      this.countTable('session_website_usage'),
      this.countTable('audit_logs'),
      this.countTable('backup_logs'),
      this.countTable('screen_view_sessions'),
    ]);

    return {
      computers,
      students,
      sessions,
      session_app_usage,
      session_website_usage,
      audit_logs,
      backup_logs,
      screen_view_sessions,
    };
  }

  async countPrunableSessions(cutoffIso: string): Promise<number> {
    const { count, error } = await this.db
      .from('sessions')
      .select('id', { count: 'exact', head: true })
      .eq('status', 'closed')
      .lt('login_time', cutoffIso);

    if (error) return 0;
    return count ?? 0;
  }
}
