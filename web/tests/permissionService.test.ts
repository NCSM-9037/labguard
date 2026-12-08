import { describe, expect, it } from 'vitest';
import { signAdminToken, verifyAdminToken } from '@/lib/adminAuth';
import { KioskServiceError } from '@/lib/kioskService';
import {
  decidePermissionRequest,
  getSessionPermissionStatus,
  revokeActivePermission,
  submitPermissionRequest,
} from '@/lib/permissionService';
import type {
  PermissionRepository,
  PermissionRequestRecord,
  PermissionRequestView,
  PermissionResourceType,
} from '@/lib/permissionTypes';

class InMemoryPermissionRepo implements PermissionRepository {
  sessions = [{ id: 'sess-1', student_id: 'stu-1', computer_id: 'pc-1' }];
  requests: PermissionRequestRecord[] = [];
  logs: Array<{ action: string }> = [];

  async findActiveSessionById(sessionId: string, computerId: string) {
    return (
      this.sessions.find((s) => s.id === sessionId && s.computer_id === computerId) ?? null
    );
  }

  async findPendingRequest(computerId: string, resourceType: PermissionResourceType) {
    return (
      this.requests.find(
        (r) =>
          r.computer_id === computerId &&
          r.resource_type === resourceType &&
          r.status === 'pending'
      ) ?? null
    );
  }

  async createPermissionRequest(input: {
    session_id: string;
    student_id: string;
    computer_id: string;
    resource_type: PermissionResourceType;
    reason: string;
    nowIso: string;
  }) {
    const rec: PermissionRequestRecord = {
      id: `req-${this.requests.length + 1}`,
      session_id: input.session_id,
      student_id: input.student_id,
      computer_id: input.computer_id,
      resource_type: input.resource_type,
      reason: input.reason,
      status: 'pending',
      duration_minutes: 10,
      admin_note: null,
      requested_at: input.nowIso,
      decided_at: null,
      expires_at: null,
    };
    this.requests.push(rec);
    return rec;
  }

  async listSessionPermissions(sessionId: string, computerId: string) {
    return this.requests.filter(
      (r) => r.session_id === sessionId && r.computer_id === computerId
    );
  }

  async listAllPermissionsWithDetails(limit: number): Promise<PermissionRequestView[]> {
    return this.requests.slice(0, limit).map((r) => ({
      ...r,
      student_name: 'Priya Nair',
      student_roll_no: 'CS02',
      batch_name: 'CS-2026-Batch-A',
      pc_name: 'LAB-PC-01',
    }));
  }

  async findPermissionById(id: string) {
    return this.requests.find((r) => r.id === id) ?? null;
  }

  async updatePermissionDecision(input: {
    id: string;
    status: 'approved' | 'rejected';
    duration_minutes: number;
    admin_note: string | null;
    decided_at: string;
    expires_at: string | null;
  }) {
    const rec = this.requests.find((r) => r.id === input.id && r.status === 'pending');
    if (!rec) return null;
    rec.status = input.status;
    rec.duration_minutes = input.duration_minutes;
    rec.admin_note = input.admin_note;
    rec.decided_at = input.decided_at;
    rec.expires_at = input.expires_at;
    return rec;
  }

  async revokePermission(id: string, nowIso: string) {
    const rec = this.requests.find((r) => r.id === id && r.status === 'approved');
    if (!rec) return null;
    rec.status = 'revoked';
    rec.expires_at = nowIso;
    return rec;
  }

  async markExpiredPermissions(nowIso: string) {
    let count = 0;
    const nowMs = Date.parse(nowIso);
    for (const r of this.requests) {
      if (r.status === 'approved' && r.expires_at && Date.parse(r.expires_at) < nowMs) {
        r.status = 'expired';
        count++;
      }
    }
    return count;
  }

  async writeAuditLog(_actorType: string, _actorId: string, action: string) {
    this.logs.push({ action });
  }
}

describe('Feature 3: Admin Permission System & Auth', () => {
  it('signs and verifies admin session cookies and rejects tampered/expired tokens', () => {
    const now = 1_700_000_000;
    const token = signAdminToken(now);
    expect(verifyAdminToken(token, now + 60)).toBe(true);
    expect(verifyAdminToken(token + 'x', now + 60)).toBe(false);
    expect(verifyAdminToken(token, now + 60 * 60 * 24 * 8)).toBe(false);
  });

  it('prevents duplicate pending permission requests for the same PC and tool', async () => {
    const repo = new InMemoryPermissionRepo();
    const t0 = new Date('2026-12-08T10:00:00Z');

    const req = await submitPermissionRequest(
      repo,
      'pc-1',
      'sess-1',
      'usb_storage',
      'Need to read project zip',
      t0
    );
    expect(req.status).toBe('pending');

    await expect(
      submitPermissionRequest(repo, 'pc-1', 'sess-1', 'usb_storage', 'Retry', t0)
    ).rejects.toMatchObject({ statusCode: 409, code: 'REQUEST_ALREADY_PENDING' });
  });

  it('approves with configurable duration, expires automatically, and supports early revoke', async () => {
    const repo = new InMemoryPermissionRepo();
    const t0 = new Date('2026-12-08T10:00:00Z');
    const req = await submitPermissionRequest(repo, 'pc-1', 'sess-1', 'task_manager', 'Kill frozen IDE', t0);

    await expect(
      decidePermissionRequest(repo, req.id, 'approved', 999, null, t0)
    ).rejects.toBeInstanceOf(KioskServiceError);

    const approved = await decidePermissionRequest(repo, req.id, 'approved', 15, 'OK', t0);
    expect(approved.status).toBe('approved');
    expect(approved.expires_at).toBe('2026-12-08T10:15:00.000Z');

    // Active at +10 min
    const activeCheck = await getSessionPermissionStatus(
      repo,
      'pc-1',
      'sess-1',
      new Date('2026-12-08T10:10:00Z')
    );
    expect(activeCheck.active_grants).toHaveLength(1);

    // Revoke early
    const revoked = await revokeActivePermission(repo, req.id, new Date('2026-12-08T10:11:00Z'));
    expect(revoked.status).toBe('revoked');

    const afterRevoke = await getSessionPermissionStatus(
      repo,
      'pc-1',
      'sess-1',
      new Date('2026-12-08T10:12:00Z')
    );
    expect(afterRevoke.active_grants).toHaveLength(0);
  });

  it('auto-expires approved permission after duration elapses', async () => {
    const repo = new InMemoryPermissionRepo();
    const t0 = new Date('2026-12-08T10:00:00Z');
    const req = await submitPermissionRequest(repo, 'pc-1', 'sess-1', 'settings', 'Audio output', t0);
    await decidePermissionRequest(repo, req.id, 'approved', 5, null, t0);

    const afterExpiry = await getSessionPermissionStatus(
      repo,
      'pc-1',
      'sess-1',
      new Date('2026-12-08T10:06:00Z')
    );
    expect(afterExpiry.active_grants).toHaveLength(0);
    expect(afterExpiry.requests[0].status).toBe('expired');
  });
});
