import { getSupabaseAdmin } from './supabaseAdmin';
import type {
  BlockScope,
  BlockedWebsiteRecord,
  BlockedWebsiteView,
  MachineBlockRule,
  WebsiteBlockRepository,
} from './websiteBlockTypes';

export class SupabaseWebsiteRepository implements WebsiteBlockRepository {
  private get db() {
    return getSupabaseAdmin();
  }

  async listAllRules(): Promise<{
    rules: BlockedWebsiteView[];
    computers: Array<{ id: string; pc_name: string }>;
  }> {
    const [rulesRes, pcsRes] = await Promise.all([
      this.db
        .from('blocked_websites')
        .select('*, computers(pc_name)')
        .eq('is_active', true)
        .order('created_at', { ascending: false }),
      this.db.from('computers').select('id, pc_name').order('pc_name', { ascending: true }),
    ]);

    if (rulesRes.error) throw new Error(rulesRes.error.message);
    if (pcsRes.error) throw new Error(pcsRes.error.message);

    const rules: BlockedWebsiteView[] = (rulesRes.data ?? []).map((row: Record<string, unknown>) => {
      const comp = row.computers as { pc_name?: string } | null;
      return {
        id: row.id as string,
        domain: row.domain as string,
        include_subdomains: Boolean(row.include_subdomains),
        scope: row.scope as BlockScope,
        computer_id: (row.computer_id as string | null) ?? null,
        reason: (row.reason as string | null) ?? null,
        is_active: Boolean(row.is_active),
        created_at: row.created_at as string,
        pc_name: comp?.pc_name ?? null,
      };
    });

    return {
      rules,
      computers: (pcsRes.data ?? []) as Array<{ id: string; pc_name: string }>,
    };
  }

  async findDuplicateRule(
    domain: string,
    scope: BlockScope,
    computerId: string | null
  ): Promise<BlockedWebsiteRecord | null> {
    let query = this.db
      .from('blocked_websites')
      .select('*')
      .eq('domain', domain)
      .eq('scope', scope)
      .eq('is_active', true);

    query = computerId ? query.eq('computer_id', computerId) : query.is('computer_id', null);

    const { data, error } = await query.maybeSingle();
    if (error) throw new Error(error.message);
    return data as BlockedWebsiteRecord | null;
  }

  async createRule(input: {
    domain: string;
    include_subdomains: boolean;
    scope: BlockScope;
    computer_id: string | null;
    reason: string | null;
    nowIso: string;
  }): Promise<BlockedWebsiteRecord> {
    const { data, error } = await this.db
      .from('blocked_websites')
      .insert({
        domain: input.domain,
        include_subdomains: input.include_subdomains,
        scope: input.scope,
        computer_id: input.computer_id,
        reason: input.reason,
        is_active: true,
        created_at: input.nowIso,
      })
      .select('*')
      .single();

    if (error) throw new Error(error.message);
    return data as BlockedWebsiteRecord;
  }

  async deleteRule(id: string): Promise<BlockedWebsiteRecord | null> {
    const { data, error } = await this.db
      .from('blocked_websites')
      .delete()
      .eq('id', id)
      .select('*')
      .maybeSingle();

    if (error) throw new Error(error.message);
    return data as BlockedWebsiteRecord | null;
  }

  async listEffectiveRulesForComputer(computerId: string): Promise<MachineBlockRule[]> {
    const { data, error } = await this.db
      .from('blocked_websites')
      .select('domain, include_subdomains')
      .eq('is_active', true)
      .or(`scope.eq.global,computer_id.eq.${computerId}`);

    if (error) throw new Error(error.message);

    // Deduplicate if both global and computer-specific exist (preferring include_subdomains=true)
    const map = new Map<string, boolean>();
    for (const row of data ?? []) {
      const dom = row.domain as string;
      const sub = Boolean(row.include_subdomains);
      map.set(dom, (map.get(dom) ?? false) || sub);
    }

    return Array.from(map.entries())
      .map(([domain, include_subdomains]) => ({ domain, include_subdomains }))
      .sort((a, b) => a.domain.localeCompare(b.domain));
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
