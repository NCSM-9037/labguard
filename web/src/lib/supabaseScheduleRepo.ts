import { getSupabaseAdmin } from './supabaseAdmin';
import type {
  ScheduleRecord,
  ScheduleRepository,
  ScheduleScope,
  ScheduleTargetComputer,
  ScheduleUpsertData,
} from './scheduleTypes';

export class SupabaseScheduleRepository implements ScheduleRepository {
  private get db() {
    return getSupabaseAdmin();
  }

  private mapSchedule(row: Record<string, unknown>): ScheduleRecord {
    return {
      id: row.id as string,
      title: row.title as string,
      scope: row.scope as ScheduleScope,
      days_of_week: (row.days_of_week as number[]) ?? [],
      start_time: row.start_time as string,
      end_time: row.end_time as string,
      timezone: (row.timezone as string) || 'Asia/Kolkata',
      is_paused: Boolean(row.is_paused),
      created_at: row.created_at as string,
      updated_at: row.updated_at as string,
    };
  }

  async listAllSchedules(): Promise<{
    schedules: Array<ScheduleRecord & { computers: ScheduleTargetComputer[] }>;
    computers: ScheduleTargetComputer[];
  }> {
    const [schedRes, linkRes, pcsRes] = await Promise.all([
      this.db.from('schedules').select('*').order('created_at', { ascending: false }),
      this.db.from('schedule_computers').select('schedule_id, computer_id'),
      this.db.from('computers').select('id, pc_name').order('pc_name', { ascending: true }),
    ]);

    if (schedRes.error) throw new Error(schedRes.error.message);
    if (linkRes.error) throw new Error(linkRes.error.message);
    if (pcsRes.error) throw new Error(pcsRes.error.message);

    const computers = (pcsRes.data ?? []) as ScheduleTargetComputer[];
    const pcMap = new Map(computers.map((c) => [c.id, c]));

    const linksBySchedule = new Map<string, ScheduleTargetComputer[]>();
    for (const row of linkRes.data ?? []) {
      const sid = row.schedule_id as string;
      const cid = row.computer_id as string;
      const pc = pcMap.get(cid);
      if (!pc) continue;
      const list = linksBySchedule.get(sid) ?? [];
      list.push(pc);
      linksBySchedule.set(sid, list);
    }

    const schedules = (schedRes.data ?? []).map((row: Record<string, unknown>) => {
      const mapped = this.mapSchedule(row);
      return {
        ...mapped,
        computers: mapped.scope === 'selected' ? linksBySchedule.get(mapped.id) ?? [] : [],
      };
    });

    return { schedules, computers };
  }

  async findById(
    id: string
  ): Promise<(ScheduleRecord & { computers: ScheduleTargetComputer[] }) | null> {
    const { data, error } = await this.db
      .from('schedules')
      .select('*')
      .eq('id', id)
      .maybeSingle();

    if (error) throw new Error(error.message);
    if (!data) return null;

    const mapped = this.mapSchedule(data as Record<string, unknown>);
    if (mapped.scope !== 'selected') {
      return { ...mapped, computers: [] };
    }

    const { data: links, error: linkErr } = await this.db
      .from('schedule_computers')
      .select('computer_id, computers(id, pc_name)')
      .eq('schedule_id', id);

    if (linkErr) throw new Error(linkErr.message);

    const computers: ScheduleTargetComputer[] = (links ?? [])
      .map((l: Record<string, unknown>) => l.computers as ScheduleTargetComputer | null)
      .filter((c): c is ScheduleTargetComputer => Boolean(c));

    return { ...mapped, computers };
  }

  async createSchedule(
    input: ScheduleUpsertData & { nowIso: string }
  ): Promise<ScheduleRecord & { computers: ScheduleTargetComputer[] }> {
    const { data, error } = await this.db
      .from('schedules')
      .insert({
        title: input.title,
        scope: input.scope,
        days_of_week: input.days_of_week,
        start_time: input.start_time,
        end_time: input.end_time,
        timezone: input.timezone,
        is_paused: Boolean(input.is_paused),
        created_at: input.nowIso,
        updated_at: input.nowIso,
      })
      .select('*')
      .single();

    if (error) throw new Error(error.message);
    const createdId = (data as Record<string, unknown>).id as string;

    if (input.scope === 'selected' && input.computer_ids.length > 0) {
      const rows = input.computer_ids.map((cid) => ({
        schedule_id: createdId,
        computer_id: cid,
      }));
      const { error: linkErr } = await this.db.from('schedule_computers').insert(rows);
      if (linkErr) throw new Error(linkErr.message);
    }

    const full = await this.findById(createdId);
    if (!full) throw new Error('Created schedule could not be loaded.');
    return full;
  }

  async updateSchedule(
    id: string,
    patch: Partial<ScheduleUpsertData> & { nowIso: string }
  ): Promise<(ScheduleRecord & { computers: ScheduleTargetComputer[] }) | null> {
    const updatePayload: Record<string, unknown> = {
      updated_at: patch.nowIso,
    };
    if (patch.title !== undefined) updatePayload.title = patch.title;
    if (patch.scope !== undefined) updatePayload.scope = patch.scope;
    if (patch.days_of_week !== undefined) updatePayload.days_of_week = patch.days_of_week;
    if (patch.start_time !== undefined) updatePayload.start_time = patch.start_time;
    if (patch.end_time !== undefined) updatePayload.end_time = patch.end_time;
    if (patch.timezone !== undefined) updatePayload.timezone = patch.timezone;
    if (patch.is_paused !== undefined) updatePayload.is_paused = patch.is_paused;

    const { data, error } = await this.db
      .from('schedules')
      .update(updatePayload)
      .eq('id', id)
      .select('*')
      .maybeSingle();

    if (error) throw new Error(error.message);
    if (!data) return null;

    if (patch.scope !== undefined || patch.computer_ids !== undefined) {
      const { error: delErr } = await this.db
        .from('schedule_computers')
        .delete()
        .eq('schedule_id', id);
      if (delErr) throw new Error(delErr.message);

      const finalScope = (data as Record<string, unknown>).scope as ScheduleScope;
      if (finalScope === 'selected' && patch.computer_ids && patch.computer_ids.length > 0) {
        const rows = patch.computer_ids.map((cid) => ({
          schedule_id: id,
          computer_id: cid,
        }));
        const { error: insErr } = await this.db.from('schedule_computers').insert(rows);
        if (insErr) throw new Error(insErr.message);
      }
    }

    return this.findById(id);
  }

  async deleteSchedule(id: string): Promise<ScheduleRecord | null> {
    const { data, error } = await this.db
      .from('schedules')
      .delete()
      .eq('id', id)
      .select('*')
      .maybeSingle();

    if (error) throw new Error(error.message);
    return data ? this.mapSchedule(data as Record<string, unknown>) : null;
  }

  async listEffectiveSchedulesForComputer(computerId: string): Promise<ScheduleRecord[]> {
    const [globalRes, mappedRes] = await Promise.all([
      this.db
        .from('schedules')
        .select('*')
        .eq('is_paused', false)
        .eq('scope', 'global'),
      this.db
        .from('schedule_computers')
        .select('schedule_id')
        .eq('computer_id', computerId),
    ]);

    if (globalRes.error) throw new Error(globalRes.error.message);
    if (mappedRes.error) throw new Error(mappedRes.error.message);

    const rows = (globalRes.data ?? []).map((r) => this.mapSchedule(r as Record<string, unknown>));

    const mappedIds = Array.from(
      new Set((mappedRes.data ?? []).map((m) => m.schedule_id as string))
    );
    if (mappedIds.length > 0) {
      const { data: selectedData, error: selErr } = await this.db
        .from('schedules')
        .select('*')
        .eq('is_paused', false)
        .eq('scope', 'selected')
        .in('id', mappedIds);
      if (selErr) throw new Error(selErr.message);
      for (const r of selectedData ?? []) {
        rows.push(this.mapSchedule(r as Record<string, unknown>));
      }
    }

    return rows.sort((a, b) => a.id.localeCompare(b.id));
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
