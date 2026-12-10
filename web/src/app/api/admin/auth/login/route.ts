import { NextResponse } from 'next/server';
import { z } from 'zod';
import {
  ADMIN_COOKIE_NAME,
  signAdminToken,
} from '@/lib/adminAuth';
import {
  SupabaseAdminPasswordRepository,
  verifyEffectiveAdminPassword,
} from '@/lib/adminPasswordService';

const loginSchema = z.object({
  password: z.string().min(1, 'Admin password is required.'),
});

export async function POST(request: Request) {
  try {
    const body = loginSchema.parse(await request.json());
    const repo = new SupabaseAdminPasswordRepository();
    if (!(await verifyEffectiveAdminPassword(repo, body.password))) {
      return NextResponse.json(
        { error: 'Invalid administrator password.', code: 'INVALID_CREDENTIALS' },
        { status: 401 }
      );
    }

    const token = signAdminToken();
    const res = NextResponse.json({ ok: true });
    res.cookies.set(ADMIN_COOKIE_NAME, token, {
      httpOnly: true,
      sameSite: 'lax',
      secure: process.env.NODE_ENV === 'production',
      path: '/',
      maxAge: 60 * 60 * 24 * 7,
    });
    return res;
  } catch (err) {
    if (err instanceof z.ZodError) {
      return NextResponse.json(
        { error: err.issues[0]?.message ?? 'Invalid input.', code: 'VALIDATION_ERROR' },
        { status: 400 }
      );
    }
    const message = err instanceof Error ? err.message : 'Login failed.';
    return NextResponse.json({ error: message, code: 'INTERNAL_ERROR' }, { status: 500 });
  }
}
