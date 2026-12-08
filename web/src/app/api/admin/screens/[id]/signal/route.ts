import { z } from 'zod';
import { handleAdminRequest } from '@/lib/adminHttp';
import { applyAdminSignal } from '@/lib/screenStreamService';
import { SupabaseScreenStreamRepository } from '@/lib/supabaseScreenStreamRepo';

const candidateSchema = z.object({
  candidate: z.string(),
  sdpMid: z.string().nullable().optional(),
  sdpMLineIndex: z.number().int().nullable().optional(),
});

const signalSchema = z.object({
  answer_sdp: z
    .object({
      type: z.enum(['offer', 'answer']),
      sdp: z.string().min(1),
    })
    .optional(),
  admin_ice_candidates: z.array(candidateSchema).optional(),
  status: z.enum(['pending', 'signaling', 'webrtc_live', 'fallback_live', 'closed']).optional(),
});

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  return handleAdminRequest(async () => {
    const { id } = await context.params;
    const body = signalSchema.parse(await request.json());
    const repo = new SupabaseScreenStreamRepository();
    const session = await applyAdminSignal(repo, id, body);
    return { session };
  });
}
