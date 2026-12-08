import crypto from 'node:crypto';
import { KioskServiceError } from './kioskService';
import type {
  BlockScope,
  MachineBlockRule,
  WebsiteBlockRepository,
} from './websiteBlockTypes';

const PROTECTED_HOSTS = ['localhost', '127.0.0.1', '0.0.0.0', 'supabase.co', 'vercel.app'];

/**
 * Extracts and validates a clean lowercase host/domain from user input.
 */
export function normalizeBlockedDomain(rawInput: string): string {
  const trimmed = rawInput.trim().toLowerCase();
  if (!trimmed || trimmed.includes(' ')) {
    throw new KioskServiceError(400, 'INVALID_DOMAIN', 'Enter a valid domain or URL.');
  }

  let host: string;
  try {
    const withScheme = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
    const url = new URL(withScheme);
    host = url.hostname.toLowerCase().replace(/^www\./, '').replace(/\.$/, '');
  } catch {
    throw new KioskServiceError(400, 'INVALID_DOMAIN', 'Could not parse website domain.');
  }

  if (!host || !host.includes('.') || /[^a-z0-9.-]/.test(host)) {
    throw new KioskServiceError(400, 'INVALID_DOMAIN', 'Invalid domain name format.');
  }

  for (const protectedHost of PROTECTED_HOSTS) {
    if (host === protectedHost || host.endsWith(`.${protectedHost}`)) {
      throw new KioskServiceError(
        400,
        'PROTECTED_DOMAIN',
        `Cannot block protected infrastructure domain (${protectedHost}).`
      );
    }
  }

  return host;
}

export function computeBlocklistHash(rules: MachineBlockRule[]): string {
  const canonical = [...rules]
    .sort((a, b) => a.domain.localeCompare(b.domain))
    .map((r) => `${r.domain}:${r.include_subdomains ? 1 : 0}`)
    .join('|');
  return crypto.createHash('sha256').update(canonical, 'utf8').digest('hex').slice(0, 16);
}

export async function addBlockedWebsite(
  repo: WebsiteBlockRepository,
  input: {
    domain_or_url: string;
    include_subdomains: boolean;
    scope: BlockScope;
    computer_id: string | null;
    reason?: string | null;
  },
  now: Date = new Date()
) {
  const domain = normalizeBlockedDomain(input.domain_or_url);
  const computerId = input.scope === 'computer' ? input.computer_id : null;

  if (input.scope === 'computer' && !computerId) {
    throw new KioskServiceError(
      400,
      'COMPUTER_REQUIRED',
      'Select a computer for computer-specific website restrictions.'
    );
  }

  const dup = await repo.findDuplicateRule(domain, input.scope, computerId);
  if (dup) {
    throw new KioskServiceError(
      409,
      'RULE_EXISTS',
      `${domain} is already blocked for this target.`
    );
  }

  const created = await repo.createRule({
    domain,
    include_subdomains: input.include_subdomains,
    scope: input.scope,
    computer_id: computerId,
    reason: input.reason?.trim() || null,
    nowIso: now.toISOString(),
  });

  await repo.writeAuditLog('admin', 'admin', 'website_blocked', {
    rule_id: created.id,
    domain: created.domain,
    include_subdomains: created.include_subdomains,
    scope: created.scope,
    computer_id: created.computer_id,
  });

  return created;
}

export async function removeBlockedWebsite(
  repo: WebsiteBlockRepository,
  ruleId: string
) {
  const deleted = await repo.deleteRule(ruleId);
  if (!deleted) {
    throw new KioskServiceError(404, 'RULE_NOT_FOUND', 'Blocked website rule not found.');
  }

  await repo.writeAuditLog('admin', 'admin', 'website_unblocked', {
    rule_id: deleted.id,
    domain: deleted.domain,
    scope: deleted.scope,
  });

  return deleted;
}

export async function getComputerBlocklistPayload(
  repo: WebsiteBlockRepository,
  computerId: string
) {
  const rules = await repo.listEffectiveRulesForComputer(computerId);
  return {
    rules_hash: computeBlocklistHash(rules),
    rules,
  };
}
