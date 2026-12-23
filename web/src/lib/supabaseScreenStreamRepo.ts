import { getSupabaseAdmin } from './supabaseAdmin';
import type {
  IceCandidatePayload,
  ScreenComputerSummary,
  ScreenStreamRepository,
  ScreenStreamStatus,
  ScreenViewSessionRecord,
  SdpPayload,
} from './screenStreamTypes';

export class SupabaseScreenStreamRepository implements ScreenStreamRepository {
  private get db() {
    return getSupabaseAdmin();
  }

  private mapSession(row: Record<string, unknown>): ScreenViewSessionRecord {
    return {
      id: row.id as string,
      computer_id: row.computer_id as string,
      status: row.status as ScreenStreamStatus,
      offer_sdp: (row.offer_sdp as SdpPayload | null) ?? null,
      answer_sdp: (row.answer_sdp as SdpPayload | null) ?? null,
      pc_ice_candidates: (row.pc_ice_candidates as IceCandidatePayload[]) ?? [],
      admin_ice_candidates: (row.admin_ice_candidates as IceCandidatePayload[]) ?? [],
      fallback_frame_data: (row.fallback_frame_data as string | null) ?? null,
      fallback_frame_seq: Number(row.fallback_frame_seq ?? 0),
      requested_at: row.requested_at as string,
      heartbeat_at: row.heartbeat_at as string,
      closed_at: (row.closed_at as string | null) ?? null,
    };
  }

  async listComputersWithStudent(): Promise<ScreenComputerSummary[]> {
    const [pcsRes, sessRes] = await Promise.all([
      this.db.from('computers').select('id, pc_name, status').order('pc_name'),
      this.db
        .from('sessions')
        .select('computer_id, student_id, students(full_name, roll_no)')
        .eq('status', 'active'),
    ]);

    if (pcsRes.error) throw new Error(pcsRes.error.message);
    if (sessRes.error) throw new Error(sessRes.error.message);

    const studentByPc = new Map<string, { student_id: string; full_name: string; roll_no: string }>();
    for (const s of sessRes.data ?? []) {
      const stu = s.students as { full_name?: string; roll_no?: string } | null;
      if (stu?.full_name) {
        studentByPc.set(s.computer_id as string, {
          student_id: s.student_id as string,
          full_name: stu.full_name,
          roll_no: stu.roll_no ?? '',
        });
      }
    }

    return (pcsRes.data ?? []).map((row: Record<string, unknown>) => {
      const stu = studentByPc.get(row.id as string);
      return {
        id: row.id as string,
        pc_name: row.pc_name as string,
        status: row.status as 'online' | 'offline' | 'locked',
        student_id: stu?.student_id ?? null,
        student_name: stu?.full_name ?? null,
        student_roll_no: stu?.roll_no ?? null,
      };
    });
  }

  async findComputerById(computerId: string): Promise<ScreenComputerSummary | null> {
    const list = await this.listComputersWithStudent();
    return list.find((c) => c.id === computerId) ?? null;
  }

  async findActiveSession(computerId?: string): Promise<ScreenViewSessionRecord | null> {
    let query = this.db
      .from('screen_view_sessions')
      .select('*')
      .neq('status', 'closed')
      .order('requested_at', { ascending: false })
      .limit(1);

    if (computerId) {
      query = query.eq('computer_id', computerId);
    }

    const { data, error } = await query.maybeSingle();
    if (error) throw new Error(error.message);
    return data ? this.mapSession(data as Record<string, unknown>) : null;
  }

  async findById(id: string): Promise<ScreenViewSessionRecord | null> {
    const { data, error } = await this.db
      .from('screen_view_sessions')
      .select('*')
      .eq('id', id)
      .maybeSingle();

    if (error) throw new Error(error.message);
    return data ? this.mapSession(data as Record<string, unknown>) : null;
  }

  async closeAllActiveSessions(nowIso: string): Promise<number> {
    const { data, error } = await this.db
      .from('screen_view_sessions')
      .update({
        status: 'closed',
        fallback_frame_data: null,
        closed_at: nowIso,
      })
      .neq('status', 'closed')
      .select('id');

    if (error) throw new Error(error.message);
    return data?.length ?? 0;
  }

  async closeStaleSessions(cutoffIso: string, nowIso: string): Promise<number> {
    const { data, error } = await this.db
      .from('screen_view_sessions')
      .update({
        status: 'closed',
        fallback_frame_data: null,
        closed_at: nowIso,
      })
      .neq('status', 'closed')
      .lt('heartbeat_at', cutoffIso)
      .select('id');

    if (error) throw new Error(error.message);
    return data?.length ?? 0;
  }

  async createSession(computerId: string, nowIso: string): Promise<ScreenViewSessionRecord> {
    const { data, error } = await this.db
      .from('screen_view_sessions')
      .insert({
        computer_id: computerId,
        status: 'pending',
        requested_at: nowIso,
        heartbeat_at: nowIso,
      })
      .select('*')
      .single();

    if (error) throw new Error(error.message);
    return this.mapSession(data as Record<string, unknown>);
  }

  async updateSession(
    id: string,
    patch: {
      status?: ScreenStreamStatus;
      offer_sdp?: SdpPayload | null;
      answer_sdp?: SdpPayload | null;
      pc_ice_candidates?: IceCandidatePayload[];
      admin_ice_candidates?: IceCandidatePayload[];
      fallback_frame_data?: string | null;
      fallback_frame_seq?: number;
      heartbeat_at?: string;
      closed_at?: string | null;
    }
  ): Promise<ScreenViewSessionRecord | null> {
    const updateObj: Record<string, unknown> = {};
    if (patch.status !== undefined) updateObj.status = patch.status;
    if (patch.offer_sdp !== undefined) updateObj.offer_sdp = patch.offer_sdp;
    if (patch.answer_sdp !== undefined) updateObj.answer_sdp = patch.answer_sdp;
    if (patch.pc_ice_candidates !== undefined) updateObj.pc_ice_candidates = patch.pc_ice_candidates;
    if (patch.admin_ice_candidates !== undefined)
      updateObj.admin_ice_candidates = patch.admin_ice_candidates;
    if (patch.fallback_frame_data !== undefined)
      updateObj.fallback_frame_data = patch.fallback_frame_data;
    if (patch.fallback_frame_seq !== undefined)
      updateObj.fallback_frame_seq = patch.fallback_frame_seq;
    if (patch.heartbeat_at !== undefined) updateObj.heartbeat_at = patch.heartbeat_at;
    if (patch.closed_at !== undefined) updateObj.closed_at = patch.closed_at;

    const { data, error } = await this.db
      .from('screen_view_sessions')
      .update(updateObj)
      .eq('id', id)
      .select('*')
      .maybeSingle();

    if (error) throw new Error(error.message);
    return data ? this.mapSession(data as Record<string, unknown>) : null;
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
