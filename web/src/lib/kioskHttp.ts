import { NextResponse } from 'next/server';
import { z } from 'zod';
import { extractBearerToken, hashMachineToken } from './security';
import { KioskServiceError, authenticateMachine } from './kioskService';
import {
  getCachedComputerByTokenHash,
  setCachedComputerByTokenHash,
} from './supabaseHotCache';
import { SupabaseKioskRepository } from './supabaseKioskRepo';
import type { ComputerRecord, KioskRepository } from './kioskTypes';

/**
 * Shared wrapper for kiosk machine-authenticated routes to avoid duplicate error handling.
 */
export async function handleKioskRequest(
  request: Request,
  handler: (ctx: { repo: KioskRepository; computer: ComputerRecord }) => Promise<unknown>
): Promise<NextResponse> {
  try {
    const repo = new SupabaseKioskRepository();
    const rawToken = extractBearerToken(request.headers.get('authorization'));
    let computer: ComputerRecord | null = null;
    if (rawToken) {
      const tokenHash = hashMachineToken(rawToken);
      computer = getCachedComputerByTokenHash(tokenHash);
      if (!computer) {
        computer = await authenticateMachine(repo, rawToken);
        setCachedComputerByTokenHash(tokenHash, computer);
      }
    } else {
      computer = await authenticateMachine(repo, rawToken);
    }
    const result = await handler({ repo, computer });
    return NextResponse.json(result, { status: 200 });
  } catch (err) {
    if (err instanceof KioskServiceError) {
      return NextResponse.json(
        { error: err.message, code: err.code },
        { status: err.statusCode }
      );
    }
    if (err instanceof z.ZodError) {
      return NextResponse.json(
        { error: err.issues[0]?.message ?? 'Invalid request payload.', code: 'VALIDATION_ERROR' },
        { status: 400 }
      );
    }
    const message = err instanceof Error ? err.message : 'Internal server error.';
    return NextResponse.json({ error: message, code: 'INTERNAL_ERROR' }, { status: 500 });
  }
}
