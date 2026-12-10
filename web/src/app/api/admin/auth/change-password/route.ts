import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { handleAdminRequest } from '@/lib/adminHttp';
import {
  changeAdminPassword,
  SupabaseAdminPasswordRepository,
} from '@/lib/adminPasswordService';

const ChangePasswordSchema = z.object({
  current_password: z.string().min(1, 'Current password is required'),
  new_password: z.string().min(1, 'New password is required'),
  confirm_password: z.string().min(1, 'Confirm password is required'),
});

export async function POST(request: NextRequest) {
  return handleAdminRequest(async () => {
    const raw = await request.json();
    const body = ChangePasswordSchema.parse(raw);
    const result = await changeAdminPassword(
      new SupabaseAdminPasswordRepository(),
      body,
    );
    return NextResponse.json(result);
  });
}
