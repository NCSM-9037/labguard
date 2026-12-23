import { describe, expect, it } from 'vitest';
import {
  applyAdminSignal,
  applyKioskSignal,
  getActiveScreenWatchForComputer,
  pollAdminScreenView,
  recordScreenshotDownloadAudit,
  startScreenView,
  stopScreenView,
} from '../src/lib/screenStreamService';
import type {
  IceCandidatePayload,
  ScreenComputerSummary,
  ScreenStreamRepository,
  ScreenStreamStatus,
  ScreenViewSessionRecord,
  SdpPayload,
} from '../src/lib/screenStreamTypes';

class FakeScreenRepo implements ScreenStreamRepository {
  computers: ScreenComputerSummary[] = [
    { id: 'pc-1', pc_name: 'LAB-PC-01', status: 'online', student_id: 'stu-1', student_name: 'Asha', student_roll_no: 'R1' },
    { id: 'pc-2', pc_name: 'LAB-PC-02', status: 'online', student_id: 'stu-2', student_name: 'Rohan', student_roll_no: 'R2' },
  ];
  sessions: ScreenViewSessionRecord[] = [];
  audits: Array<{ action: string; details: Record<string, unknown> }> = [];
  private seq = 1;

  async listComputersWithStudent() {
    return this.computers;
  }

  async findComputerById(computerId: string) {
    return this.computers.find((c) => c.id === computerId) ?? null;
  }

  async findActiveSession(computerId?: string) {
    return (
      this.sessions.find(
        (s) => s.status !== 'closed' && (!computerId || s.computer_id === computerId)
      ) ?? null
    );
  }

  async findById(id: string) {
    return this.sessions.find((s) => s.id === id) ?? null;
  }

  async closeAllActiveSessions(nowIso: string) {
    let closed = 0;
    for (const s of this.sessions) {
      if (s.status !== 'closed') {
        s.status = 'closed';
        s.fallback_frame_data = null;
        s.closed_at = nowIso;
        closed++;
      }
    }
    return closed;
  }

  async closeStaleSessions(cutoffIso: string, nowIso: string) {
    let closed = 0;
    for (const s of this.sessions) {
      if (s.status !== 'closed' && s.heartbeat_at < cutoffIso) {
        s.status = 'closed';
        s.fallback_frame_data = null;
        s.closed_at = nowIso;
        closed++;
      }
    }
    return closed;
  }

  async createSession(computerId: string, nowIso: string) {
    const rec: ScreenViewSessionRecord = {
      id: `view-${this.seq++}`,
      computer_id: computerId,
      status: 'pending',
      offer_sdp: null,
      answer_sdp: null,
      pc_ice_candidates: [],
      admin_ice_candidates: [],
      fallback_frame_data: null,
      fallback_frame_seq: 0,
      requested_at: nowIso,
      heartbeat_at: nowIso,
      closed_at: null,
    };
    this.sessions.push(rec);
    return rec;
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
  ) {
    const s = this.sessions.find((x) => x.id === id);
    if (!s) return null;
    Object.assign(s, patch);
    return s;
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

describe('screenStreamService', () => {
  it('enforces single-PC viewing at a time and handles signaling + fallback cleanup', async () => {
    const repo = new FakeScreenRepo();
    const t0 = new Date('2026-12-08T10:00:00Z');

    const v1 = await startScreenView(repo, 'pc-1', t0);
    expect(v1.status).toBe('pending');

    // Starting pc-2 automatically closes pc-1
    const v2 = await startScreenView(repo, 'pc-2', new Date(t0.getTime() + 1000));
    expect((await repo.findById(v1.id))?.status).toBe('closed');
    expect((await getActiveScreenWatchForComputer(repo, 'pc-2', t0))?.id).toBe(v2.id);

    // PC pushes SDP offer + ICE, Admin replies with answer + ICE
    await applyKioskSignal(repo, 'pc-2', v2.id, {
      offer_sdp: { type: 'offer', sdp: 'v=0\r\no=- 1 1 IN IP4 127.0.0.1' },
      pc_ice_candidates: [{ candidate: 'candidate:1 1 udp 1 192.168.1.5 5000 typ host' }],
      status: 'signaling',
    });
    const polled = await pollAdminScreenView(repo, v2.id, new Date(t0.getTime() + 2000));
    expect(polled.offer_sdp?.type).toBe('offer');

    await applyAdminSignal(repo, v2.id, {
      answer_sdp: { type: 'answer', sdp: 'v=0\r\no=- 2 2 IN IP4 127.0.0.1' },
      admin_ice_candidates: [{ candidate: 'candidate:2 1 udp 1 203.0.113.5 5001 typ srflx' }],
    });

    // Fallback frame + screenshot log + clean stop wipe
    await applyKioskSignal(repo, 'pc-2', v2.id, {
      status: 'fallback_live',
      fallback_frame_data: 'data:image/jpeg;base64,/9j/4AAQ',
      fallback_frame_seq: 1,
    });
    await recordScreenshotDownloadAudit(repo, v2.id, 'LAB-PC-02_Rohan.png');
    const stopped = await stopScreenView(repo, v2.id, new Date(t0.getTime() + 5000));
    expect(stopped.status).toBe('closed');
    expect(stopped.fallback_frame_data).toBeNull();
    expect(repo.audits.some((a) => a.action === 'screen_screenshot_downloaded')).toBe(true);
  });

  it('auto-closes stale screen stream sessions when Admin heartbeat stops', async () => {
    const repo = new FakeScreenRepo();
    const t0 = new Date('2026-12-08T10:00:00Z');
    await startScreenView(repo, 'pc-1', t0);

    const active = await getActiveScreenWatchForComputer(
      repo,
      'pc-1',
      new Date(t0.getTime() + 10_000)
    );
    expect(active).not.toBeNull();

    // After 30s without Admin poll -> stale session closes automatically
    const expired = await getActiveScreenWatchForComputer(
      repo,
      'pc-1',
      new Date(t0.getTime() + 30_000)
    );
    expect(expired).toBeNull();
  });
});
