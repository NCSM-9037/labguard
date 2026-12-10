import { getSupabaseAdmin } from './supabaseAdmin';
import type {
  RawRosterStudent,
  StudentSuspensionRepository,
} from './studentSuspensionTypes';

export class SupabaseStudentRepository implements StudentSuspensionRepository {
  private get db() {
    return getSupabaseAdmin();
  }

  async listRoster(): Promise<{
    batches: Array<{ id: string; name: string }>;
    students: RawRosterStudent[];
    activeSessions: Array<{
      session_id: string;
      student_id: string;
      computer_id: string;
      pc_name: string;
      login_time: string;
    }>;
  }> {
    const [batchesRes, studentsRes, sessionsRes] = await Promise.all([
      this.db.from('batches').select('id, name').eq('is_active', true).order('name'),
      this.db
        .from('students')
        .select(
          'id, batch_id, roll_no, full_name, password_hash, suspended_until, is_suspended_indefinitely, suspension_reason, suspended_at'
        )
        .order('full_name', { ascending: true }),
      this.db
        .from('sessions')
        .select('id, student_id, computer_id, login_time, computers!sessions_computer_id_fkey(pc_name)')
        .eq('status', 'active'),
    ]);

    if (batchesRes.error) throw new Error(batchesRes.error.message);
    if (studentsRes.error) throw new Error(studentsRes.error.message);
    if (sessionsRes.error) throw new Error(sessionsRes.error.message);

    const batches = (batchesRes.data ?? []) as Array<{ id: string; name: string }>;
    const batchNameById = new Map(batches.map((b) => [b.id, b.name]));

    const students: RawRosterStudent[] = (studentsRes.data ?? []).map(
      (row: Record<string, unknown>) => ({
        id: row.id as string,
        batch_id: row.batch_id as string,
        batch_name: batchNameById.get(row.batch_id as string) ?? 'Unknown Batch',
        roll_no: row.roll_no as string,
        full_name: row.full_name as string,
        password_hash: (row.password_hash as string | null) ?? null,
        suspended_until: (row.suspended_until as string | null) ?? null,
        is_suspended_indefinitely: Boolean(row.is_suspended_indefinitely),
        suspension_reason: (row.suspension_reason as string | null) ?? null,
        suspended_at: (row.suspended_at as string | null) ?? null,
      })
    );

    const activeSessions = (sessionsRes.data ?? []).map((row: Record<string, unknown>) => {
      const comp = row.computers as { pc_name?: string } | null;
      return {
        session_id: row.id as string,
        student_id: row.student_id as string,
        computer_id: row.computer_id as string,
        pc_name: comp?.pc_name ?? 'LAB-PC',
        login_time: row.login_time as string,
      };
    });

    return { batches, students, activeSessions };
  }

  async findStudentById(studentId: string): Promise<RawRosterStudent | null> {
    const { data, error } = await this.db
      .from('students')
      .select(
        'id, batch_id, roll_no, full_name, password_hash, suspended_until, is_suspended_indefinitely, suspension_reason, suspended_at'
      )
      .eq('id', studentId)
      .maybeSingle();

    if (error) throw new Error(error.message);
    if (!data) return null;

    const row = data as Record<string, unknown>;
    return {
      id: row.id as string,
      batch_id: row.batch_id as string,
      batch_name: '',
      roll_no: row.roll_no as string,
      full_name: row.full_name as string,
      password_hash: (row.password_hash as string | null) ?? null,
      suspended_until: (row.suspended_until as string | null) ?? null,
      is_suspended_indefinitely: Boolean(row.is_suspended_indefinitely),
      suspension_reason: (row.suspension_reason as string | null) ?? null,
      suspended_at: (row.suspended_at as string | null) ?? null,
    };
  }

  async applySuspension(input: {
    studentId: string;
    suspendedUntil: string | null;
    isIndefinite: boolean;
    reason: string | null;
    suspendedAtIso: string;
  }): Promise<void> {
    const { error } = await this.db
      .from('students')
      .update({
        suspended_until: input.suspendedUntil,
        is_suspended_indefinitely: input.isIndefinite,
        suspension_reason: input.reason,
        suspended_at: input.suspendedAtIso,
      })
      .eq('id', input.studentId);

    if (error) throw new Error(error.message);
  }

  async clearSuspension(studentId: string): Promise<void> {
    const { error } = await this.db
      .from('students')
      .update({
        suspended_until: null,
        is_suspended_indefinitely: false,
        suspension_reason: null,
        suspended_at: null,
      })
      .eq('id', studentId);

    if (error) throw new Error(error.message);
  }

  private async updateStudentPasswordRow(
    studentId: string,
    passwordHash: string | null
  ): Promise<void> {
    const { error } = await this.db
      .from('students')
      .update({
        password_hash: passwordHash,
        failed_attempts: 0,
        locked_until: null,
      })
      .eq('id', studentId);

    if (error) throw new Error(error.message);
  }

  async resetPassword(studentId: string): Promise<void> {
    await this.updateStudentPasswordRow(studentId, null);
  }

  async setPasswordHash(studentId: string, passwordHash: string): Promise<void> {
    await this.updateStudentPasswordRow(studentId, passwordHash);
  }

  async closeActiveSessionsForStudent(studentId: string, nowIso: string): Promise<number> {
    const { data: activeRows, error: findErr } = await this.db
      .from('sessions')
      .select('id, computer_id')
      .eq('student_id', studentId)
      .eq('status', 'active');

    if (findErr) throw new Error(findErr.message);
    if (!activeRows || activeRows.length === 0) return 0;

    const sessionIds = activeRows.map((r) => r.id as string);
    const computerIds = activeRows.map((r) => r.computer_id as string);

    const { error: closeErr } = await this.db
      .from('sessions')
      .update({
        status: 'closed',
        logout_time: nowIso,
        last_seen_at: nowIso,
        logout_reason: 'suspended',
      })
      .in('id', sessionIds);

    if (closeErr) throw new Error(closeErr.message);

    const { error: compErr } = await this.db
      .from('computers')
      .update({
        status: 'locked',
        active_session_id: null,
        active_app: null,
        active_window_title: null,
        active_domain: null,
        running_apps: [],
      })
      .in('id', computerIds);

    if (compErr) throw new Error(compErr.message);
    return sessionIds.length;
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
