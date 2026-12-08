import { handleAdminRequest } from '@/lib/adminHttp';
import { listAdminPermissions } from '@/lib/permissionService';
import { SupabasePermissionRepository } from '@/lib/supabasePermissionRepo';

export async function GET() {
  return handleAdminRequest(async () => {
    const repo = new SupabasePermissionRepository();
    const items = await listAdminPermissions(repo);
    return { items };
  });
}
