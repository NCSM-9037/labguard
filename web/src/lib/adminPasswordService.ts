import bcrypt from 'bcryptjs';
import { verifyAdminPassword } from './adminAuth';
import { KioskServiceError } from './kioskService';
import { MAX_STUDENT_PASSWORD_LENGTH } from './security';
import { getSupabaseAdmin } from './supabaseAdmin';

export const MIN_ADMIN_PASSWORD_LENGTH = 6;

export interface AdminPasswordRepository {
  getPasswordHash(): Promise<string | null>;
  savePasswordHash(hash: string, nowIso: string): Promise<void>;
  writeAuditLog(
    actorType: 'admin' | 'student' | 'computer' | 'system',
    actorId: string,
    action: string,
    details: Record<string, unknown>
  ): Promise<void>;
}

export class SupabaseAdminPasswordRepository implements AdminPasswordRepository {
  private get db() {
    return getSupabaseAdmin();
  }

  async getPasswordHash(): Promise<string | null> {
    const { data, error } = await this.db
      .from('admin_settings')
      .select('password_hash')
      .eq('id', 1)
      .maybeSingle();

    // If migration 012 hasn't been executed yet, fall back cleanly to env ADMIN_PASSWORD
    if (error) {
      return null;
    }
    return (data?.password_hash as string | null) ?? null;
  }

  async savePasswordHash(hash: string, nowIso: string): Promise<void> {
    const { error } = await this.db.from('admin_settings').upsert({
      id: 1,
      password_hash: hash,
      updated_at: nowIso,
    });

    if (error) {
      if (error.message.includes('admin_settings')) {
        throw new KioskServiceError(
          500,
          'MIGRATION_REQUIRED',
          'Run supabase/migrations/012_admin_password.sql in Supabase SQL Editor first.'
        );
      }
      throw new Error(error.message);
    }
  }

  async writeAuditLog(
    actorType: 'admin' | 'student' | 'computer' | 'system',
    actorId: string,
    action: string,
    details: Record<string, unknown>
  ): Promise<void> {
    const { error } = await this.db.from('audit_logs').insert({
      actor_type: actorType,
      actor_id: actorId,
      action,
      details,
    });
    if (error) throw new Error(error.message);
  }
}

export async function verifyEffectiveAdminPassword(
  repo: AdminPasswordRepository,
  candidate: string
): Promise<boolean> {
  const dbHash = await repo.getPasswordHash();
  if (dbHash) {
    return bcrypt.compare(candidate, dbHash);
  }
  return verifyAdminPassword(candidate);
}

export async function changeAdminPassword(
  repo: AdminPasswordRepository,
  input: {
    current_password: string;
    new_password: string;
    confirm_password: string;
  },
  now: Date = new Date()
) {
  const currentValid = await verifyEffectiveAdminPassword(repo, input.current_password);
  if (!currentValid) {
    throw new KioskServiceError(401, 'INVALID_CREDENTIALS', 'Current admin password is incorrect.');
  }

  if (input.new_password.length < MIN_ADMIN_PASSWORD_LENGTH) {
    throw new KioskServiceError(
      400,
      'PASSWORD_TOO_SHORT',
      `New admin password must be at least ${MIN_ADMIN_PASSWORD_LENGTH} characters.`
    );
  }
  if (input.new_password.length > MAX_STUDENT_PASSWORD_LENGTH) {
    throw new KioskServiceError(400, 'PASSWORD_TOO_LONG', 'Password is too long.');
  }
  if (input.new_password !== input.confirm_password) {
    throw new KioskServiceError(
      400,
      'PASSWORD_MISMATCH',
      'New password and confirmation do not match.'
    );
  }

  const nextHash = await bcrypt.hash(input.new_password, 10);
  await repo.savePasswordHash(nextHash, now.toISOString());
  await repo.writeAuditLog('admin', 'admin', 'admin_password_changed', {
    changed_at: now.toISOString(),
  });

  return { ok: true, updated_at: now.toISOString() };
}
