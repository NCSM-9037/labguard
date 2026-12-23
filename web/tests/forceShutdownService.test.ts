import { describe, expect, it } from 'vitest';
import {
  FORCE_SHUTDOWN_TTL_MS,
  consumePendingForceShutdown,
  queueForceShutdown,
  type ForceShutdownRepository,
  type PendingForceShutdownRecord,
} from '@/lib/forceShutdownService';

class InMemoryForceShutdownRepo implements ForceShutdownRepository {
  computers = new Map<string, { id: string; pc_name: string }>([
    ['pc-1', { id: 'pc-1', pc_name: 'PC-01' }],
  ]);
  records: PendingForceShutdownRecord[] = [];
  closedSessionsFor: string[] = [];

  async findComputerById(computerId: string) {
    return this.computers.get(computerId) ?? null;
  }

  async closeActiveSessionForShutdown(computerId: string) {
    this.closedSessionsFor.push(computerId);
  }

  async listPendingForComputer(computerId: string) {
    return this.records.filter((r) => r.computer_id === computerId && r.status === 'pending');
  }

  async createPendingShutdown(computerId: string, pcName: string, nowIso: string) {
    const rec: PendingForceShutdownRecord = {
      id: `cmd-${this.records.length + 1}`,
      computer_id: computerId,
      pc_name: pcName,
      status: 'pending',
      requested_at: nowIso,
      acked_at: null,
    };
    this.records.push(rec);
    return rec;
  }

  async markShutdownRecord(
    id: string,
    status: 'acknowledged' | 'expired',
    _computerId: string,
    _pcName: string,
    _requestedAt: string,
    nowIso: string
  ) {
    const target = this.records.find((r) => r.id === id);
    if (target) {
      target.status = status;
      target.acked_at = nowIso;
    }
  }
}

describe('forceShutdownService', () => {
  it('queues a one-shot shutdown command, closes active session, and executes only once', async () => {
    const repo = new InMemoryForceShutdownRepo();
    const t0 = new Date('2026-12-23T18:00:00Z');

    const queued = await queueForceShutdown(repo, 'pc-1', t0);
    expect(queued.ok).toBe(true);
    expect(queued.pc_name).toBe('PC-01');
    expect(repo.closedSessionsFor).toEqual(['pc-1']);

    const firstPoll = await consumePendingForceShutdown(repo, 'pc-1', new Date(t0.getTime() + 5_000));
    expect(firstPoll).toBe(true);

    // Second heartbeat after reboot must NOT re-trigger shutdown
    const secondPoll = await consumePendingForceShutdown(repo, 'pc-1', new Date(t0.getTime() + 60_000));
    expect(secondPoll).toBe(false);
  });

  it('expires stale shutdown commands older than the TTL without shutting down the PC', async () => {
    const repo = new InMemoryForceShutdownRepo();
    const t0 = new Date('2026-12-23T18:00:00Z');

    await queueForceShutdown(repo, 'pc-1', t0);
    const latePoll = await consumePendingForceShutdown(
      repo,
      'pc-1',
      new Date(t0.getTime() + FORCE_SHUTDOWN_TTL_MS + 1_000)
    );
    expect(latePoll).toBe(false);
    expect(repo.records[0].status).toBe('expired');
  });

  it('returns 404 when requesting shutdown for an unknown computer', async () => {
    const repo = new InMemoryForceShutdownRepo();
    await expect(queueForceShutdown(repo, 'missing-pc')).rejects.toMatchObject({
      statusCode: 404,
      code: 'COMPUTER_NOT_FOUND',
    });
  });
});
