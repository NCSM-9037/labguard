import { KioskServiceError } from './kioskService';
import type { StudentRecord } from './kioskTypes';
import {
  MAX_STUDENT_PASSWORD_LENGTH,
  MIN_STUDENT_PASSWORD_LENGTH,
  hashStudentPassword,
} from './security';
import type {
  StudentRosterItem,
  StudentSuspensionRepository,
  SuspensionMode,
} from './studentSuspensionTypes';

export interface SuspensionStatusInfo {
  is_suspended: boolean;
  is_suspended_indefinitely: boolean;
  suspended_until: string | null;
  suspension_reason: string | null;
}

export function getSuspensionStatus(
  student: Pick<
    StudentRecord,
    'suspended_until' | 'is_suspended_indefinitely' | 'suspension_reason'
  >,
  now: Date = new Date()
): SuspensionStatusInfo {
  const indefinite = Boolean(student.is_suspended_indefinitely);
  const untilIso = student.suspended_until ?? null;
  const reason = student.suspension_reason ?? null;

  if (indefinite) {
    return {
      is_suspended: true,
      is_suspended_indefinitely: true,
      suspended_until: null,
      suspension_reason: reason,
    };
  }

  if (untilIso) {
    const untilMs = Date.parse(untilIso);
    if (!Number.isNaN(untilMs) && untilMs > now.getTime()) {
      return {
        is_suspended: true,
        is_suspended_indefinitely: false,
        suspended_until: untilIso,
        suspension_reason: reason,
      };
    }
  }

  return {
    is_suspended: false,
    is_suspended_indefinitely: false,
    suspended_until: null,
    suspension_reason: null,
  };
}

export function assertStudentNotSuspended(
  student: Pick<
    StudentRecord,
    'suspended_until' | 'is_suspended_indefinitely' | 'suspension_reason'
  >,
  now: Date = new Date()
): void {
  const status = getSuspensionStatus(student, now);
  if (!status.is_suspended) return;

  const reasonSuffix = status.suspension_reason ? ` Reason: ${status.suspension_reason}.` : '';
  if (status.is_suspended_indefinitely) {
    throw new KioskServiceError(
      403,
      'STUDENT_SUSPENDED',
      `Your account is suspended until lifted by the lab administrator.${reasonSuffix}`
    );
  }

  const untilText = status.suspended_until
    ? new Date(status.suspended_until).toLocaleString('en-IN', {
        dateStyle: 'medium',
        timeStyle: 'short',
      })
    : 'later';

  throw new KioskServiceError(
    403,
    'STUDENT_SUSPENDED',
    `Your account is suspended until ${untilText}.${reasonSuffix}`
  );
}

export async function listStudentRoster(
  repo: StudentSuspensionRepository,
  now: Date = new Date()
): Promise<{
  batches: Array<{ id: string; name: string }>;
  students: StudentRosterItem[];
}> {
  const { batches, students, activeSessions } = await repo.listRoster();
  const activeMap = new Map(activeSessions.map((a) => [a.student_id, a]));

  const items: StudentRosterItem[] = students.map((s) => {
    const status = getSuspensionStatus(s, now);
    const active = activeMap.get(s.id);
    return {
      id: s.id,
      batch_id: s.batch_id,
      batch_name: s.batch_name,
      roll_no: s.roll_no,
      full_name: s.full_name,
      has_password: Boolean(s.password_hash),
      is_suspended: status.is_suspended,
      is_suspended_indefinitely: status.is_suspended_indefinitely,
      suspended_until: status.suspended_until,
      suspension_reason: status.suspension_reason,
      suspended_at: status.is_suspended ? s.suspended_at : null,
      active_session: active
        ? {
            session_id: active.session_id,
            computer_id: active.computer_id,
            pc_name: active.pc_name,
            login_time: active.login_time,
          }
        : null,
    };
  });

  return { batches, students: items };
}

export async function suspendStudentAccount(
  repo: StudentSuspensionRepository,
  studentId: string,
  input: {
    mode: SuspensionMode;
    duration_minutes?: number;
    suspended_until?: string;
    reason?: string | null;
  },
  now: Date = new Date()
) {
  const student = await repo.findStudentById(studentId);
  if (!student) {
    throw new KioskServiceError(404, 'STUDENT_NOT_FOUND', 'Student not found.');
  }

  let suspendedUntil: string | null = null;
  const isIndefinite = input.mode === 'indefinite';

  if (!isIndefinite) {
    if (input.suspended_until) {
      const parsed = Date.parse(input.suspended_until);
      if (Number.isNaN(parsed) || parsed <= now.getTime()) {
        throw new KioskServiceError(
          400,
          'INVALID_EXPIRY',
          'Suspension end time must be in the future.'
        );
      }
      suspendedUntil = new Date(parsed).toISOString();
    } else {
      const minutes = input.duration_minutes ?? 60;
      if (!Number.isFinite(minutes) || minutes < 1) {
        throw new KioskServiceError(
          400,
          'INVALID_DURATION',
          'Suspension duration must be at least 1 minute.'
        );
      }
      suspendedUntil = new Date(now.getTime() + minutes * 60_000).toISOString();
    }
  }

  const nowIso = now.toISOString();
  const reason = input.reason?.trim() || null;

  await repo.applySuspension({
    studentId,
    suspendedUntil,
    isIndefinite,
    reason,
    suspendedAtIso: nowIso,
  });

  const terminatedSessions = await repo.closeActiveSessionsForStudent(studentId, nowIso);

  await repo.writeAuditLog('admin', 'admin', 'student_suspended', {
    student_id: studentId,
    full_name: student.full_name,
    roll_no: student.roll_no,
    mode: input.mode,
    suspended_until: suspendedUntil,
    is_indefinite: isIndefinite,
    reason,
    terminated_sessions: terminatedSessions,
  });

  return {
    student_id: studentId,
    is_suspended: true,
    is_suspended_indefinitely: isIndefinite,
    suspended_until: suspendedUntil,
    suspension_reason: reason,
    terminated_sessions: terminatedSessions,
  };
}

export async function unsuspendStudentAccount(
  repo: StudentSuspensionRepository,
  studentId: string
) {
  const student = await repo.findStudentById(studentId);
  if (!student) {
    throw new KioskServiceError(404, 'STUDENT_NOT_FOUND', 'Student not found.');
  }

  await repo.clearSuspension(studentId);
  await repo.writeAuditLog('admin', 'admin', 'student_unsuspended', {
    student_id: studentId,
    full_name: student.full_name,
    roll_no: student.roll_no,
  });

  return { student_id: studentId, is_suspended: false };
}

export async function resetStudentPassword(
  repo: StudentSuspensionRepository,
  studentId: string
) {
  const student = await repo.findStudentById(studentId);
  if (!student) {
    throw new KioskServiceError(404, 'STUDENT_NOT_FOUND', 'Student not found.');
  }

  await repo.resetPassword(studentId);
  await repo.writeAuditLog('admin', 'admin', 'student_password_reset', {
    student_id: studentId,
    full_name: student.full_name,
    roll_no: student.roll_no,
  });

  return { student_id: studentId, password_reset: true };
}

export async function setStudentPassword(
  repo: StudentSuspensionRepository,
  studentId: string,
  newPassword: string
) {
  if (newPassword.length < MIN_STUDENT_PASSWORD_LENGTH) {
    throw new KioskServiceError(
      400,
      'PASSWORD_TOO_SHORT',
      `Password must be at least ${MIN_STUDENT_PASSWORD_LENGTH} characters.`
    );
  }
  if (newPassword.length > MAX_STUDENT_PASSWORD_LENGTH) {
    throw new KioskServiceError(400, 'PASSWORD_TOO_LONG', 'Password is too long.');
  }

  const student = await repo.findStudentById(studentId);
  if (!student) {
    throw new KioskServiceError(404, 'STUDENT_NOT_FOUND', 'Student not found.');
  }

  const passwordHash = await hashStudentPassword(newPassword);
  await repo.setPasswordHash(studentId, passwordHash);
  await repo.writeAuditLog('admin', 'admin', 'student_password_changed', {
    student_id: studentId,
    full_name: student.full_name,
    roll_no: student.roll_no,
  });

  return { student_id: studentId, has_password: true };
}
