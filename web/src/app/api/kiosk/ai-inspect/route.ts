import { z } from 'zod';
import { inspectScreenForAiGuard } from '@/lib/aiGuardService';
import { handleKioskRequest } from '@/lib/kioskHttp';
import { OpenRouterVisionEvaluator } from '@/lib/openRouterVision';
import { SupabaseAiGuardRepository } from '@/lib/supabaseAiGuardRepo';

const aiInspectSchema = z.object({
  session_id: z.string().uuid('Invalid session ID.'),
  active_app: z.string().max(120).nullable().optional(),
  active_window_title: z.string().max(220).nullable().optional(),
  active_domain: z.string().max(200).nullable().optional(),
  screenshot_data_url: z
    .string()
    .min(30)
    .max(600_000)
    .refine((v) => v.startsWith('data:image/'), 'Invalid image data URL.'),
});

export async function POST(request: Request) {
  return handleKioskRequest(request, async ({ computer }) => {
    const body = aiInspectSchema.parse(await request.json());
    const repo = new SupabaseAiGuardRepository();
    const vision = new OpenRouterVisionEvaluator();
    return inspectScreenForAiGuard(
      repo,
      vision,
      computer.id,
      {
        session_id: body.session_id,
        active_app: body.active_app ?? null,
        active_window_title: body.active_window_title ?? null,
        active_domain: body.active_domain ?? null,
        screenshot_data_url: body.screenshot_data_url,
      },
      process.env.OPENROUTER_API_KEY
    );
  });
}
