export type BlockScope = 'global' | 'computer';

export interface BlockedWebsiteRecord {
  id: string;
  domain: string;
  include_subdomains: boolean;
  scope: BlockScope;
  computer_id: string | null;
  reason: string | null;
  is_active: boolean;
  created_at: string;
}

export interface BlockedWebsiteView extends BlockedWebsiteRecord {
  pc_name: string | null;
}

export interface MachineBlockRule {
  domain: string;
  include_subdomains: boolean;
}

export interface WebsiteBlockRepository {
  listAllRules(): Promise<{
    rules: BlockedWebsiteView[];
    computers: Array<{ id: string; pc_name: string }>;
  }>;
  findDuplicateRule(
    domain: string,
    scope: BlockScope,
    computerId: string | null
  ): Promise<BlockedWebsiteRecord | null>;
  createRule(input: {
    domain: string;
    include_subdomains: boolean;
    scope: BlockScope;
    computer_id: string | null;
    reason: string | null;
    nowIso: string;
  }): Promise<BlockedWebsiteRecord>;
  deleteRule(id: string): Promise<BlockedWebsiteRecord | null>;
  listEffectiveRulesForComputer(computerId: string): Promise<MachineBlockRule[]>;
  writeAuditLog(
    actorType: 'admin' | 'student' | 'computer' | 'system',
    actorId: string,
    action: string,
    details: Record<string, unknown>
  ): Promise<void>;
}
