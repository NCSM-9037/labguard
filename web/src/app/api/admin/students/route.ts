import { z } from 'zod';
import { handleAdminRequest } from '@/lib/adminHttp';
import { MAX_STUDENT_PASSWORD_LENGTH } from '@/lib/security';
import { addSingleStudent } from '@/lib/studentManagementService';
import { listStudentRoster } from '@/lib/studentSuspensionService';
import { SupabaseStudentManagementRepository } from '@/lib/supabaseStudentManagementRepo';
import { SupabaseStudentRepository } from '@/lib/supabaseStudentRepo';

const createStudentSchema = z.object({
  batch_id: z.string().uuid('Select a valid batch.'),
  roll_no: z.string().trim().min(1, 'Roll number is required.').max(40),
  full_name: z.string().trim().min(1, 'Full name is required.').max(120),
  password: z.string().max(MAX_STUDENT_PASSWORD_LENGTH).nullable().optional(),
});

export async function GET() {
  return handleAdminRequest(async () => {
    const repo = new SupabaseStudentRepository();
    return listStudentRoster(repo);
  });
}

export async function POST(request: Request) {
  return handleAdminRequest(async () => {
    const body = createStudentSchema.parse(await request.json());
    const repo = new SupabaseStudentManagementRepository();
    const student = await addSingleStudent(repo, body);
    return { student };
  });
}
