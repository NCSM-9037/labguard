import { describe, expect, it } from 'vitest';
import { verifyStudentPassword } from '../src/lib/security';
import {
  assertStudentNotSuspended,
  getSuspensionStatus,
  listStudentRoster,
  resetStudentPassword,
  setStudentPassword,
  suspendStudentAccount,
  unsuspendStudentAccount,
} from '../src/lib/studentSuspensionService';
import type {
  RawRosterStudent,
  StudentSuspensionRepository,
} from '../src/lib/studentSuspensionTypes';

class FakeStudentRepo implements StudentSuspensionRepository {
  students: RawRosterStudent[] = [
    {
      id: 'stu-1',
      batch_id: 'b-1',
      batch_name: 'BCA 2026',
      roll_no: 'BCA001',
      full_name: 'Asha Nair',
      password_hash: 'hash-123',
      suspended_until: null,
      is_suspended_indefinitely: false,
      suspension_reason: null,
      suspended_at: null,
    },
  ];
  activeSessions = [
    {
      session_id: 'sess-1',
      student_id: 'stu-1',
      computer_id: 'pc-1',
      pc_name: 'LAB-PC-01',
      login_time: '2026-12-08T09:00:00Z',
    },
  ];
  audits: Array<{ action: string; details: Record<string, unknown> }> = [];

  async listRoster() {
    return {
      batches: [{ id: 'b-1', name: 'BCA 2026' }],
      students: this.students,
      activeSessions: this.activeSessions,
    };
  }

  async findStudentById(studentId: string) {
    return this.students.find((s) => s.id === studentId) ?? null;
  }

  async applySuspension(input: {
    studentId: string;
    suspendedUntil: string | null;
    isIndefinite: boolean;
    reason: string | null;
    suspendedAtIso: string;
  }) {
    const s = this.students.find((x) => x.id === input.studentId);
    if (!s) return;
    s.suspended_until = input.suspendedUntil;
    s.is_suspended_indefinitely = input.isIndefinite;
    s.suspension_reason = input.reason;
    s.suspended_at = input.suspendedAtIso;
  }

  async clearSuspension(studentId: string) {
    const s = this.students.find((x) => x.id === studentId);
    if (!s) return;
    s.suspended_until = null;
    s.is_suspended_indefinitely = false;
    s.suspension_reason = null;
    s.suspended_at = null;
  }

  async resetPassword(studentId: string) {
    const s = this.students.find((x) => x.id === studentId);
    if (!s) return;
    s.password_hash = null;
  }

  async setPasswordHash(studentId: string, passwordHash: string) {
    const s = this.students.find((x) => x.id === studentId);
    if (!s) return;
    s.password_hash = passwordHash;
  }

  async closeActiveSessionsForStudent(studentId: string) {
    const before = this.activeSessions.length;
    this.activeSessions = this.activeSessions.filter((a) => a.student_id !== studentId);
    return before - this.activeSessions.length;
  }

  async writeAuditLog(
    _actorType: 'admin' | 'student' | 'computer' | 'system',
    _actorId: string,
    action: string,
    details: Record<string, unknown>
  ) {
    this.audits.push({ action, details });
  }
}

describe('studentSuspensionService', () => {
  it('auto-closes active session on duration suspension and expires automatically', async () => {
    const repo = new FakeStudentRepo();
    const t0 = new Date('2026-12-08T10:00:00Z');

    const res = await suspendStudentAccount(
      repo,
      'stu-1',
      { mode: 'duration', duration_minutes: 60, reason: 'Lab rule violation' },
      t0
    );

    expect(res.is_suspended).toBe(true);
    expect(res.terminated_sessions).toBe(1);
    expect(repo.activeSessions).toHaveLength(0);

    // 30 minutes later: still suspended
    const student = repo.students[0];
    const mid = new Date('2026-12-08T10:30:00Z');
    expect(() => assertStudentNotSuspended(student, mid)).toThrow(/Lab rule violation/);

    // 61 minutes later: expired automatically
    const after = new Date('2026-12-08T11:01:00Z');
    expect(getSuspensionStatus(student, after).is_suspended).toBe(false);
    expect(() => assertStudentNotSuspended(student, after)).not.toThrow();
  });

  it('enforces indefinite suspension until lifted manually and supports password reset', async () => {
    const repo = new FakeStudentRepo();
    const t0 = new Date('2026-12-08T10:00:00Z');

    await suspendStudentAccount(
      repo,
      'stu-1',
      { mode: 'indefinite', reason: 'Pending hod clearance' },
      t0
    );

    const farFuture = new Date('2027-01-01T00:00:00Z');
    expect(() => assertStudentNotSuspended(repo.students[0], farFuture)).toThrow(
      /Pending hod clearance/
    );

    await unsuspendStudentAccount(repo, 'stu-1');
    const roster = await listStudentRoster(repo, farFuture);
    expect(roster.students[0].is_suspended).toBe(false);

    await resetStudentPassword(repo, 'stu-1');
    expect(repo.students[0].password_hash).toBeNull();
  });

  it('allows admin to directly set or change a student password with validation and audit log', async () => {
    const repo = new FakeStudentRepo();

    await expect(setStudentPassword(repo, 'stu-1', '123')).rejects.toMatchObject({
      statusCode: 400,
      code: 'PASSWORD_TOO_SHORT',
    });

    await expect(setStudentPassword(repo, 'missing-id', 'valid123')).rejects.toMatchObject({
      statusCode: 404,
      code: 'STUDENT_NOT_FOUND',
    });

    const res = await setStudentPassword(repo, 'stu-1', 'lab2027!');
    expect(res).toEqual({ student_id: 'stu-1', has_password: true });
    expect(repo.students[0].password_hash).toBeTruthy();
    await expect(
      verifyStudentPassword('lab2027!', repo.students[0].password_hash as string)
    ).resolves.toBe(true);
    expect(repo.audits.some((a) => a.action === 'student_password_changed')).toBe(true);
  });
});
