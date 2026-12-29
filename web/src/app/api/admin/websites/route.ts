import { z } from 'zod';
import { handleAdminRequest } from '@/lib/adminHttp';
import { clearBlocklistHashCache } from '@/lib/supabaseHotCache';
import { SupabaseWebsiteRepository } from '@/lib/supabaseWebsiteRepo';
import { addBlockedWebsite } from '@/lib/websiteBlockService';

const createSchema = z.object({
  domain_or_url: z.string().trim().min(3, 'Enter a valid domain or URL.').max(255),
  include_subdomains: z.boolean().default(true),
  scope: z.enum(['global', 'computer']).default('global'),
  computer_id: z.string().uuid().nullable().optional(),
  reason: z.string().max(200).nullable().optional(),
});

export async function GET() {
  return handleAdminRequest(async () => {
    const repo = new SupabaseWebsiteRepository();
    return repo.listAllRules();
  });
}

export async function POST(request: Request) {
  return handleAdminRequest(async () => {
    const body = createSchema.parse(await request.json());
    const repo = new SupabaseWebsiteRepository();
    const created = await addBlockedWebsite(repo, {
      domain_or_url: body.domain_or_url,
      include_subdomains: body.include_subdomains,
      scope: body.scope,
      computer_id: body.computer_id ?? null,
      reason: body.reason ?? null,
    });
    clearBlocklistHashCache();
    return { rule: created };
  });
}
