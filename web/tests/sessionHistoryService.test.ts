import { describe, expect, it } from 'vitest';
import { KioskServiceError } from '@/lib/kioskService';
import {
  computeSessionDurationSeconds,
  getSessionHistoryDetailOrThrow,
  getSessionHistoryPage,
  recoverUnexpectedShutdownSession,
} from '@/lib/sessionHistoryService';
import type {
  SessionHistoryDetail,
  SessionHistoryFilters,
  SessionHistoryItem,
  SessionHistoryRepository,
} from '@/lib/sessionHistoryTypes';

class InMemorySessionHistoryRepo implements SessionHistoryRepository {
  sessions: Array<
    SessionHistoryItem & {
      app_usage: SessionHistoryDetail['app_usage'];
      website_usage: SessionHistoryDetail['website_usage'];
    }
  > = [
    {
      id: 'sess-1',
      student_id: 'stu-1',
      student_name: 'Aarav Sharma',
      student_roll_no: 'CS01',
      batch_id: 'b-1',
      batch_name: 'CS-2026-A',
      computer_id: 'pc-1',
      pc_name: 'LAB-PC-01',
      login_time: '2026-12-08T09:00:00.000Z',
      logout_time: null,
      last_seen_at: '2026-12-08T09:30:00.000Z',
      duration_seconds: 1800,
      status: 'active',
      logout_reason: null,
      app_usage: [{ app_name: 'Visual Studio Code', total_seconds: 1200, last_used_at: '2026-12-08T09:25:00.000Z' }],
      website_usage: [{ domain: 'github.com', last_title: 'GitHub', total_seconds: 400, last_visited_at: '2026-12-08T09:20:00.000Z' }],
    },
  ];
  audits: Array<{ action: string }> = [];

  async querySessions(filters: SessionHistoryFilters) {
    const filtered = this.sessions.filter((s) => {
      if (filters.reason && s.logout_reason !== filters.reason) return false;
      if (filters.computer_id && s.computer_id !== filters.computer_id) return false;
      return true;
    });
    return {
      items: filtered,
      total: filtered.length,
      batches: [{ id: 'b-1', name: 'CS-2026-A' }],
      computers: [{ id: 'pc-1', pc_name: 'LAB-PC-01' }],
    };
  }

  async getSessionDetail(sessionId: string): Promise<SessionHistoryDetail | null> {
    const found = this.sessions.find((s) => s.id === sessionId);
    if (!found) return null;
    return { session: found, app_usage: found.app_usage, website_usage: found.website_usage };
  }

  async recoverSessionAsUnexpectedShutdown(sessionId: string, computerId: string) {
    const s = this.sessions.find((x) => x.id === sessionId && x.computer_id === computerId);
    if (!s || (s.status !== 'active' && s.logout_reason !== 'disconnect')) return null;
    s.status = 'closed';
    s.logout_reason = 'unexpected_shutdown';
    s.logout_time = s.last_seen_at;
    return { id: s.id, student_id: s.student_id };
  }

  async writeAuditLog(_a: string, _b: string, action: string) {
    this.audits.push({ action });
  }
}

describe('Feature 5: Student Login & Session History', () => {
  it('computes session duration accurately for closed and active sessions', () => {
    expect(
      computeSessionDurationSeconds(
        '2026-12-08T09:00:00.000Z',
        '2026-12-08T09:45:00.000Z',
        '2026-12-08T09:45:00.000Z'
      )
    ).toBe(2700);
  });

  it('recovers an unclosed or disconnected session as unexpected_shutdown on reboot', async () => {
    const repo = new InMemorySessionHistoryRepo();
    repo.sessions[0].status = 'closed';
    repo.sessions[0].logout_reason = 'disconnect';

    const res = await recoverUnexpectedShutdownSession(repo, 'pc-1', 'sess-1');
    expect(res.recovered).toBe(true);
    expect(repo.sessions[0].logout_reason).toBe('unexpected_shutdown');
    expect(repo.audits[0].action).toBe('unexpected_shutdown_recovered');
  });

  it('returns session history details and throws 404 for unknown session IDs', async () => {
    const repo = new InMemorySessionHistoryRepo();
    const page = await getSessionHistoryPage(repo, { page: 1, page_size: 20 });
    expect(page.items).toHaveLength(1);

    const detail = await getSessionHistoryDetailOrThrow(repo, 'sess-1');
    expect(detail.app_usage[0].app_name).toBe('Visual Studio Code');
    expect(detail.website_usage[0].domain).toBe('github.com');

    await expect(getSessionHistoryDetailOrThrow(repo, 'missing')).rejects.toBeInstanceOf(
      KioskServiceError
    );
  });
});
