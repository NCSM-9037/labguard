import { z } from 'zod';
import { handleKioskRequest } from '@/lib/kioskHttp';
import { recordSessionTelemetry } from '@/lib/monitoringService';
import { SupabaseMonitoringRepository } from '@/lib/supabaseMonitoringRepo';

const telemetrySchema = z.object({
  session_id: z.string().uuid(),
  active_app: z.string().max(120).nullable().optional(),
  active_window_title: z.string().max(200).nullable().optional(),
  active_domain: z.string().max(200).nullable().optional(),
  running_apps: z.array(z.string().max(120)).max(50).default([]),
  app_deltas: z
    .array(z.object({ app_name: z.string().max(120), seconds: z.number().int().min(1).max(300) }))
    .max(50)
    .default([]),
  website_deltas: z
    .array(
      z.object({
        domain: z.string().max(200),
        title: z.string().max(160).nullable().optional(),
        seconds: z.number().int().min(1).max(300),
      })
    )
    .max(50)
    .default([]),
  last_activity_at: z.string().datetime({ offset: true }).optional(),
});

export async function POST(request: Request) {
  return handleKioskRequest(request, async ({ computer }) => {
    const body = telemetrySchema.parse(await request.json());
    const repo = new SupabaseMonitoringRepository();
    return recordSessionTelemetry(repo, computer.id, {
      session_id: body.session_id,
      active_app: body.active_app ?? null,
      active_window_title: body.active_window_title ?? null,
      active_domain: body.active_domain ?? null,
      running_apps: body.running_apps,
      app_deltas: body.app_deltas,
      website_deltas: body.website_deltas,
      last_activity_at: body.last_activity_at ?? new Date().toISOString(),
    });
  });
}
