import crypto from 'node:crypto';
import { KioskServiceError } from './kioskService';
import type {
  ActiveScheduleLock,
  MachineScheduleRule,
  ScheduleRecord,
  ScheduleRepository,
  ScheduleScope,
  ScheduleTargetComputer,
  ScheduleUpsertData,
  ScheduleView,
} from './scheduleTypes';

const HHMM_REGEX = /^([01]\d|2[0-3]):([0-5]\d)$/;

const WEEKDAY_INDEX: Record<string, number> = {
  Sun: 0,
  Mon: 1,
  Tue: 2,
  Wed: 3,
  Thu: 4,
  Fri: 5,
  Sat: 6,
};

export function parseTimeToMinutes(hhmm: string): number {
  const trimmed = hhmm.trim();
  const match = HHMM_REGEX.exec(trimmed);
  if (!match) {
    throw new KioskServiceError(400, 'INVALID_TIME', `Invalid time format "${hhmm}". Use HH:mm.`);
  }
  return Number(match[1]) * 60 + Number(match[2]);
}

export function normalizeDaysOfWeek(days: number[]): number[] {
  const unique = Array.from(new Set(days.filter((d) => Number.isInteger(d) && d >= 0 && d <= 6))).sort(
    (a, b) => a - b
  );
  if (unique.length === 0) {
    throw new KioskServiceError(400, 'DAYS_REQUIRED', 'Select at least one day of the week.');
  }
  return unique;
}

export function sanitizeTimezone(tz?: string | null): string {
  const candidate = (tz ?? '').trim() || 'Asia/Kolkata';
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: candidate });
    return candidate;
  } catch {
    return 'Asia/Kolkata';
  }
}

export function getLocalDayAndMinutes(date: Date, timeZone: string): { day: number; minutes: number } {
  const tz = sanitizeTimezone(timeZone);
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: tz,
    weekday: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(date);

  const weekdayPart = parts.find((p) => p.type === 'weekday')?.value ?? 'Sun';
  let hour = Number(parts.find((p) => p.type === 'hour')?.value ?? '0');
  const minute = Number(parts.find((p) => p.type === 'minute')?.value ?? '0');
  if (hour === 24) hour = 0;

  return {
    day: WEEKDAY_INDEX[weekdayPart] ?? 0,
    minutes: hour * 60 + minute,
  };
}

/**
 * Checks whether a schedule rule locks computers at `date`.
 * Supports both same-day windows (09:00-17:00) and overnight windows (21:00-07:00).
 */
export function isScheduleActiveAt(
  rule: Pick<ScheduleRecord, 'days_of_week' | 'start_time' | 'end_time' | 'timezone' | 'is_paused'>,
  date: Date = new Date()
): boolean {
  if (rule.is_paused) return false;

  const startMin = parseTimeToMinutes(rule.start_time);
  const endMin = parseTimeToMinutes(rule.end_time);
  if (startMin === endMin) return false;

  const { day, minutes } = getLocalDayAndMinutes(date, rule.timezone);
  const daySet = new Set(rule.days_of_week);

  if (startMin < endMin) {
    return daySet.has(day) && minutes >= startMin && minutes < endMin;
  }

  // Overnight wrap: active on scheduled day from startMin..23:59, OR next day from 00:00..endMin
  const previousDay = (day + 6) % 7;
  return (daySet.has(day) && minutes >= startMin) || (daySet.has(previousDay) && minutes < endMin);
}

export function findActiveLock(
  rules: ScheduleRecord[],
  date: Date = new Date()
): ActiveScheduleLock | null {
  for (const rule of rules) {
    if (isScheduleActiveAt(rule, date)) {
      return {
        id: rule.id,
        title: rule.title,
        start_time: rule.start_time,
        end_time: rule.end_time,
      };
    }
  }
  return null;
}

export function computeSchedulesHash(rules: MachineScheduleRule[]): string {
  const canonical = [...rules]
    .sort((a, b) => a.id.localeCompare(b.id))
    .map(
      (r) =>
        `${r.id}:${r.title}:${[...r.days_of_week].sort((a, b) => a - b).join(',')}:${r.start_time}-${r.end_time}`
    )
    .join('|');
  return crypto.createHash('sha256').update(canonical, 'utf8').digest('hex').slice(0, 16);
}

function validateScheduleFields(input: {
  title: string;
  scope: ScheduleScope;
  days_of_week: number[];
  start_time: string;
  end_time: string;
  timezone?: string;
  computer_ids?: string[];
}): ScheduleUpsertData {
  const title = input.title.trim();
  if (!title) {
    throw new KioskServiceError(400, 'TITLE_REQUIRED', 'Enter a schedule title.');
  }

  const startMin = parseTimeToMinutes(input.start_time);
  const endMin = parseTimeToMinutes(input.end_time);
  if (startMin === endMin) {
    throw new KioskServiceError(
      400,
      'INVALID_WINDOW',
      'Start time and end time cannot be the same.'
    );
  }

  const days = normalizeDaysOfWeek(input.days_of_week);
  const computerIds =
    input.scope === 'selected' ? Array.from(new Set(input.computer_ids ?? [])) : [];

  if (input.scope === 'selected' && computerIds.length === 0) {
    throw new KioskServiceError(
      400,
      'COMPUTERS_REQUIRED',
      'Select at least one computer when targeting selected PCs.'
    );
  }

  return {
    title,
    scope: input.scope,
    days_of_week: days,
    start_time: input.start_time.trim(),
    end_time: input.end_time.trim(),
    timezone: sanitizeTimezone(input.timezone),
    computer_ids: computerIds,
  };
}

export async function listSchedulesWithStatus(
  repo: ScheduleRepository,
  now: Date = new Date()
): Promise<{ schedules: ScheduleView[]; computers: ScheduleTargetComputer[] }> {
  const { schedules, computers } = await repo.listAllSchedules();
  return {
    schedules: schedules.map((s) => ({
      ...s,
      is_locked_now: isScheduleActiveAt(s, now),
    })),
    computers,
  };
}

export async function createSchedule(
  repo: ScheduleRepository,
  input: {
    title: string;
    scope: ScheduleScope;
    days_of_week: number[];
    start_time: string;
    end_time: string;
    timezone?: string;
    computer_ids?: string[];
  },
  now: Date = new Date()
): Promise<ScheduleView> {
  const validated = validateScheduleFields(input);
  const created = await repo.createSchedule({
    ...validated,
    is_paused: false,
    nowIso: now.toISOString(),
  });

  await repo.writeAuditLog('admin', 'admin', 'schedule_created', {
    schedule_id: created.id,
    title: created.title,
    scope: created.scope,
    days_of_week: created.days_of_week,
    start_time: created.start_time,
    end_time: created.end_time,
    computer_ids: created.computers.map((c) => c.id),
  });

  return {
    ...created,
    is_locked_now: isScheduleActiveAt(created, now),
  };
}

export async function updateSchedule(
  repo: ScheduleRepository,
  id: string,
  patch: {
    title?: string;
    scope?: ScheduleScope;
    days_of_week?: number[];
    start_time?: string;
    end_time?: string;
    timezone?: string;
    is_paused?: boolean;
    computer_ids?: string[];
  },
  now: Date = new Date()
): Promise<ScheduleView> {
  const existing = await repo.findById(id);
  if (!existing) {
    throw new KioskServiceError(404, 'SCHEDULE_NOT_FOUND', 'Schedule not found.');
  }

  const merged = validateScheduleFields({
    title: patch.title ?? existing.title,
    scope: patch.scope ?? existing.scope,
    days_of_week: patch.days_of_week ?? existing.days_of_week,
    start_time: patch.start_time ?? existing.start_time,
    end_time: patch.end_time ?? existing.end_time,
    timezone: patch.timezone ?? existing.timezone,
    computer_ids:
      patch.computer_ids !== undefined
        ? patch.computer_ids
        : existing.computers.map((c) => c.id),
  });

  const isPaused = patch.is_paused !== undefined ? patch.is_paused : existing.is_paused;

  const updated = await repo.updateSchedule(id, {
    ...merged,
    is_paused: isPaused,
    nowIso: now.toISOString(),
  });
  if (!updated) {
    throw new KioskServiceError(404, 'SCHEDULE_NOT_FOUND', 'Schedule not found.');
  }

  await repo.writeAuditLog('admin', 'admin', 'schedule_updated', {
    schedule_id: updated.id,
    title: updated.title,
    is_paused: updated.is_paused,
    scope: updated.scope,
    start_time: updated.start_time,
    end_time: updated.end_time,
  });

  return {
    ...updated,
    is_locked_now: isScheduleActiveAt(updated, now),
  };
}

export async function deleteSchedule(repo: ScheduleRepository, id: string) {
  const deleted = await repo.deleteSchedule(id);
  if (!deleted) {
    throw new KioskServiceError(404, 'SCHEDULE_NOT_FOUND', 'Schedule not found.');
  }

  await repo.writeAuditLog('admin', 'admin', 'schedule_deleted', {
    schedule_id: deleted.id,
    title: deleted.title,
  });

  return deleted;
}

export async function getComputerSchedulesPayload(
  repo: ScheduleRepository,
  computerId: string
): Promise<{ schedules_hash: string; schedules: MachineScheduleRule[] }> {
  const records = await repo.listEffectiveSchedulesForComputer(computerId);
  const rules: MachineScheduleRule[] = records.map((r) => ({
    id: r.id,
    title: r.title,
    days_of_week: [...r.days_of_week].sort((a, b) => a - b),
    start_time: r.start_time,
    end_time: r.end_time,
  }));

  return {
    schedules_hash: computeSchedulesHash(rules),
    schedules: rules,
  };
}

export async function assertComputerNotScheduleLocked(
  repo: ScheduleRepository,
  computerId: string,
  now: Date = new Date()
): Promise<void> {
  const records = await repo.listEffectiveSchedulesForComputer(computerId);
  const active = findActiveLock(records, now);
  if (active) {
    throw new KioskServiceError(
      403,
      'SCHEDULE_LOCKED',
      `Computer is locked by schedule "${active.title}" (${active.start_time} - ${active.end_time}).`
    );
  }
}
