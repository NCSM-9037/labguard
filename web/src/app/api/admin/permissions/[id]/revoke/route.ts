import { handleAdminRequest } from '@/lib/adminHttp';
import { revokeActivePermission } from '@/lib/permissionService';
import { SupabasePermissionRepository } from '@/lib/supabasePermissionRepo';

export async function POST(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  return handleAdminRequest(async () => {
    const { id } = await context.params;
    const repo = new SupabasePermissionRepository();
    const updated = await revokeActivePermission(repo, id);
    return { item: updated };
  });
}
