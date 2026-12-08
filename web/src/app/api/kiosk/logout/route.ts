import { z } from 'zod';
import { handleKioskRequest } from '@/lib/kioskHttp';
import { logoutStudentSession } from '@/lib/kioskService';

const logoutSchema = z.object({
  session_id: z.string().uuid('Invalid session ID.'),
  reason: z
    .enum([
      'normal',
      'forced',
      'shutdown',
      'unexpected_shutdown',
      'schedule',
      'idle',
      'disconnect',
      'suspended',
    ])
    .default('normal'),
});

export async function POST(request: Request) {
  return handleKioskRequest(request, async ({ repo, computer }) => {
    const body = logoutSchema.parse(await request.json());
    return logoutStudentSession(repo, computer, body.session_id, body.reason);
  });
}
