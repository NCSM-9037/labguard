import { handleKioskRequest } from '@/lib/kioskHttp';
import { getComputerSchedulesPayload } from '@/lib/scheduleService';
import { SupabaseScheduleRepository } from '@/lib/supabaseScheduleRepo';

export async function GET(request: Request) {
  return handleKioskRequest(request, async ({ computer }) => {
    const repo = new SupabaseScheduleRepository();
    return getComputerSchedulesPayload(repo, computer.id);
  });
}
