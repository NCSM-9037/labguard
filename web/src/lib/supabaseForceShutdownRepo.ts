import type {
  ForceShutdownRepository,
  PendingForceShutdownRecord,
} from './forceShutdownService';
import { getSupabaseAdmin } from './supabaseAdmin';

const ACTION_FORCE_SHUTDOWN = 'admin_force_shutdown';

export class SupabaseForceShutdownRepository implements ForceShutdownRepository {
  private get db() {
    return getSupabaseAdmin();
  }

  async findComputerById(computerId: string): Promise<{ id: string; pc_name: string } | null> {
    const { data, error } = await this.db
      .from('computers')
      .select('id, pc_name')
      .eq('id', computerId)
      .maybeSingle();

    if (error) throw new Error(error.message);
    return (data as { id: string; pc_name: string } | null) ?? null;
  }

  async closeActiveSessionForShutdown(computerId: string, nowIso: string): Promise<void> {
    const { error: sessErr } = await this.db
      .from('sessions')
      .update({
        status: 'closed',
        logout_time: nowIso,
        last_seen_at: nowIso,
        logout_reason: 'shutdown',
      })
      .eq('computer_id', computerId)
      .eq('status', 'active');

    if (sessErr) throw new Error(sessErr.message);

    const { error: compErr } = await this.db
      .from('computers')
      .update({
        status: 'locked',
        active_session_id: null,
        active_app: null,
        active_window_title: null,
        active_domain: null,
        running_apps: [],
      })
      .eq('id', computerId);

    if (compErr) throw new Error(compErr.message);
  }

  async listPendingForComputer(computerId: string): Promise<PendingForceShutdownRecord[]> {
    const { data, error } = await this.db
      .from('audit_logs')
      .select('id, details, created_at')
      .eq('action', ACTION_FORCE_SHUTDOWN)
      .eq('actor_id', computerId)
      .order('created_at', { ascending: false })
      .limit(10);

    if (error) throw new Error(error.message);

    const results: PendingForceShutdownRecord[] = [];
    for (const row of data ?? []) {
      const d = (row.details as Record<string, unknown> | null) ?? {};
      if (d.status !== 'pending') continue;
      results.push({
        id: row.id as string,
        computer_id: (d.computer_id as string) ?? computerId,
        pc_name: (d.pc_name as string) ?? 'LAB-PC',
        status: 'pending',
        requested_at: (d.requested_at as string) ?? (row.created_at as string),
        acked_at: (d.acked_at as string | null) ?? null,
      });
    }
    return results;
  }

  async createPendingShutdown(
    computerId: string,
    pcName: string,
    nowIso: string
  ): Promise<PendingForceShutdownRecord> {
    const details = {
      computer_id: computerId,
      pc_name: pcName,
      status: 'pending' as const,
      requested_at: nowIso,
      acked_at: null,
    };

    const { data, error } = await this.db
      .from('audit_logs')
      .insert({
        actor_type: 'admin',
        actor_id: computerId,
        action: ACTION_FORCE_SHUTDOWN,
        details,
      })
      .select('id, created_at')
      .single();

    if (error) throw new Error(error.message);
    return {
      id: data.id as string,
      computer_id: computerId,
      pc_name: pcName,
      status: 'pending',
      requested_at: nowIso,
      acked_at: null,
    };
  }

  async markShutdownRecord(
    id: string,
    status: 'acknowledged' | 'expired',
    computerId: string,
    pcName: string,
    requestedAt: string,
    nowIso: string
  ): Promise<void> {
    const { error } = await this.db
      .from('audit_logs')
      .update({
        details: {
          computer_id: computerId,
          pc_name: pcName,
          status,
          requested_at: requestedAt,
          acked_at: nowIso,
        },
      })
      .eq('id', id)
      .eq('action', ACTION_FORCE_SHUTDOWN);

    if (error) throw new Error(error.message);
  }
}
