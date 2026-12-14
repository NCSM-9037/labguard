import {
  LOCKOUT_DURATION_MS,
  MAX_FAILED_LOGIN_ATTEMPTS,
  MIN_STUDENT_PASSWORD_LENGTH,
  hashMachineToken,
  hashStudentPassword,
  verifyStudentPassword,
} from './security';
import type {
  ClosedSessionSuspensionInfo,
  ComputerRecord,
  KioskAuthResult,
  KioskBootstrapPayload,
  KioskRepository,
  LogoutReason,
} from './kioskTypes';
import { assertStudentNotSuspended, getSuspensionStatus } from './studentSuspensionService';

export class KioskServiceError extends Error {
  constructor(
    public readonly statusCode: number,
    public readonly code: string,
    message: string
  ) {
    super(message);
    this.name = 'KioskServiceError';
  }
}

/**
 * Authenticates a laboratory PC using its raw Bearer machine token.
 */
export async function authenticateMachine(
  repo: KioskRepository,
  rawToken: string | null
): Promise<ComputerRecord> {
  if (!rawToken) {
    throw new KioskServiceError(401, 'MISSING_TOKEN', 'Machine token is required.');
  }

  const tokenHash = hashMachineToken(rawToken);
  const computer = await repo.findComputerByTokenHash(tokenHash);
  if (!computer) {
    throw new KioskServiceError(401, 'INVALID_TOKEN', 'Invalid machine token.');
  }

  return computer;
}

/**
 * Returns active batches and students (without password hashes) for the Kiosk screen.
 */
export async function getBootstrapData(
  repo: KioskRepository,
  computer: ComputerRecord,
  now: Date = new Date()
): Promise<KioskBootstrapPayload> {
  const activeSession = await repo.findActiveSessionByComputer(computer.id);
  const status = activeSession ? 'online' : 'locked';
  await repo.updateComputerStatus(computer.id, status, now.toISOString());

  const batches = await repo.listActiveBatches();
  const students = await repo.listStudentsByBatchIds(batches.map((b) => b.id));

  const studentsByBatch = new Map<string, KioskBootstrapPayload['batches'][number]['students']>();
  for (const s of students) {
    const susp = getSuspensionStatus(s, now);
    const list = studentsByBatch.get(s.batch_id) ?? [];
    list.push({
      id: s.id,
      roll_no: s.roll_no,
      full_name: s.full_name,
      has_password: Boolean(s.password_hash),
      is_suspended: susp.is_suspended,
      is_suspended_indefinitely: susp.is_suspended_indefinitely,
      suspended_until: susp.suspended_until,
      suspension_reason: susp.suspension_reason,
    });
    studentsByBatch.set(s.batch_id, list);
  }

  return {
    computer: {
      id: computer.id,
      pc_name: computer.pc_name,
      status,
    },
    batches: batches.map((b) => ({
      id: b.id,
      name: b.name,
      students: (studentsByBatch.get(b.id) ?? []).sort((a, b2) =>
        a.full_name.localeCompare(b2.full_name)
      ),
    })),
  };
}

async function createValidatedSession(
  repo: KioskRepository,
  computer: ComputerRecord,
  studentId: string,
  now: Date
): Promise<KioskAuthResult> {
  const existingStudentSession = await repo.findActiveSessionByStudent(studentId);
  if (existingStudentSession && existingStudentSession.computer_id !== computer.id) {
    const where = existingStudentSession.pc_name ?? 'another computer';
    throw new KioskServiceError(
      409,
      'ALREADY_LOGGED_IN',
      `You are already logged in on ${where}. Please log out there first.`
    );
  }

  // Close any stale active session on this same computer (e.g., after an unexpected crash)
  const existingComputerSession = await repo.findActiveSessionByComputer(computer.id);
  const nowIso = now.toISOString();
  if (existingComputerSession) {
    await repo.closeSession(existingComputerSession.id, computer.id, 'shutdown', nowIso);
  }

  const student = await repo.findStudentById(studentId);
  if (!student) {
    throw new KioskServiceError(404, 'STUDENT_NOT_FOUND', 'Student not found.');
  }

  const session = await repo.createSession(student.id, computer.id, nowIso);
  await repo.updateComputerStatus(computer.id, 'online', nowIso);
  await repo.writeAuditLog('student', student.id, 'kiosk_login', {
    computer_id: computer.id,
    pc_name: computer.pc_name,
    session_id: session.id,
  });

  return {
    session_id: session.id,
    login_time: session.login_time,
    student: {
      id: student.id,
      roll_no: student.roll_no,
      full_name: student.full_name,
      batch_id: student.batch_id,
    },
  };
}

/**
 * Sets a first-time password for a student whose password_hash is NULL and starts a session.
 */
export async function setFirstTimePasswordAndLogin(
  repo: KioskRepository,
  computer: ComputerRecord,
  studentId: string,
  password: string,
  now: Date = new Date()
): Promise<KioskAuthResult> {
  if (password.length < MIN_STUDENT_PASSWORD_LENGTH) {
    throw new KioskServiceError(
      400,
      'PASSWORD_TOO_SHORT',
      `Password must be at least ${MIN_STUDENT_PASSWORD_LENGTH} characters.`
    );
  }

  const student = await repo.findStudentById(studentId);
  if (!student) {
    throw new KioskServiceError(404, 'STUDENT_NOT_FOUND', 'Student not found.');
  }
  assertStudentNotSuspended(student, now);
  if (student.password_hash) {
    throw new KioskServiceError(
      409,
      'PASSWORD_ALREADY_SET',
      'Password is already set for this student. Please sign in.'
    );
  }

  const hash = await hashStudentPassword(password);
  const updated = await repo.setStudentPasswordHash(student.id, hash);
  if (!updated) {
    throw new KioskServiceError(
      409,
      'PASSWORD_ALREADY_SET',
      'Password was already created. Please sign in.'
    );
  }

  await repo.writeAuditLog('student', student.id, 'password_created', {
    computer_id: computer.id,
    pc_name: computer.pc_name,
  });

  return createValidatedSession(repo, computer, student.id, now);
}

/**
 * Verifies an existing student password (with lockout rate-limiting) and starts a session.
 */
export async function loginStudent(
  repo: KioskRepository,
  computer: ComputerRecord,
  studentId: string,
  password: string,
  now: Date = new Date()
): Promise<KioskAuthResult> {
  const student = await repo.findStudentById(studentId);
  if (!student) {
    throw new KioskServiceError(404, 'STUDENT_NOT_FOUND', 'Student not found.');
  }
  assertStudentNotSuspended(student, now);
  if (!student.password_hash) {
    throw new KioskServiceError(
      409,
      'PASSWORD_NOT_SET',
      'No password has been created yet for this account.'
    );
  }

  if (student.locked_until) {
    const lockedUntilMs = Date.parse(student.locked_until);
    if (!Number.isNaN(lockedUntilMs) && lockedUntilMs > now.getTime()) {
      const waitSec = Math.ceil((lockedUntilMs - now.getTime()) / 1000);
      throw new KioskServiceError(
        429,
        'ACCOUNT_LOCKED',
        `Too many wrong attempts. Try again in ${waitSec} seconds.`
      );
    }
  }

  const valid = await verifyStudentPassword(password, student.password_hash);
  if (!valid) {
    const nextAttempts = (student.failed_attempts ?? 0) + 1;
    const shouldLock = nextAttempts >= MAX_FAILED_LOGIN_ATTEMPTS;
    const lockedUntil = shouldLock
      ? new Date(now.getTime() + LOCKOUT_DURATION_MS).toISOString()
      : null;

    await repo.recordFailedAttempt(student.id, shouldLock ? 0 : nextAttempts, lockedUntil);
    await repo.writeAuditLog('student', student.id, 'login_failed', {
      computer_id: computer.id,
      pc_name: computer.pc_name,
      locked: shouldLock,
    });

    if (shouldLock) {
      throw new KioskServiceError(
        429,
        'ACCOUNT_LOCKED',
        'Too many wrong attempts. Please wait 60 seconds before trying again.'
      );
    }

    const remaining = MAX_FAILED_LOGIN_ATTEMPTS - nextAttempts;
    throw new KioskServiceError(
      401,
      'INVALID_PASSWORD',
      `Incorrect password. ${remaining} attempt${remaining === 1 ? '' : 's'} remaining.`
    );
  }

  if (student.failed_attempts > 0 || student.locked_until) {
    await repo.resetFailedAttempts(student.id);
  }

  return createValidatedSession(repo, computer, student.id, now);
}

/**
 * Closes an active student session and transitions the computer back to locked status.
 */
export async function logoutStudentSession(
  repo: KioskRepository,
  computer: ComputerRecord,
  sessionId: string,
  reason: LogoutReason,
  now: Date = new Date()
): Promise<{ ok: true; logout_time: string; duration_sec: number }> {
  const nowIso = now.toISOString();
  const closed = await repo.closeSession(sessionId, computer.id, reason, nowIso);
  await repo.updateComputerStatus(computer.id, 'locked', nowIso);

  if (!closed) {
    throw new KioskServiceError(404, 'SESSION_NOT_FOUND', 'Active session not found.');
  }

  await repo.writeAuditLog('student', closed.student_id, 'kiosk_logout', {
    computer_id: computer.id,
    session_id: closed.id,
    reason,
  });

  const durationSec = Math.max(
    0,
    Math.floor((Date.parse(nowIso) - Date.parse(closed.login_time)) / 1000)
  );

  return {
    ok: true,
    logout_time: nowIso,
    duration_sec: durationSec,
  };
}

/**
 * Records a periodic heartbeat from the PC and informs it if an admin forced logout.
 */
export async function recordHeartbeat(
  repo: KioskRepository,
  computer: ComputerRecord,
  sessionId?: string,
  now: Date = new Date()
): Promise<{
  ok: true;
  force_logout: boolean;
  logout_reason?: LogoutReason;
  suspension?: ClosedSessionSuspensionInfo['suspension'];
}> {
  const nowIso = now.toISOString();
  let forceLogout = false;
  let closedInfo: ClosedSessionSuspensionInfo | null = null;

  if (sessionId) {
    const active = await repo.touchSession(sessionId, computer.id, nowIso);
    if (!active) {
      forceLogout = true;
      closedInfo = (await repo.findClosedSessionSuspensionInfo?.(sessionId, computer.id)) ?? null;
    }
    await repo.updateComputerStatus(computer.id, active ? 'online' : 'locked', nowIso);
  } else {
    // Guard against an in-flight pre-login heartbeat overwriting a freshly created active session
    const active = await repo.findActiveSessionByComputer(computer.id);
    await repo.updateComputerStatus(computer.id, active ? 'online' : 'locked', nowIso);
  }

  return {
    ok: true,
    force_logout: forceLogout,
    ...(forceLogout && closedInfo?.logout_reason === 'suspended'
      ? { logout_reason: 'suspended' as const, suspension: closedInfo.suspension }
      : {}),
  };
}
