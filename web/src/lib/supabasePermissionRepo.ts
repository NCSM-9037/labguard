import { getSupabaseAdmin } from './supabaseAdmin';
import type {
  PermissionRepository,
  PermissionRequestRecord,
  PermissionRequestView,
  PermissionResourceType,
} from './permissionTypes';

export class SupabasePermissionRepository implements PermissionRepository {
  private get db() {
    return getSupabaseAdmin();
  }

  async findActiveSessionById(sessionId: string, computerId: string) {
    const { data, error } = await this.db
      .from('sessions')
      .select('id, student_id, computer_id')
      .eq('id', sessionId)
      .eq('computer_id', computerId)
      .eq('status', 'active')
      .maybeSingle();

    if (error) throw new Error(error.message);
    return data as { id: string; student_id: string; computer_id: string } | null;
  }

  async findPendingRequest(computerId: string, resourceType: PermissionResourceType) {
    const { data, error } = await this.db
      .from('permission_requests')
      .select('*')
      .eq('computer_id', computerId)
      .eq('resource_type', resourceType)
      .eq('status', 'pending')
      .maybeSingle();

    if (error) throw new Error(error.message);
    return data as PermissionRequestRecord | null;
  }

  async createPermissionRequest(input: {
    session_id: string;
    student_id: string;
    computer_id: string;
    resource_type: PermissionResourceType;
    reason: string;
    nowIso: string;
  }) {
    const { data, error } = await this.db
      .from('permission_requests')
      .insert({
        session_id: input.session_id,
        student_id: input.student_id,
        computer_id: input.computer_id,
        resource_type: input.resource_type,
        reason: input.reason,
        status: 'pending',
        requested_at: input.nowIso,
      })
      .select('*')
      .single();

    if (error) throw new Error(error.message);
    return data as PermissionRequestRecord;
  }

  async listSessionPermissions(sessionId: string, computerId: string) {
    const { data, error } = await this.db
      .from('permission_requests')
      .select('*')
      .eq('session_id', sessionId)
      .eq('computer_id', computerId)
      .order('requested_at', { ascending: false })
      .limit(20);

    if (error) throw new Error(error.message);
    return (data ?? []) as PermissionRequestRecord[];
  }

  async listAllPermissionsWithDetails(limit: number): Promise<PermissionRequestView[]> {
    const { data, error } = await this.db
      .from('permission_requests')
      .select(`
        *,
        students ( full_name, roll_no, batches ( name ) ),
        computers ( pc_name )
      `)
      .order('requested_at', { ascending: false })
      .limit(limit);

    if (error) throw new Error(error.message);

    return (data ?? []).map((row: Record<string, unknown>) => {
      const stu = row.students as {
        full_name?: string;
        roll_no?: string;
        batches?: { name?: string } | null;
      } | null;
      const comp = row.computers as { pc_name?: string } | null;
      return {
        id: row.id as string,
        session_id: row.session_id as string,
        student_id: row.student_id as string,
        computer_id: row.computer_id as string,
        resource_type: row.resource_type as PermissionResourceType,
        reason: row.reason as string,
        status: row.status as PermissionRequestView['status'],
        duration_minutes: row.duration_minutes as number,
        admin_note: (row.admin_note as string | null) ?? null,
        requested_at: row.requested_at as string,
        decided_at: (row.decided_at as string | null) ?? null,
        expires_at: (row.expires_at as string | null) ?? null,
        student_name: stu?.full_name ?? 'Unknown Student',
        student_roll_no: stu?.roll_no ?? '-',
        batch_name: stu?.batches?.name ?? '-',
        pc_name: comp?.pc_name ?? 'Unknown PC',
      };
    });
  }

  async findPermissionById(id: string) {
    const { data, error } = await this.db
      .from('permission_requests')
      .select('*')
      .eq('id', id)
      .maybeSingle();

    if (error) throw new Error(error.message);
    return data as PermissionRequestRecord | null;
  }

  async updatePermissionDecision(input: {
    id: string;
    status: 'approved' | 'rejected';
    duration_minutes: number;
    admin_note: string | null;
    decided_at: string;
    expires_at: string | null;
  }) {
    const { data, error } = await this.db
      .from('permission_requests')
      .update({
        status: input.status,
        duration_minutes: input.duration_minutes,
        admin_note: input.admin_note,
        decided_at: input.decided_at,
        expires_at: input.expires_at,
      })
      .eq('id', input.id)
      .eq('status', 'pending')
      .select('*')
      .maybeSingle();

    if (error) throw new Error(error.message);
    return data as PermissionRequestRecord | null;
  }

  async revokePermission(id: string, nowIso: string) {
    const { data, error } = await this.db
      .from('permission_requests')
      .update({
        status: 'revoked',
        expires_at: nowIso,
      })
      .eq('id', id)
      .eq('status', 'approved')
      .select('*')
      .maybeSingle();

    if (error) throw new Error(error.message);
    return data as PermissionRequestRecord | null;
  }

  async markExpiredPermissions(nowIso: string): Promise<number> {
    const { data, error } = await this.db
      .from('permission_requests')
      .update({ status: 'expired' })
      .eq('status', 'approved')
      .lt('expires_at', nowIso)
      .select('id');

    if (error) throw new Error(error.message);
    return Array.isArray(data) ? data.length : 0;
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
