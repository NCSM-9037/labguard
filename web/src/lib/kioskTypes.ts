export type ComputerStatus = 'online' | 'offline' | 'locked';
export type LogoutReason =
  | 'normal'
  | 'forced'
  | 'shutdown'
  | 'unexpected_shutdown'
  | 'schedule'
  | 'idle'
  | 'disconnect'
  | 'suspended';

export interface ComputerRecord {
  id: string;
  pc_name: string;
  machine_token_hash: string;
  status: ComputerStatus;
  last_heartbeat_at: string | null;
}

export interface BatchRecord {
  id: string;
  name: string;
  is_active: boolean;
}

export interface StudentRecord {
  id: string;
  batch_id: string;
  roll_no: string;
  full_name: string;
  password_hash: string | null;
  failed_attempts: number;
  locked_until: string | null;
  suspended_until?: string | null;
  is_suspended_indefinitely?: boolean;
  suspension_reason?: string | null;
  suspended_at?: string | null;
}

export interface SessionRecord {
  id: string;
  student_id: string;
  computer_id: string;
  login_time: string;
  logout_time: string | null;
  last_seen_at: string;
  status: 'active' | 'closed';
  logout_reason: LogoutReason | null;
}

export interface KioskBootstrapPayload {
  computer: {
    id: string;
    pc_name: string;
    status: ComputerStatus;
  };
  batches: Array<{
    id: string;
    name: string;
    students: Array<{
      id: string;
      roll_no: string;
      full_name: string;
      has_password: boolean;
      is_suspended: boolean;
      is_suspended_indefinitely: boolean;
      suspended_until: string | null;
      suspension_reason: string | null;
    }>;
  }>;
}

export interface KioskAuthResult {
  session_id: string;
  login_time: string;
  student: {
    id: string;
    roll_no: string;
    full_name: string;
    batch_id: string;
  };
}

export interface ClosedSessionSuspensionInfo {
  logout_reason: LogoutReason | null;
  suspension: {
    student_name: string;
    roll_no: string;
    is_suspended_indefinitely: boolean;
    suspended_until: string | null;
    suspension_reason: string | null;
  } | null;
}

export interface KioskRepository {
  findComputerByTokenHash(tokenHash: string): Promise<ComputerRecord | null>;
  updateComputerStatus(computerId: string, status: ComputerStatus, heartbeatAt: string): Promise<void>;
  listActiveBatches(): Promise<BatchRecord[]>;
  listStudentsByBatchIds(batchIds: string[]): Promise<StudentRecord[]>;
  findStudentById(studentId: string): Promise<StudentRecord | null>;
  setStudentPasswordHash(studentId: string, passwordHash: string): Promise<boolean>;
  recordFailedAttempt(studentId: string, failedAttempts: number, lockedUntil: string | null): Promise<void>;
  resetFailedAttempts(studentId: string): Promise<void>;
  findActiveSessionByStudent(studentId: string): Promise<(SessionRecord & { pc_name?: string }) | null>;
  findActiveSessionByComputer(computerId: string): Promise<SessionRecord | null>;
  createSession(studentId: string, computerId: string, nowIso: string): Promise<SessionRecord>;
  closeSession(sessionId: string, computerId: string, reason: LogoutReason, nowIso: string): Promise<SessionRecord | null>;
  touchSession(sessionId: string, computerId: string, nowIso: string): Promise<SessionRecord | null>;
  findClosedSessionSuspensionInfo?(sessionId: string, computerId: string): Promise<ClosedSessionSuspensionInfo | null>;
  writeAuditLog(actorType: 'admin' | 'student' | 'computer' | 'system', actorId: string, action: string, details: Record<string, unknown>): Promise<void>;
}
