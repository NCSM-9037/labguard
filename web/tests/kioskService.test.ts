import { describe, expect, it } from 'vitest';
import {
  KioskServiceError,
  authenticateMachine,
  getBootstrapData,
  loginStudent,
  logoutStudentSession,
  recordHeartbeat,
  setFirstTimePasswordAndLogin,
} from '@/lib/kioskService';
import { hashMachineToken } from '@/lib/security';
import type {
  BatchRecord,
  ComputerRecord,
  ComputerStatus,
  KioskRepository,
  LogoutReason,
  SessionRecord,
  StudentRecord,
} from '@/lib/kioskTypes';

class InMemoryKioskRepo implements KioskRepository {
  computers: ComputerRecord[] = [];
  batches: BatchRecord[] = [];
  students: StudentRecord[] = [];
  sessions: SessionRecord[] = [];
  logs: Array<{ actorType: string; actorId: string; action: string }> = [];

  async findComputerByTokenHash(tokenHash: string) {
    return this.computers.find((c) => c.machine_token_hash === tokenHash) ?? null;
  }

  async updateComputerStatus(computerId: string, status: ComputerStatus, heartbeatAt: string) {
    const c = this.computers.find((item) => item.id === computerId);
    if (c) {
      c.status = status;
      c.last_heartbeat_at = heartbeatAt;
    }
  }

  async listActiveBatches() {
    return this.batches.filter((b) => b.is_active);
  }

  async listStudentsByBatchIds(batchIds: string[]) {
    return this.students.filter((s) => batchIds.includes(s.batch_id));
  }

  async findStudentById(studentId: string) {
    return this.students.find((s) => s.id === studentId) ?? null;
  }

  async setStudentPasswordHash(studentId: string, passwordHash: string) {
    const s = this.students.find((item) => item.id === studentId);
    if (!s || s.password_hash !== null) return false;
    s.password_hash = passwordHash;
    return true;
  }

  async recordFailedAttempt(studentId: string, failedAttempts: number, lockedUntil: string | null) {
    const s = this.students.find((item) => item.id === studentId);
    if (s) {
      s.failed_attempts = failedAttempts;
      s.locked_until = lockedUntil;
    }
  }

  async resetFailedAttempts(studentId: string) {
    const s = this.students.find((item) => item.id === studentId);
    if (s) {
      s.failed_attempts = 0;
      s.locked_until = null;
    }
  }

  async findActiveSessionByStudent(studentId: string) {
    const session = this.sessions.find((s) => s.student_id === studentId && s.status === 'active');
    if (!session) return null;
    const comp = this.computers.find((c) => c.id === session.computer_id);
    return { ...session, pc_name: comp?.pc_name };
  }

  async findActiveSessionByComputer(computerId: string) {
    return this.sessions.find((s) => s.computer_id === computerId && s.status === 'active') ?? null;
  }

  async createSession(studentId: string, computerId: string, nowIso: string) {
    const created: SessionRecord = {
      id: `sess-${this.sessions.length + 1}`,
      student_id: studentId,
      computer_id: computerId,
      login_time: nowIso,
      logout_time: null,
      last_seen_at: nowIso,
      status: 'active',
      logout_reason: null,
    };
    this.sessions.push(created);
    return created;
  }

  async closeSession(sessionId: string, computerId: string, reason: LogoutReason, nowIso: string) {
    const s = this.sessions.find(
      (item) => item.id === sessionId && item.computer_id === computerId && item.status === 'active'
    );
    if (!s) return null;
    s.status = 'closed';
    s.logout_time = nowIso;
    s.last_seen_at = nowIso;
    s.logout_reason = reason;
    return s;
  }

  async touchSession(sessionId: string, computerId: string, nowIso: string) {
    const s = this.sessions.find(
      (item) => item.id === sessionId && item.computer_id === computerId && item.status === 'active'
    );
    if (!s) return null;
    s.last_seen_at = nowIso;
    return s;
  }

  async writeAuditLog(
    actorType: 'admin' | 'student' | 'computer' | 'system',
    actorId: string,
    action: string
  ) {
    this.logs.push({ actorType, actorId, action });
  }
}

function createFixture() {
  const repo = new InMemoryKioskRepo();
  const pc1Token = 'token-pc-1';
  const pc2Token = 'token-pc-2';

  repo.computers.push(
    {
      id: 'pc-1',
      pc_name: 'LAB-PC-01',
      machine_token_hash: hashMachineToken(pc1Token),
      status: 'offline',
      last_heartbeat_at: null,
    },
    {
      id: 'pc-2',
      pc_name: 'LAB-PC-02',
      machine_token_hash: hashMachineToken(pc2Token),
      status: 'offline',
      last_heartbeat_at: null,
    }
  );

  repo.batches.push({ id: 'batch-1', name: 'CS-2026-A', is_active: true });
  repo.students.push({
    id: 'stu-1',
    batch_id: 'batch-1',
    roll_no: 'CS01',
    full_name: 'Aarav Sharma',
    password_hash: null,
    failed_attempts: 0,
    locked_until: null,
  });

  return { repo, pc1Token, pc2Token };
}

describe('Feature 1: Kiosk Authentication Service', () => {
  it('authenticates valid machine token and rejects invalid tokens', async () => {
    const { repo, pc1Token } = createFixture();
    const pc = await authenticateMachine(repo, pc1Token);
    expect(pc.pc_name).toBe('LAB-PC-01');

    await expect(authenticateMachine(repo, 'wrong-token')).rejects.toMatchObject({
      statusCode: 401,
      code: 'INVALID_TOKEN',
    });
  });

  it('returns bootstrap batches and students without leaking password hashes', async () => {
    const { repo } = createFixture();
    const data = await getBootstrapData(repo, repo.computers[0]);
    expect(data.batches).toHaveLength(1);
    expect(data.batches[0].students[0]).toEqual({
      id: 'stu-1',
      roll_no: 'CS01',
      full_name: 'Aarav Sharma',
      has_password: false,
      is_suspended: false,
      is_suspended_indefinitely: false,
      suspended_until: null,
      suspension_reason: null,
    });
  });

  it('enforces minimum 4-character password on first-time setup and prevents overwrite', async () => {
    const { repo } = createFixture();
    const pc1 = repo.computers[0];

    await expect(
      setFirstTimePasswordAndLogin(repo, pc1, 'stu-1', '123')
    ).rejects.toMatchObject({ statusCode: 400, code: 'PASSWORD_TOO_SHORT' });

    const auth = await setFirstTimePasswordAndLogin(repo, pc1, 'stu-1', '1234');
    expect(auth.student.full_name).toBe('Aarav Sharma');
    expect(repo.students[0].password_hash).toBeTruthy();

    await expect(
      setFirstTimePasswordAndLogin(repo, pc1, 'stu-1', '9999')
    ).rejects.toMatchObject({ statusCode: 409, code: 'PASSWORD_ALREADY_SET' });
  });

  it('blocks concurrent student login on a second PC and unlocks after logout', async () => {
    const { repo } = createFixture();
    const [pc1, pc2] = repo.computers;

    const first = await setFirstTimePasswordAndLogin(repo, pc1, 'stu-1', 'pass123');
    await expect(
      loginStudent(repo, pc2, 'stu-1', 'pass123')
    ).rejects.toMatchObject({ statusCode: 409, code: 'ALREADY_LOGGED_IN' });

    await logoutStudentSession(repo, pc1, first.session_id, 'normal');
    const second = await loginStudent(repo, pc2, 'stu-1', 'pass123');
    expect(second.session_id).not.toBe(first.session_id);
  });

  it('locks student for 60 seconds after 5 consecutive wrong password attempts', async () => {
    const { repo } = createFixture();
    const pc1 = repo.computers[0];
    const start = new Date('2026-12-08T10:00:00Z');

    const first = await setFirstTimePasswordAndLogin(repo, pc1, 'stu-1', 'secret', start);
    await logoutStudentSession(repo, pc1, first.session_id, 'normal', start);

    for (let i = 1; i <= 4; i++) {
      await expect(loginStudent(repo, pc1, 'stu-1', 'wrong', start)).rejects.toMatchObject({
        statusCode: 401,
        code: 'INVALID_PASSWORD',
      });
    }

    await expect(loginStudent(repo, pc1, 'stu-1', 'wrong', start)).rejects.toMatchObject({
      statusCode: 429,
      code: 'ACCOUNT_LOCKED',
    });

    // Even right password is rejected while lockout is active
    await expect(
      loginStudent(repo, pc1, 'stu-1', 'secret', new Date(start.getTime() + 10_000))
    ).rejects.toBeInstanceOf(KioskServiceError);

    // Succeeds after 60s expires
    const ok = await loginStudent(
      repo,
      pc1,
      'stu-1',
      'secret',
      new Date(start.getTime() + 61_000)
    );
    expect(ok.session_id).toBeTruthy();
  });

  it('reports force_logout in heartbeat if session was closed externally', async () => {
    const { repo } = createFixture();
    const pc1 = repo.computers[0];
    const auth = await setFirstTimePasswordAndLogin(repo, pc1, 'stu-1', '1234');

    const hb1 = await recordHeartbeat(repo, pc1, auth.session_id);
    expect(hb1.force_logout).toBe(false);

    await repo.closeSession(auth.session_id, pc1.id, 'forced', new Date().toISOString());
    const hb2 = await recordHeartbeat(repo, pc1, auth.session_id);
    expect(hb2.force_logout).toBe(true);
  });

  it('blocks suspended students from setting password or signing in until suspension expires', async () => {
    const { repo } = createFixture();
    const pc1 = repo.computers[0];
    const now = new Date('2026-12-08T10:00:00Z');
    repo.students[0].suspended_until = '2026-12-08T11:00:00Z';
    repo.students[0].suspension_reason = 'Lab discipline';

    await expect(
      setFirstTimePasswordAndLogin(repo, pc1, 'stu-1', '1234', now)
    ).rejects.toMatchObject({ statusCode: 403, code: 'STUDENT_SUSPENDED' });

    // Once expired, first-time login works
    const afterExpiry = new Date('2026-12-08T11:01:00Z');
    const auth = await setFirstTimePasswordAndLogin(repo, pc1, 'stu-1', '1234', afterExpiry);
    expect(auth.session_id).toBeTruthy();

    // Logout and test indefinite suspension on loginStudent
    await logoutStudentSession(repo, pc1, auth.session_id, 'normal', afterExpiry);
    repo.students[0].is_suspended_indefinitely = true;
    await expect(loginStudent(repo, pc1, 'stu-1', '1234', afterExpiry)).rejects.toMatchObject({
      statusCode: 403,
      code: 'STUDENT_SUSPENDED',
    });
  });

  it('does not overwrite online status back to locked when an unauthenticated heartbeat races right after login', async () => {
    const { repo } = createFixture();
    const pc1 = repo.computers[0];
    await setFirstTimePasswordAndLogin(repo, pc1, 'stu-1', '1234');
    expect(pc1.status).toBe('online');

    await recordHeartbeat(repo, pc1, undefined);
    expect(pc1.status).toBe('online');
  });
});
