import { KioskServiceError } from './kioskService';

export const FORCE_SHUTDOWN_TTL_MS = 10 * 60 * 1000;

export interface PendingForceShutdownRecord {
  id: string;
  computer_id: string;
  pc_name: string;
  status: 'pending' | 'acknowledged' | 'expired';
  requested_at: string;
  acked_at: string | null;
}

export interface ForceShutdownRepository {
  findComputerById(computerId: string): Promise<{ id: string; pc_name: string } | null>;
  closeActiveSessionForShutdown(computerId: string, nowIso: string): Promise<void>;
  listPendingForComputer(computerId: string): Promise<PendingForceShutdownRecord[]>;
  createPendingShutdown(computerId: string, pcName: string, nowIso: string): Promise<PendingForceShutdownRecord>;
  markShutdownRecord(
    id: string,
    status: 'acknowledged' | 'expired',
    computerId: string,
    pcName: string,
    requestedAt: string,
    nowIso: string
  ): Promise<void>;
}

/**
 * Queues a one-shot, non-cancellable force shutdown command for a lab PC
 * (works whether the PC is currently locked at the Kiosk login screen or logged in).
 */
export async function queueForceShutdown(
  repo: ForceShutdownRepository,
  computerId: string,
  now: Date = new Date()
): Promise<{ ok: true; command_id: string; pc_name: string; requested_at: string }> {
  const pc = await repo.findComputerById(computerId);
  if (!pc) {
    throw new KioskServiceError(404, 'COMPUTER_NOT_FOUND', 'Computer not found.');
  }

  const nowIso = now.toISOString();

  // Supersede any older pending commands so only one shutdown fires on the next heartbeat
  const existing = await repo.listPendingForComputer(pc.id);
  for (const row of existing) {
    await repo.markShutdownRecord(row.id, 'expired', pc.id, pc.pc_name, row.requested_at, nowIso);
  }

  await repo.closeActiveSessionForShutdown(pc.id, nowIso);
  const created = await repo.createPendingShutdown(pc.id, pc.pc_name, nowIso);

  return {
    ok: true,
    command_id: created.id,
    pc_name: pc.pc_name,
    requested_at: created.requested_at,
  };
}

/**
 * Atomically checks and consumes any fresh (<10 min) pending force-shutdown command
 * for the given PC during its heartbeat.
 */
export async function consumePendingForceShutdown(
  repo: ForceShutdownRepository,
  computerId: string,
  now: Date = new Date()
): Promise<boolean> {
  const pending = await repo.listPendingForComputer(computerId);
  if (pending.length === 0) return false;

  const nowMs = now.getTime();
  const nowIso = now.toISOString();
  let triggered = false;

  for (const row of pending) {
    const reqMs = Date.parse(row.requested_at);
    const isFresh = Number.isFinite(reqMs) && nowMs - reqMs <= FORCE_SHUTDOWN_TTL_MS;
    await repo.markShutdownRecord(
      row.id,
      isFresh ? 'acknowledged' : 'expired',
      row.computer_id,
      row.pc_name,
      row.requested_at,
      nowIso
    );
    if (isFresh) {
      triggered = true;
    }
  }

  return triggered;
}
