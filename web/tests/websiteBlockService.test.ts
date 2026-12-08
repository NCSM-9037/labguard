import { describe, expect, it } from 'vitest';
import { KioskServiceError } from '@/lib/kioskService';
import {
  addBlockedWebsite,
  computeBlocklistHash,
  getComputerBlocklistPayload,
  normalizeBlockedDomain,
  removeBlockedWebsite,
} from '@/lib/websiteBlockService';
import type {
  BlockScope,
  BlockedWebsiteRecord,
  WebsiteBlockRepository,
} from '@/lib/websiteBlockTypes';

class InMemoryWebsiteRepo implements WebsiteBlockRepository {
  rules: BlockedWebsiteRecord[] = [];
  audits: Array<{ action: string }> = [];

  async listAllRules() {
    return {
      rules: this.rules.map((r) => ({ ...r, pc_name: r.computer_id ? 'LAB-PC-01' : null })),
      computers: [{ id: 'pc-1', pc_name: 'LAB-PC-01' }],
    };
  }

  async findDuplicateRule(domain: string, scope: BlockScope, computerId: string | null) {
    return (
      this.rules.find(
        (r) =>
          r.domain === domain &&
          r.scope === scope &&
          r.computer_id === computerId &&
          r.is_active
      ) ?? null
    );
  }

  async createRule(input: {
    domain: string;
    include_subdomains: boolean;
    scope: BlockScope;
    computer_id: string | null;
    reason: string | null;
    nowIso: string;
  }) {
    const rec: BlockedWebsiteRecord = {
      id: `rule-${this.rules.length + 1}`,
      domain: input.domain,
      include_subdomains: input.include_subdomains,
      scope: input.scope,
      computer_id: input.computer_id,
      reason: input.reason,
      is_active: true,
      created_at: input.nowIso,
    };
    this.rules.push(rec);
    return rec;
  }

  async deleteRule(id: string) {
    const idx = this.rules.findIndex((r) => r.id === id);
    if (idx === -1) return null;
    const [removed] = this.rules.splice(idx, 1);
    return removed;
  }

  async listEffectiveRulesForComputer(computerId: string) {
    return this.rules
      .filter((r) => r.is_active && (r.scope === 'global' || r.computer_id === computerId))
      .map((r) => ({ domain: r.domain, include_subdomains: r.include_subdomains }));
  }

  async writeAuditLog(_a: string, _b: string, action: string) {
    this.audits.push({ action });
  }
}

describe('Feature 6: Website Blocking Service', () => {
  it('normalizes URLs/domains and blocks protected infrastructure domains', () => {
    expect(normalizeBlockedDomain('https://www.youtube.com/watch?v=123')).toBe('youtube.com');
    expect(normalizeBlockedDomain('shorts.youtube.com')).toBe('shorts.youtube.com');

    expect(() => normalizeBlockedDomain('http://localhost:3000')).toThrow(KioskServiceError);
    expect(() => normalizeBlockedDomain('myproject.supabase.co')).toThrow(KioskServiceError);
    expect(() => normalizeBlockedDomain('labguard.vercel.app')).toThrow(KioskServiceError);
  });

  it('supports global and computer-specific rules, hash changes, and removal', async () => {
    const repo = new InMemoryWebsiteRepo();
    const g = await addBlockedWebsite(repo, {
      domain_or_url: 'https://instagram.com',
      include_subdomains: true,
      scope: 'global',
      computer_id: null,
    });
    await addBlockedWebsite(repo, {
      domain_or_url: 'gaming.example.com',
      include_subdomains: false,
      scope: 'computer',
      computer_id: 'pc-1',
    });

    const pc1 = await getComputerBlocklistPayload(repo, 'pc-1');
    const pc2 = await getComputerBlocklistPayload(repo, 'pc-2');
    expect(pc1.rules).toHaveLength(2);
    expect(pc2.rules).toHaveLength(1);
    expect(pc1.rules_hash).not.toBe(pc2.rules_hash);

    // Duplicate rejected
    await expect(
      addBlockedWebsite(repo, {
        domain_or_url: 'instagram.com',
        include_subdomains: true,
        scope: 'global',
        computer_id: null,
      })
    ).rejects.toMatchObject({ statusCode: 409, code: 'RULE_EXISTS' });

    await removeBlockedWebsite(repo, g.id);
    const pc2After = await getComputerBlocklistPayload(repo, 'pc-2');
    expect(pc2After.rules).toHaveLength(0);
    expect(computeBlocklistHash([])).not.toBe(pc2.rules_hash);
  });
});
