export type ScheduleScope = 'global' | 'selected';

export interface ScheduleRecord {
  id: string;
  title: string;
  scope: ScheduleScope;
  days_of_week: number[];
  start_time: string;
  end_time: string;
  timezone: string;
  is_paused: boolean;
  created_at: string;
  updated_at: string;
}

export interface ScheduleTargetComputer {
  id: string;
  pc_name: string;
}

export interface ScheduleView extends ScheduleRecord {
  computers: ScheduleTargetComputer[];
  is_locked_now: boolean;
}

export interface MachineScheduleRule {
  id: string;
  title: string;
  days_of_week: number[];
  start_time: string;
  end_time: string;
}

export interface ActiveScheduleLock {
  id: string;
  title: string;
  start_time: string;
  end_time: string;
}

export interface ScheduleUpsertData {
  title: string;
  scope: ScheduleScope;
  days_of_week: number[];
  start_time: string;
  end_time: string;
  timezone: string;
  is_paused?: boolean;
  computer_ids: string[];
}

export interface ScheduleRepository {
  listAllSchedules(): Promise<{
    schedules: Array<ScheduleRecord & { computers: ScheduleTargetComputer[] }>;
    computers: ScheduleTargetComputer[];
  }>;
  findById(id: string): Promise<(ScheduleRecord & { computers: ScheduleTargetComputer[] }) | null>;
  createSchedule(input: ScheduleUpsertData & { nowIso: string }): Promise<ScheduleRecord & { computers: ScheduleTargetComputer[] }>;
  updateSchedule(
    id: string,
    patch: Partial<ScheduleUpsertData> & { nowIso: string }
  ): Promise<(ScheduleRecord & { computers: ScheduleTargetComputer[] }) | null>;
  deleteSchedule(id: string): Promise<ScheduleRecord | null>;
  listEffectiveSchedulesForComputer(computerId: string): Promise<ScheduleRecord[]>;
  writeAuditLog(
    actorType: 'admin' | 'student' | 'computer' | 'system',
    actorId: string,
    action: string,
    details: Record<string, unknown>
  ): Promise<void>;
}
