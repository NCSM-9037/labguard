import { getSupabaseAdmin } from './supabaseAdmin';
import type {
  BatchRecord,
  ClosedSessionSuspensionInfo,
  ComputerRecord,
  ComputerStatus,
  KioskRepository,
  LogoutReason,
  SessionRecord,
  StudentRecord,
} from './kioskTypes';

export async function queryClosedSessionSuspensionInfo(
  db: ReturnType<typeof getSupabaseAdmin>,
  sessionId: string,
  computerId: string
): Promise<ClosedSessionSuspensionInfo | null> {
  const { data, error } = await db
    .from('sessions')
    .select(
      'logout_reason, students(full_name, roll_no, is_suspended_indefinitely, suspended_until, suspension_reason)'
    )
    .eq('id', sessionId)
    .eq('computer_id', computerId)
    .maybeSingle();

  if (error || !data) return null;

  const reason = (data.logout_reason as LogoutReason | null) ?? null;
  if (reason !== 'suspended') {
    return { logout_reason: reason, suspension: null };
  }

  const stu = data.students as {
    full_name?: string;
    roll_no?: string;
    is_suspended_indefinitely?: boolean;
    suspended_until?: string | null;
    suspension_reason?: string | null;
  } | null;

  return {
    logout_reason: 'suspended',
    suspension: stu
      ? {
          student_name: stu.full_name ?? 'Student',
          roll_no: stu.roll_no ?? '-',
          is_suspended_indefinitely: Boolean(stu.is_suspended_indefinitely),
          suspended_until: stu.suspended_until ?? null,
          suspension_reason: stu.suspension_reason ?? null,
        }
      : null,
  };
}

export class SupabaseKioskRepository implements KioskRepository {
  private get db() {
    return getSupabaseAdmin();
  }

  async findComputerByTokenHash(tokenHash: string): Promise<ComputerRecord | null> {
    const { data, error } = await this.db
      .from('computers')
      .select('id, pc_name, machine_token_hash, status, last_heartbeat_at')
      .eq('machine_token_hash', tokenHash)
      .maybeSingle();

    if (error) throw new Error(error.message);
    return data as ComputerRecord | null;
  }

  async updateComputerStatus(
    computerId: string,
    status: ComputerStatus,
    heartbeatAt: string
  ): Promise<void> {
    const patch: Record<string, unknown> = { status, last_heartbeat_at: heartbeatAt };
    if (status !== 'online') {
      patch.active_session_id = null;
      patch.active_app = null;
      patch.active_window_title = null;
      patch.active_domain = null;
      patch.running_apps = [];
    }
    const { error } = await this.db
      .from('computers')
      .update(patch)
      .eq('id', computerId);

    if (error) throw new Error(error.message);
  }

  async listActiveBatches(): Promise<BatchRecord[]> {
    const { data, error } = await this.db
      .from('batches')
      .select('id, name, is_active')
      .eq('is_active', true)
      .order('name', { ascending: true });

    if (error) throw new Error(error.message);
    return (data ?? []) as BatchRecord[];
  }

  async listStudentsByBatchIds(batchIds: string[]): Promise<StudentRecord[]> {
    if (batchIds.length === 0) return [];
    const { data, error } = await this.db
      .from('students')
      .select(
        'id, batch_id, roll_no, full_name, password_hash, failed_attempts, locked_until, suspended_until, is_suspended_indefinitely, suspension_reason, suspended_at'
      )
      .in('batch_id', batchIds);

    if (error) throw new Error(error.message);
    return (data ?? []) as StudentRecord[];
  }

  async findStudentById(studentId: string): Promise<StudentRecord | null> {
    const { data, error } = await this.db
      .from('students')
      .select(
        'id, batch_id, roll_no, full_name, password_hash, failed_attempts, locked_until, suspended_until, is_suspended_indefinitely, suspension_reason, suspended_at'
      )
      .eq('id', studentId)
      .maybeSingle();

    if (error) throw new Error(error.message);
    return data as StudentRecord | null;
  }

  async setStudentPasswordHash(studentId: string, passwordHash: string): Promise<boolean> {
    const { data, error } = await this.db
      .from('students')
      .update({ password_hash: passwordHash, failed_attempts: 0, locked_until: null })
      .eq('id', studentId)
      .is('password_hash', null)
      .select('id');

    if (error) throw new Error(error.message);
    return Array.isArray(data) && data.length > 0;
  }

  async recordFailedAttempt(
    studentId: string,
    failedAttempts: number,
    lockedUntil: string | null
  ): Promise<void> {
    const { error } = await this.db
      .from('students')
      .update({ failed_attempts: failedAttempts, locked_until: lockedUntil })
      .eq('id', studentId);

    if (error) throw new Error(error.message);
  }

  async resetFailedAttempts(studentId: string): Promise<void> {
    const { error } = await this.db
      .from('students')
      .update({ failed_attempts: 0, locked_until: null })
      .eq('id', studentId);

    if (error) throw new Error(error.message);
  }

  async findActiveSessionByStudent(
    studentId: string
  ): Promise<(SessionRecord & { pc_name?: string }) | null> {
    const { data, error } = await this.db
      .from('sessions')
      .select('id, student_id, computer_id, login_time, logout_time, last_seen_at, status, logout_reason')
      .eq('student_id', studentId)
      .eq('status', 'active')
      .order('login_time', { ascending: false })
      .limit(1);

    if (error) throw new Error(error.message);
    const row = data?.[0];
    if (!row) return null;

    const { data: comp } = await this.db
      .from('computers')
      .select('pc_name')
      .eq('id', row.computer_id)
      .maybeSingle();

    return {
      ...(row as SessionRecord),
      pc_name: (comp?.pc_name as string | undefined) ?? undefined,
    };
  }

  async findActiveSessionByComputer(computerId: string): Promise<SessionRecord | null> {
    const { data, error } = await this.db
      .from('sessions')
      .select('id, student_id, computer_id, login_time, logout_time, last_seen_at, status, logout_reason')
      .eq('computer_id', computerId)
      .eq('status', 'active')
      .order('login_time', { ascending: false })
      .limit(1);

    if (error) throw new Error(error.message);
    return (data?.[0] as SessionRecord | undefined) ?? null;
  }

  async createSession(
    studentId: string,
    computerId: string,
    nowIso: string
  ): Promise<SessionRecord> {
    const { data, error } = await this.db
      .from('sessions')
      .insert({
        student_id: studentId,
        computer_id: computerId,
        login_time: nowIso,
        last_seen_at: nowIso,
        status: 'active',
      })
      .select('id, student_id, computer_id, login_time, logout_time, last_seen_at, status, logout_reason')
      .single();

    if (error) throw new Error(error.message);
    return data as SessionRecord;
  }

  async closeSession(
    sessionId: string,
    computerId: string,
    reason: LogoutReason,
    nowIso: string
  ): Promise<SessionRecord | null> {
    // Allow closing active sessions OR reconciling a session provisionally marked 'disconnect'
    const { data, error } = await this.db
      .from('sessions')
      .update({
        status: 'closed',
        logout_time: nowIso,
        last_seen_at: nowIso,
        logout_reason: reason,
      })
      .eq('id', sessionId)
      .eq('computer_id', computerId)
      .or('status.eq.active,logout_reason.eq.disconnect')
      .select('id, student_id, computer_id, login_time, logout_time, last_seen_at, status, logout_reason')
      .maybeSingle();

    if (error) throw new Error(error.message);
    return data as SessionRecord | null;
  }

  async touchSession(
    sessionId: string,
    computerId: string,
    nowIso: string
  ): Promise<SessionRecord | null> {
    const { data, error } = await this.db
      .from('sessions')
      .update({ last_seen_at: nowIso })
      .eq('id', sessionId)
      .eq('computer_id', computerId)
      .eq('status', 'active')
      .select('id, student_id, computer_id, login_time, logout_time, last_seen_at, status, logout_reason')
      .maybeSingle();

    if (error) throw new Error(error.message);
    return data as SessionRecord | null;
  }

  async findClosedSessionSuspensionInfo(
    sessionId: string,
    computerId: string
  ): Promise<ClosedSessionSuspensionInfo | null> {
    return queryClosedSessionSuspensionInfo(this.db, sessionId, computerId);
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
