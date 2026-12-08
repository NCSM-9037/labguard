import { KioskServiceError } from './kioskService';
import type {
  IceCandidatePayload,
  ScreenStreamRepository,
  ScreenStreamStatus,
  ScreenViewSessionRecord,
  SdpPayload,
} from './screenStreamTypes';

export const SCREEN_HEARTBEAT_STALE_MS = 25_000;

export async function getScreensOverview(repo: ScreenStreamRepository, now: Date = new Date()) {
  const cutoffIso = new Date(now.getTime() - SCREEN_HEARTBEAT_STALE_MS).toISOString();
  await repo.closeStaleSessions(cutoffIso, now.toISOString());

  const [computers, activeSession] = await Promise.all([
    repo.listComputersWithStudent(),
    repo.findActiveSession(),
  ]);

  return { computers, active_session: activeSession };
}

/**
 * Starts viewing a single computer at a time; closes any existing active stream first.
 */
export async function startScreenView(
  repo: ScreenStreamRepository,
  computerId: string,
  now: Date = new Date()
): Promise<ScreenViewSessionRecord> {
  const computer = await repo.findComputerById(computerId);
  if (!computer) {
    throw new KioskServiceError(404, 'COMPUTER_NOT_FOUND', 'Computer not found.');
  }

  const nowIso = now.toISOString();
  await repo.closeAllActiveSessions(nowIso);
  const created = await repo.createSession(computer.id, nowIso);

  await repo.writeAuditLog('admin', 'admin', 'screen_monitor_started', {
    view_session_id: created.id,
    computer_id: computer.id,
    pc_name: computer.pc_name,
    student_name: computer.student_name,
  });

  return created;
}

export async function pollAdminScreenView(
  repo: ScreenStreamRepository,
  viewId: string,
  now: Date = new Date()
): Promise<ScreenViewSessionRecord> {
  const existing = await repo.findById(viewId);
  if (!existing) {
    throw new KioskServiceError(404, 'VIEW_NOT_FOUND', 'Screen stream session not found.');
  }

  if (existing.status === 'closed') {
    return existing;
  }

  const updated = await repo.updateSession(viewId, { heartbeat_at: now.toISOString() });
  return updated ?? existing;
}

export async function applyAdminSignal(
  repo: ScreenStreamRepository,
  viewId: string,
  input: {
    answer_sdp?: SdpPayload;
    admin_ice_candidates?: IceCandidatePayload[];
    status?: ScreenStreamStatus;
  },
  now: Date = new Date()
): Promise<ScreenViewSessionRecord> {
  const existing = await repo.findById(viewId);
  if (!existing || existing.status === 'closed') {
    throw new KioskServiceError(409, 'VIEW_CLOSED', 'Screen stream session has already ended.');
  }

  const mergedCandidates = input.admin_ice_candidates
    ? [...existing.admin_ice_candidates, ...input.admin_ice_candidates]
    : undefined;

  const updated = await repo.updateSession(viewId, {
    answer_sdp: input.answer_sdp,
    admin_ice_candidates: mergedCandidates,
    status: input.status,
    heartbeat_at: now.toISOString(),
  });
  if (!updated) {
    throw new KioskServiceError(404, 'VIEW_NOT_FOUND', 'Screen stream session not found.');
  }
  return updated;
}

export async function stopScreenView(
  repo: ScreenStreamRepository,
  viewId: string,
  now: Date = new Date()
): Promise<ScreenViewSessionRecord> {
  const existing = await repo.findById(viewId);
  if (!existing) {
    throw new KioskServiceError(404, 'VIEW_NOT_FOUND', 'Screen stream session not found.');
  }

  const nowIso = now.toISOString();
  const updated = await repo.updateSession(viewId, {
    status: 'closed',
    fallback_frame_data: null,
    closed_at: nowIso,
    heartbeat_at: nowIso,
  });

  await repo.writeAuditLog('admin', 'admin', 'screen_monitor_stopped', {
    view_session_id: viewId,
    computer_id: existing.computer_id,
  });

  return updated ?? existing;
}

export async function recordScreenshotDownloadAudit(
  repo: ScreenStreamRepository,
  viewId: string,
  fileName: string
) {
  const existing = await repo.findById(viewId);
  await repo.writeAuditLog('admin', 'admin', 'screen_screenshot_downloaded', {
    view_session_id: viewId,
    computer_id: existing?.computer_id ?? null,
    file_name: fileName,
  });
  return { logged: true };
}

export async function getActiveScreenWatchForComputer(
  repo: ScreenStreamRepository,
  computerId: string,
  now: Date = new Date()
): Promise<{ id: string; status: ScreenStreamStatus } | null> {
  const cutoffIso = new Date(now.getTime() - SCREEN_HEARTBEAT_STALE_MS).toISOString();
  await repo.closeStaleSessions(cutoffIso, now.toISOString());

  const active = await repo.findActiveSession(computerId);
  if (!active) return null;
  return { id: active.id, status: active.status };
}

export async function getKioskScreenState(
  repo: ScreenStreamRepository,
  computerId: string,
  viewId: string
): Promise<ScreenViewSessionRecord> {
  const existing = await repo.findById(viewId);
  if (!existing || existing.computer_id !== computerId) {
    throw new KioskServiceError(404, 'VIEW_NOT_FOUND', 'Screen stream session not found.');
  }
  return existing;
}

export async function applyKioskSignal(
  repo: ScreenStreamRepository,
  computerId: string,
  viewId: string,
  input: {
    offer_sdp?: SdpPayload;
    pc_ice_candidates?: IceCandidatePayload[];
    status?: ScreenStreamStatus;
    fallback_frame_data?: string | null;
    fallback_frame_seq?: number;
  }
): Promise<ScreenViewSessionRecord> {
  const existing = await repo.findById(viewId);
  if (!existing || existing.computer_id !== computerId) {
    throw new KioskServiceError(404, 'VIEW_NOT_FOUND', 'Screen stream session not found.');
  }
  if (existing.status === 'closed') {
    return existing;
  }

  const mergedCandidates = input.pc_ice_candidates
    ? [...existing.pc_ice_candidates, ...input.pc_ice_candidates]
    : undefined;

  const updated = await repo.updateSession(viewId, {
    offer_sdp: input.offer_sdp,
    pc_ice_candidates: mergedCandidates,
    status: input.status,
    fallback_frame_data: input.fallback_frame_data,
    fallback_frame_seq: input.fallback_frame_seq,
  });
  return updated ?? existing;
}
