import { handleAdminRequest } from '@/lib/adminHttp';
import { unsuspendStudentAccount } from '@/lib/studentSuspensionService';
import { SupabaseStudentRepository } from '@/lib/supabaseStudentRepo';

export async function POST(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  return handleAdminRequest(async () => {
    const { id } = await context.params;
    const repo = new SupabaseStudentRepository();
    return unsuspendStudentAccount(repo, id);
  });
}
