export type SuspensionMode = 'duration' | 'indefinite';

export interface StudentRosterItem {
  id: string;
  batch_id: string;
  batch_name: string;
  roll_no: string;
  full_name: string;
  has_password: boolean;
  is_suspended: boolean;
  is_suspended_indefinitely: boolean;
  suspended_until: string | null;
  suspension_reason: string | null;
  suspended_at: string | null;
  active_session: {
    session_id: string;
    computer_id: string;
    pc_name: string;
    login_time: string;
  } | null;
}

export interface RawRosterStudent {
  id: string;
  batch_id: string;
  batch_name: string;
  roll_no: string;
  full_name: string;
  password_hash: string | null;
  suspended_until: string | null;
  is_suspended_indefinitely: boolean;
  suspension_reason: string | null;
  suspended_at: string | null;
}

export interface StudentSuspensionRepository {
  listRoster(): Promise<{
    batches: Array<{ id: string; name: string }>;
    students: RawRosterStudent[];
    activeSessions: Array<{
      session_id: string;
      student_id: string;
      computer_id: string;
      pc_name: string;
      login_time: string;
    }>;
  }>;
  findStudentById(studentId: string): Promise<RawRosterStudent | null>;
  applySuspension(input: {
    studentId: string;
    suspendedUntil: string | null;
    isIndefinite: boolean;
    reason: string | null;
    suspendedAtIso: string;
  }): Promise<void>;
  clearSuspension(studentId: string): Promise<void>;
  resetPassword(studentId: string): Promise<void>;
  setPasswordHash(studentId: string, passwordHash: string): Promise<void>;
  closeActiveSessionsForStudent(studentId: string, nowIso: string): Promise<number>;
  writeAuditLog(
    actorType: 'admin' | 'student' | 'computer' | 'system',
    actorId: string,
    action: string,
    details: Record<string, unknown>
  ): Promise<void>;
}
