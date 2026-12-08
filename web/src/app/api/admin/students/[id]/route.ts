import { handleAdminRequest } from '@/lib/adminHttp';
import { removeStudent } from '@/lib/studentManagementService';
import { SupabaseStudentManagementRepository } from '@/lib/supabaseStudentManagementRepo';

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  return handleAdminRequest(async () => {
    const { id } = await context.params;
    const repo = new SupabaseStudentManagementRepository();
    const student = await removeStudent(repo, id);
    return { student };
  });
}
