import { describe, expect, it } from 'vitest';
import {
  assertComputerNotScheduleLocked,
  computeSchedulesHash,
  createSchedule,
  isScheduleActiveAt,
  updateSchedule,
} from '../src/lib/scheduleService';
import type {
  ScheduleRecord,
  ScheduleRepository,
  ScheduleTargetComputer,
  ScheduleUpsertData,
} from '../src/lib/scheduleTypes';

class FakeScheduleRepo implements ScheduleRepository {
  records: Array<ScheduleRecord & { computers: ScheduleTargetComputer[] }> = [];
  audits: Array<{ action: string; details: Record<string, unknown> }> = [];
  private seq = 1;

  async listAllSchedules() {
    return {
      schedules: this.records,
      computers: [
        { id: 'pc-1', pc_name: 'LAB-PC-01' },
        { id: 'pc-2', pc_name: 'LAB-PC-02' },
      ],
    };
  }

  async findById(id: string) {
    return this.records.find((r) => r.id === id) ?? null;
  }

  async createSchedule(input: ScheduleUpsertData & { nowIso: string }) {
    const rec: ScheduleRecord & { computers: ScheduleTargetComputer[] } = {
      id: `sched-${this.seq++}`,
      title: input.title,
      scope: input.scope,
      days_of_week: input.days_of_week,
      start_time: input.start_time,
      end_time: input.end_time,
      timezone: input.timezone,
      is_paused: Boolean(input.is_paused),
      created_at: input.nowIso,
      updated_at: input.nowIso,
      computers: input.computer_ids.map((id) => ({ id, pc_name: id.toUpperCase() })),
    };
    this.records.push(rec);
    return rec;
  }

  async updateSchedule(id: string, patch: Partial<ScheduleUpsertData> & { nowIso: string }) {
    const idx = this.records.findIndex((r) => r.id === id);
    if (idx === -1) return null;
    const prev = this.records[idx];
    const next: ScheduleRecord & { computers: ScheduleTargetComputer[] } = {
      ...prev,
      title: patch.title ?? prev.title,
      scope: patch.scope ?? prev.scope,
      days_of_week: patch.days_of_week ?? prev.days_of_week,
      start_time: patch.start_time ?? prev.start_time,
      end_time: patch.end_time ?? prev.end_time,
      timezone: patch.timezone ?? prev.timezone,
      is_paused: patch.is_paused ?? prev.is_paused,
      updated_at: patch.nowIso,
      computers:
        patch.scope === 'global'
          ? []
          : patch.computer_ids
          ? patch.computer_ids.map((cid) => ({ id: cid, pc_name: cid.toUpperCase() }))
          : prev.computers,
    };
    this.records[idx] = next;
    return next;
  }

  async deleteSchedule(id: string) {
    const idx = this.records.findIndex((r) => r.id === id);
    if (idx === -1) return null;
    const [removed] = this.records.splice(idx, 1);
    return removed;
  }

  async listEffectiveSchedulesForComputer(computerId: string) {
    return this.records.filter(
      (r) =>
        !r.is_paused &&
        (r.scope === 'global' || r.computers.some((c) => c.id === computerId))
    );
  }

  async writeAuditLog(
    _actorType: 'admin' | 'student' | 'computer' | 'system',
    _actorId: string,
    action: string,
    details: Record<string, unknown>
  ) {
    this.audits.push({ action, details });
  }
}

describe('scheduleService', () => {
  it('evaluates same-day and overnight windows accurately in target timezone', () => {
    const lunch = {
      days_of_week: [1, 2, 3, 4, 5], // Mon-Fri
      start_time: '13:00',
      end_time: '14:00',
      timezone: 'UTC',
      is_paused: false,
    };

    // Monday 2026-12-07 13:00 UTC -> active
    expect(isScheduleActiveAt(lunch, new Date('2026-12-07T13:00:00Z'))).toBe(true);
    // Monday 2026-12-07 13:59 UTC -> active
    expect(isScheduleActiveAt(lunch, new Date('2026-12-07T13:59:00Z'))).toBe(true);
    // Monday 2026-12-07 14:00 UTC -> unlocked
    expect(isScheduleActiveAt(lunch, new Date('2026-12-07T14:00:00Z'))).toBe(false);
    // Sunday 2026-12-06 13:30 UTC -> not scheduled day
    expect(isScheduleActiveAt(lunch, new Date('2026-12-06T13:30:00Z'))).toBe(false);

    const overnight = {
      days_of_week: [6], // Saturday night 22:00 -> Sunday 06:00
      start_time: '22:00',
      end_time: '06:00',
      timezone: 'UTC',
      is_paused: false,
    };

    expect(isScheduleActiveAt(overnight, new Date('2026-12-05T22:30:00Z'))).toBe(true); // Sat 22:30
    expect(isScheduleActiveAt(overnight, new Date('2026-12-06T05:59:00Z'))).toBe(true); // Sun 05:59
    expect(isScheduleActiveAt(overnight, new Date('2026-12-06T06:00:00Z'))).toBe(false); // Sun 06:00
  });

  it('ignores paused schedules and blocks login only for targeted PCs', async () => {
    const repo = new FakeScheduleRepo();
    const created = await createSchedule(repo, {
      title: 'Lab Maintenance',
      scope: 'selected',
      computer_ids: ['pc-1'],
      days_of_week: [2], // Tuesday
      start_time: '10:00',
      end_time: '12:00',
      timezone: 'UTC',
    });

    const tuesday11am = new Date('2026-12-08T11:00:00Z');
    await expect(
      assertComputerNotScheduleLocked(repo, 'pc-1', tuesday11am)
    ).rejects.toThrow(/Lab Maintenance/);

    // pc-2 is not selected
    await expect(
      assertComputerNotScheduleLocked(repo, 'pc-2', tuesday11am)
    ).resolves.toBeUndefined();

    // Pause schedule -> pc-1 can log in
    await updateSchedule(repo, created.id, { is_paused: true });
    await expect(
      assertComputerNotScheduleLocked(repo, 'pc-1', tuesday11am)
    ).resolves.toBeUndefined();
  });

  it('produces a deterministic schedules hash regardless of insertion order', () => {
    const a = { id: '1', title: 'A', days_of_week: [1, 2], start_time: '09:00', end_time: '10:00' };
    const b = { id: '2', title: 'B', days_of_week: [5, 3], start_time: '20:00', end_time: '07:00' };

    expect(computeSchedulesHash([a, b])).toBe(computeSchedulesHash([b, a]));
  });
});
