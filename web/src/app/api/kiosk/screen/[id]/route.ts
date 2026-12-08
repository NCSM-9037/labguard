import { z } from 'zod';
import { handleKioskRequest } from '@/lib/kioskHttp';
import { applyKioskSignal, getKioskScreenState } from '@/lib/screenStreamService';
import { SupabaseScreenStreamRepository } from '@/lib/supabaseScreenStreamRepo';

const candidateSchema = z.object({
  candidate: z.string(),
  sdpMid: z.string().nullable().optional(),
  sdpMLineIndex: z.number().int().nullable().optional(),
});

const kioskSignalSchema = z.object({
  offer_sdp: z
    .object({
      type: z.enum(['offer', 'answer']),
      sdp: z.string().min(1),
    })
    .optional(),
  pc_ice_candidates: z.array(candidateSchema).optional(),
  status: z.enum(['pending', 'signaling', 'webrtc_live', 'fallback_live', 'closed']).optional(),
  fallback_frame_data: z.string().max(950_000).nullable().optional(),
  fallback_frame_seq: z.number().int().min(0).optional(),
});

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  return handleKioskRequest(request, async ({ computer }) => {
    const { id } = await context.params;
    const repo = new SupabaseScreenStreamRepository();
    const session = await getKioskScreenState(repo, computer.id, id);
    return { session };
  });
}

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  return handleKioskRequest(request, async ({ computer }) => {
    const { id } = await context.params;
    const body = kioskSignalSchema.parse(await request.json());
    const repo = new SupabaseScreenStreamRepository();
    const session = await applyKioskSignal(repo, computer.id, id, body);
    return { session };
  });
}
