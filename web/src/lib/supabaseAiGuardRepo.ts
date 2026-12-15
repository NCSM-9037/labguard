import { getSupabaseAdmin } from './supabaseAdmin';
import type {
  ActiveSessionContextForAi,
  AiGuardConfig,
  AiGuardRepository,
  AiSuspensionRecommendation,
} from './aiGuardTypes';

const ACTION_CONFIG = 'ai_guard_config';
const ACTION_RECOMMENDATION = 'ai_suspension_recommendation';

export class SupabaseAiGuardRepository implements AiGuardRepository {
  private get db() {
    return getSupabaseAdmin();
  }

  async getConfig(): Promise<AiGuardConfig | null> {
    const { data, error } = await this.db
      .from('audit_logs')
      .select('details')
      .eq('action', ACTION_CONFIG)
      .order('created_at', { ascending: false })
      .limit(1);

    if (error) throw new Error(error.message);
    const row = data?.[0];
    if (!row?.details) return null;
    return row.details as AiGuardConfig;
  }

  async saveConfig(config: AiGuardConfig, nowIso: string): Promise<void> {
    const { error } = await this.db.from('audit_logs').insert({
      actor_type: 'admin',
      actor_id: 'admin',
      action: ACTION_CONFIG,
      details: { ...config, updated_at: nowIso },
    });
    if (error) throw new Error(error.message);
  }

  async findActiveSessionContext(
    sessionId: string,
    computerId: string
  ): Promise<ActiveSessionContextForAi | null> {
    const { data, error } = await this.db
      .from('sessions')
      .select(
        'id, student_id, computer_id, students(full_name, roll_no, batches(name)), computers!sessions_computer_id_fkey(pc_name)'
      )
      .eq('id', sessionId)
      .eq('computer_id', computerId)
      .eq('status', 'active')
      .limit(1);

    if (error) throw new Error(error.message);
    const row = data?.[0] as Record<string, unknown> | undefined;
    if (!row) return null;

    const stu = row.students as {
      full_name?: string;
      roll_no?: string;
      batches?: { name?: string } | null;
    } | null;
    const comp = row.computers as { pc_name?: string } | null;

    return {
      session_id: row.id as string,
      student_id: row.student_id as string,
      student_name: stu?.full_name ?? 'Unknown Student',
      roll_no: stu?.roll_no ?? '-',
      batch_name: stu?.batches?.name ?? '-',
      computer_id: row.computer_id as string,
      pc_name: comp?.pc_name ?? 'LAB-PC',
    };
  }

  async listRecommendations(limit = 80): Promise<AiSuspensionRecommendation[]> {
    const { data, error } = await this.db
      .from('audit_logs')
      .select('id, details, created_at')
      .eq('action', ACTION_RECOMMENDATION)
      .order('created_at', { ascending: false })
      .limit(limit);

    if (error) throw new Error(error.message);
    return (data ?? []).map((row) =>
      this.mapRecommendationRow(row as { id: string; details: Record<string, unknown>; created_at: string })
    );
  }

  async getRecommendationById(id: string): Promise<AiSuspensionRecommendation | null> {
    const { data, error } = await this.db
      .from('audit_logs')
      .select('id, details, created_at')
      .eq('id', id)
      .eq('action', ACTION_RECOMMENDATION)
      .maybeSingle();

    if (error) throw new Error(error.message);
    if (!data) return null;
    return this.mapRecommendationRow(data as { id: string; details: Record<string, unknown>; created_at: string });
  }

  async findRecentPendingDuplicate(
    sessionId: string,
    titleOrDomainKey: string,
    sinceIso: string
  ): Promise<AiSuspensionRecommendation | null> {
    const { data, error } = await this.db
      .from('audit_logs')
      .select('id, details, created_at')
      .eq('action', ACTION_RECOMMENDATION)
      .gte('created_at', sinceIso)
      .order('created_at', { ascending: false })
      .limit(20);

    if (error) throw new Error(error.message);
    for (const raw of data ?? []) {
      const rec = this.mapRecommendationRow(
        raw as { id: string; details: Record<string, unknown>; created_at: string }
      );
      if (rec.status !== 'pending' || rec.session_id !== sessionId) continue;
      const recKey = (rec.active_window_title || rec.active_domain || rec.active_app || 'unknown')
        .trim()
        .toLowerCase();
      if (recKey === titleOrDomainKey) {
        return rec;
      }
    }
    return null;
  }

  async createRecommendation(
    rec: Omit<AiSuspensionRecommendation, 'id' | 'created_at'>
  ): Promise<AiSuspensionRecommendation> {
    const { data, error } = await this.db
      .from('audit_logs')
      .insert({
        actor_type: 'system',
        actor_id: rec.student_id,
        action: ACTION_RECOMMENDATION,
        details: rec,
      })
      .select('id, details, created_at')
      .single();

    if (error) throw new Error(error.message);
    return this.mapRecommendationRow(data as { id: string; details: Record<string, unknown>; created_at: string });
  }

  async updateRecommendation(rec: AiSuspensionRecommendation): Promise<void> {
    const { id, created_at: _c, ...details } = rec;
    const { error } = await this.db
      .from('audit_logs')
      .update({ details })
      .eq('id', id)
      .eq('action', ACTION_RECOMMENDATION);

    if (error) throw new Error(error.message);
  }

  private mapRecommendationRow(row: {
    id: string;
    details: Record<string, unknown>;
    created_at: string;
  }): AiSuspensionRecommendation {
    const d = row.details ?? {};
    return {
      id: row.id,
      status: (d.status as AiSuspensionRecommendation['status']) ?? 'pending',
      student_id: (d.student_id as string) ?? '',
      student_name: (d.student_name as string) ?? 'Unknown Student',
      roll_no: (d.roll_no as string) ?? '-',
      batch_name: (d.batch_name as string) ?? '-',
      computer_id: (d.computer_id as string) ?? '',
      pc_name: (d.pc_name as string) ?? 'LAB-PC',
      session_id: (d.session_id as string) ?? '',
      active_app: (d.active_app as string | null) ?? null,
      active_window_title: (d.active_window_title as string | null) ?? null,
      active_domain: (d.active_domain as string | null) ?? null,
      ai_reason: (d.ai_reason as string) ?? 'Policy violation flagged by AI.',
      confidence: typeof d.confidence === 'number' ? d.confidence : 80,
      recommended_unit: d.recommended_unit === 'hours' ? 'hours' : 'days',
      recommended_value: typeof d.recommended_value === 'number' ? d.recommended_value : 2,
      screenshot_data_url: (d.screenshot_data_url as string | null) ?? null,
      model_used: (d.model_used as string) ?? 'openrouter/free',
      created_at: row.created_at,
      decided_at: (d.decided_at as string | null) ?? null,
      decided_unit:
        d.decided_unit === 'hours' || d.decided_unit === 'days' ? d.decided_unit : null,
      decided_value: typeof d.decided_value === 'number' ? d.decided_value : null,
    };
  }
}
