import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireAdminOr401 } from './adminAuth';
import { KioskServiceError } from './kioskService';

/**
 * Shared wrapper for Admin-authenticated API routes.
 */
export async function handleAdminRequest(
  handler: () => Promise<unknown>
): Promise<NextResponse> {
  try {
    const unauthorized = await requireAdminOr401();
    if (unauthorized) return unauthorized;

    const result = await handler();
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
