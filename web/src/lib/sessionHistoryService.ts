import { KioskServiceError } from './kioskService';
import type {
  SessionHistoryDetail,
  SessionHistoryFilters,
  SessionHistoryRepository,
} from './sessionHistoryTypes';

export function computeSessionDurationSeconds(
  loginTime: string,
  logoutTime: string | null,
  lastSeenAt: string,
  now: Date = new Date()
): number {
  const startMs = Date.parse(loginTime);
  if (Number.isNaN(startMs)) return 0;

  const endMs = logoutTime
    ? Date.parse(logoutTime)
    : Math.max(now.getTime(), Date.parse(lastSeenAt) || now.getTime());

  return Math.max(0, Math.floor((endMs - startMs) / 1000));
}

export async function getSessionHistoryPage(
  repo: SessionHistoryRepository,
  rawFilters: Partial<SessionHistoryFilters>
) {
  const page = Math.max(1, Number(rawFilters.page) || 1);
  const pageSize = Math.min(100, Math.max(5, Number(rawFilters.page_size) || 25));

  return repo.querySessions({
    q: rawFilters.q?.trim() || undefined,
    batch_id: rawFilters.batch_id || undefined,
    computer_id: rawFilters.computer_id || undefined,
    reason: rawFilters.reason || undefined,
    from: rawFilters.from || undefined,
    to: rawFilters.to || undefined,
    page,
    page_size: pageSize,
  });
}

export async function getSessionHistoryDetailOrThrow(
  repo: SessionHistoryRepository,
  sessionId: string
): Promise<SessionHistoryDetail> {
  const detail = await repo.getSessionDetail(sessionId);
  if (!detail) {
    throw new KioskServiceError(404, 'SESSION_NOT_FOUND', 'Session record not found.');
  }
  return detail;
}

export async function recoverUnexpectedShutdownSession(
  repo: SessionHistoryRepository,
  computerId: string,
  sessionId: string,
  now: Date = new Date()
) {
  const nowIso = now.toISOString();
  const recovered = await repo.recoverSessionAsUnexpectedShutdown(sessionId, computerId, nowIso);
  if (!recovered) {
    return { ok: true, recovered: false };
  }

  await repo.writeAuditLog('computer', computerId, 'unexpected_shutdown_recovered', {
    session_id: recovered.id,
    student_id: recovered.student_id,
  });

  return { ok: true, recovered: true, session_id: recovered.id };
}
