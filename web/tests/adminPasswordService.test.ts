import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  AdminPasswordRepository,
  changeAdminPassword,
  verifyEffectiveAdminPassword,
} from '@/lib/adminPasswordService';
import { KioskServiceError } from '@/lib/kioskService';

class InMemoryAdminPasswordRepository implements AdminPasswordRepository {
  passwordHash: string | null = null;
  lastUpdatedAt: string | null = null;
  auditLogs: Array<{
    actorType: string;
    actorId: string;
    action: string;
    details: Record<string, unknown>;
  }> = [];

  async getPasswordHash(): Promise<string | null> {
    return this.passwordHash;
  }

  async savePasswordHash(hash: string, nowIso: string): Promise<void> {
    this.passwordHash = hash;
    this.lastUpdatedAt = nowIso;
  }

  async writeAuditLog(
    actorType: 'admin' | 'student' | 'computer' | 'system',
    actorId: string,
    action: string,
    details: Record<string, unknown>
  ): Promise<void> {
    this.auditLogs.push({ actorType, actorId, action, details });
  }
}

describe('adminPasswordService', () => {
  const originalAdminPassword = process.env.ADMIN_PASSWORD;

  beforeEach(() => {
    process.env.ADMIN_PASSWORD = 'initial-env-password';
  });

  afterEach(() => {
    if (originalAdminPassword === undefined) {
      delete process.env.ADMIN_PASSWORD;
    } else {
      process.env.ADMIN_PASSWORD = originalAdminPassword;
    }
  });

  it('falls back to env ADMIN_PASSWORD when DB password hash is null', async () => {
    const repo = new InMemoryAdminPasswordRepository();
    await expect(verifyEffectiveAdminPassword(repo, 'initial-env-password')).resolves.toBe(true);
    await expect(verifyEffectiveAdminPassword(repo, 'wrong-password')).resolves.toBe(false);
  });

  it('rejects wrong current_password with 401 INVALID_CREDENTIALS', async () => {
    const repo = new InMemoryAdminPasswordRepository();
    await expect(
      changeAdminPassword(repo, {
        current_password: 'wrong-password',
        new_password: 'new-strong-password',
        confirm_password: 'new-strong-password',
      })
    ).rejects.toMatchObject({
      statusCode: 401,
      code: 'INVALID_CREDENTIALS',
    } satisfies Partial<KioskServiceError>);
    expect(repo.passwordHash).toBeNull();
  });

  it('rejects short new_password with 400 PASSWORD_TOO_SHORT', async () => {
    const repo = new InMemoryAdminPasswordRepository();
    await expect(
      changeAdminPassword(repo, {
        current_password: 'initial-env-password',
        new_password: '12345',
        confirm_password: '12345',
      })
    ).rejects.toMatchObject({
      statusCode: 400,
      code: 'PASSWORD_TOO_SHORT',
    } satisfies Partial<KioskServiceError>);
  });

  it('rejects mismatched new_password and confirm_password with 400 PASSWORD_MISMATCH', async () => {
    const repo = new InMemoryAdminPasswordRepository();
    await expect(
      changeAdminPassword(repo, {
        current_password: 'initial-env-password',
        new_password: 'new-password-1',
        confirm_password: 'new-password-2',
      })
    ).rejects.toMatchObject({
      statusCode: 400,
      code: 'PASSWORD_MISMATCH',
    } satisfies Partial<KioskServiceError>);
  });

  it('saves bcrypt hash, writes audit log, and authenticates against new DB hash afterward', async () => {
    const repo = new InMemoryAdminPasswordRepository();
    const now = new Date('2026-12-10T02:00:00.000Z');

    const result = await changeAdminPassword(
      repo,
      {
        current_password: 'initial-env-password',
        new_password: 'rotated-secret-99',
        confirm_password: 'rotated-secret-99',
      },
      now
    );

    expect(result).toEqual({
      ok: true,
      updated_at: '2026-12-10T02:00:00.000Z',
    });
    expect(repo.passwordHash).toBeTruthy();
    expect(repo.passwordHash).not.toBe('rotated-secret-99');
    expect(repo.auditLogs).toHaveLength(1);
    expect(repo.auditLogs[0].action).toBe('admin_password_changed');

    // Old env password is no longer accepted once DB hash exists; new password succeeds.
    await expect(verifyEffectiveAdminPassword(repo, 'initial-env-password')).resolves.toBe(false);
    await expect(verifyEffectiveAdminPassword(repo, 'rotated-secret-99')).resolves.toBe(true);
  });
});
