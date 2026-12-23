import { z } from 'zod';
import { handleKioskRequest } from '@/lib/kioskHttp';
import { recordHeartbeat } from '@/lib/kioskService';
import { getSessionPermissionStatus } from '@/lib/permissionService';
import { SupabasePermissionRepository } from '@/lib/supabasePermissionRepo';
import { getActiveScreenWatchForComputer } from '@/lib/screenStreamService';
import { SupabaseScreenStreamRepository } from '@/lib/supabaseScreenStreamRepo';
import { getComputerSchedulesPayload } from '@/lib/scheduleService';
import { SupabaseScheduleRepository } from '@/lib/supabaseScheduleRepo';
import { consumePendingForceShutdown } from '@/lib/forceShutdownService';
import { SupabaseForceShutdownRepository } from '@/lib/supabaseForceShutdownRepo';
import { SupabaseWebsiteRepository } from '@/lib/supabaseWebsiteRepo';
import { getComputerBlocklistPayload } from '@/lib/websiteBlockService';

const heartbeatSchema = z.object({
  session_id: z.string().uuid().nullish(),
});

export async function POST(request: Request) {
  return handleKioskRequest(request, async ({ repo, computer }) => {
    const raw = await request.text();
    const body = raw ? heartbeatSchema.parse(JSON.parse(raw)) : {};
    const hb = await recordHeartbeat(repo, computer, body.session_id ?? undefined);

    let active_permissions: Array<{ id: string; resource_type: string; expires_at: string }> = [];
    if (body.session_id && !hb.force_logout) {
      const permRepo = new SupabasePermissionRepository();
      const status = await getSessionPermissionStatus(permRepo, computer.id, body.session_id);
      active_permissions = status.active_grants;
    }

    const [blocklist, schedulePayload, screenWatch, forceShutdown] = await Promise.all([
      getComputerBlocklistPayload(new SupabaseWebsiteRepository(), computer.id),
      getComputerSchedulesPayload(new SupabaseScheduleRepository(), computer.id),
      getActiveScreenWatchForComputer(new SupabaseScreenStreamRepository(), computer.id),
      consumePendingForceShutdown(new SupabaseForceShutdownRepository(), computer.id),
    ]);

    return {
      ...hb,
      force_shutdown: forceShutdown,
      active_permissions,
      blocklist_hash: blocklist.rules_hash,
      schedules_hash: schedulePayload.schedules_hash,
      active_screen_watch: screenWatch,
    };
  });
}
