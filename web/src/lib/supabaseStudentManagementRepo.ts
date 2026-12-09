import { getSupabaseAdmin } from './supabaseAdmin';
import type {
  BatchSummary,
  StudentManagementRepository,
} from './studentManagementTypes';

export class SupabaseStudentManagementRepository implements StudentManagementRepository {
  private get db() {
    return getSupabaseAdmin();
  }

  async listBatchesWithCounts(): Promise<BatchSummary[]> {
    const [batchesRes, studentsRes] = await Promise.all([
      this.db.from('batches').select('id, name, is_active, created_at').order('name'),
      this.db.from('students').select('batch_id'),
    ]);

    if (batchesRes.error) throw new Error(batchesRes.error.message);
    if (studentsRes.error) throw new Error(studentsRes.error.message);

    const counts = new Map<string, number>();
    for (const s of studentsRes.data ?? []) {
      const bid = s.batch_id as string;
      counts.set(bid, (counts.get(bid) ?? 0) + 1);
    }

    return (batchesRes.data ?? []).map((b: Record<string, unknown>) => ({
      id: b.id as string,
      name: b.name as string,
      is_active: Boolean(b.is_active),
      created_at: b.created_at as string,
      student_count: counts.get(b.id as string) ?? 0,
    }));
  }

  async findBatchByName(name: string) {
    const { data, error } = await this.db
      .from('batches')
      .select('id, name, is_active')
      .ilike('name', name)
      .maybeSingle();

    if (error) throw new Error(error.message);
    return data as { id: string; name: string; is_active: boolean } | null;
  }

  async findBatchById(id: string) {
    const { data, error } = await this.db
      .from('batches')
      .select('id, name, is_active')
      .eq('id', id)
      .maybeSingle();

    if (error) throw new Error(error.message);
    return data as { id: string; name: string; is_active: boolean } | null;
  }

  async createBatch(name: string, nowIso: string) {
    const { data, error } = await this.db
      .from('batches')
      .insert({ name, is_active: true, created_at: nowIso })
      .select('id, name, is_active, created_at')
      .single();

    if (error) throw new Error(error.message);
    return data as { id: string; name: string; is_active: boolean; created_at: string };
  }

  async setBatchActive(id: string, isActive: boolean) {
    const { data, error } = await this.db
      .from('batches')
      .update({ is_active: isActive })
      .eq('id', id)
      .select('id, name, is_active')
      .maybeSingle();

    if (error) throw new Error(error.message);
    return data as { id: string; name: string; is_active: boolean } | null;
  }

  async renameBatch(id: string, newName: string) {
    const { data, error } = await this.db
      .from('batches')
      .update({ name: newName })
      .eq('id', id)
      .select('id, name, is_active')
      .maybeSingle();

    if (error) throw new Error(error.message);
    return data as { id: string; name: string; is_active: boolean } | null;
  }

  async deleteBatch(id: string) {
    const { count } = await this.db
      .from('students')
      .select('id', { count: 'exact', head: true })
      .eq('batch_id', id);

    const { data, error } = await this.db
      .from('batches')
      .delete()
      .eq('id', id)
      .select('id, name')
      .maybeSingle();

    if (error) throw new Error(error.message);
    if (!data) return null;
    return {
      id: (data as Record<string, unknown>).id as string,
      name: (data as Record<string, unknown>).name as string,
      deleted_students: count ?? 0,
    };
  }

  async setBatchBulkPassword(batchId: string, passwordHash: string, overwriteExisting: boolean) {
    let query = this.db
      .from('students')
      .update({ password_hash: passwordHash, failed_attempts: 0, locked_until: null })
      .eq('batch_id', batchId);

    if (!overwriteExisting) {
      query = query.is('password_hash', null);
    }

    const { data, error } = await query.select('id');
    if (error) throw new Error(error.message);
    return data?.length ?? 0;
  }

  async findStudentByBatchAndRoll(batchId: string, rollNo: string) {
    const { data, error } = await this.db
      .from('students')
      .select('id')
      .eq('batch_id', batchId)
      .ilike('roll_no', rollNo)
      .maybeSingle();

    if (error) throw new Error(error.message);
    return data as { id: string } | null;
  }

  async findStudentBasicById(id: string) {
    const { data, error } = await this.db
      .from('students')
      .select('id, roll_no, full_name, batch_id')
      .eq('id', id)
      .maybeSingle();

    if (error) throw new Error(error.message);
    return data as { id: string; roll_no: string; full_name: string; batch_id: string } | null;
  }

  async createStudent(input: {
    batch_id: string;
    roll_no: string;
    full_name: string;
    password_hash: string | null;
    nowIso: string;
  }) {
    const { data, error } = await this.db
      .from('students')
      .insert({
        batch_id: input.batch_id,
        roll_no: input.roll_no,
        full_name: input.full_name,
        password_hash: input.password_hash,
        created_at: input.nowIso,
      })
      .select('id, batch_id, roll_no, full_name, password_hash')
      .single();

    if (error) throw new Error(error.message);
    const row = data as Record<string, unknown>;
    return {
      id: row.id as string,
      batch_id: row.batch_id as string,
      roll_no: row.roll_no as string,
      full_name: row.full_name as string,
      has_password: Boolean(row.password_hash),
    };
  }

  async deleteStudent(id: string) {
    const { data, error } = await this.db
      .from('students')
      .delete()
      .eq('id', id)
      .select('id, roll_no, full_name')
      .maybeSingle();

    if (error) throw new Error(error.message);
    return data as { id: string; roll_no: string; full_name: string } | null;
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
