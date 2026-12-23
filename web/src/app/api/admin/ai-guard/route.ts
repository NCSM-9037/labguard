import { z } from 'zod';
import { handleAdminRequest } from '@/lib/adminHttp';
import { getAiGuardDashboardData, updateAiGuardConfig } from '@/lib/aiGuardService';
import { SupabaseAiGuardRepository } from '@/lib/supabaseAiGuardRepo';

const updateConfigSchema = z.object({
  enabled: z.boolean(),
  unwanted_rules: z.string().max(2000),
  default_duration_unit: z.enum(['hours', 'days']),
  default_duration_value: z.number().int().min(1).max(365),
  openrouter_model: z.string().min(3).max(120),
  cooldown_seconds: z.number().int().min(15).max(300).optional(),
  openrouter_api_key: z.string().max(200).nullable().optional(),
  clear_api_key: z.boolean().optional(),
});

export async function GET() {
  return handleAdminRequest(async () => {
    const repo = new SupabaseAiGuardRepository();
    return getAiGuardDashboardData(repo, process.env.OPENROUTER_API_KEY);
  });
}

export async function PUT(request: Request) {
  return handleAdminRequest(async () => {
    const body = updateConfigSchema.parse(await request.json());
    const repo = new SupabaseAiGuardRepository();
    const config = await updateAiGuardConfig(repo, body, process.env.OPENROUTER_API_KEY);
    return { ok: true, config };
  });
}
