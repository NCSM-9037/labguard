import { beforeEach, describe, expect, it } from 'vitest';
import {
  decideAiRecommendation,
  getAiGuardDashboardData,
  inspectScreenForAiGuard,
  resetAiCooldownCacheForTests,
  updateAiGuardConfig,
} from '@/lib/aiGuardService';
import {
  buildVisionModelFallbackList,
  isFreeOpenRouterModel,
  parseVisionJsonResponse,
} from '@/lib/openRouterVision';
import type {
  ActiveSessionContextForAi,
  AiGuardConfig,
  AiGuardRepository,
  AiSuspensionRecommendation,
  AiVisionEvaluator,
} from '@/lib/aiGuardTypes';
import type { StudentSuspensionRepository } from '@/lib/studentSuspensionTypes';

class InMemoryAiGuardRepo implements AiGuardRepository {
  config: AiGuardConfig | null = null;
  recommendations: AiSuspensionRecommendation[] = [];
  activeSession: ActiveSessionContextForAi | null = {
    session_id: 'sess-1',
    student_id: 'stu-1',
    student_name: 'Aarav Sharma',
    roll_no: 'CS01',
    batch_name: 'B19',
    computer_id: 'pc-1',
    pc_name: 'PC-01',
  };

  async getConfig() {
    return this.config;
  }

  async saveConfig(config: AiGuardConfig) {
    this.config = { ...config };
  }

  async findActiveSessionContext(sessionId: string, computerId: string) {
    if (
      this.activeSession &&
      this.activeSession.session_id === sessionId &&
      this.activeSession.computer_id === computerId
    ) {
      return this.activeSession;
    }
    return null;
  }

  async listRecommendations() {
    return [...this.recommendations];
  }

  async getRecommendationById(id: string) {
    return this.recommendations.find((r) => r.id === id) ?? null;
  }

  async findRecentPendingDuplicate(sessionId: string, key: string) {
    return (
      this.recommendations.find(
        (r) =>
          r.status === 'pending' &&
          r.session_id === sessionId &&
          (r.active_window_title || r.active_domain || r.active_app || 'unknown')
            .trim()
            .toLowerCase() === key
      ) ?? null
    );
  }

  async createRecommendation(rec: Omit<AiSuspensionRecommendation, 'id' | 'created_at'>) {
    const created: AiSuspensionRecommendation = {
      ...rec,
      id: `rec-${this.recommendations.length + 1}`,
      created_at: new Date().toISOString(),
    };
    this.recommendations.unshift(created);
    return created;
  }

  async updateRecommendation(rec: AiSuspensionRecommendation) {
    const idx = this.recommendations.findIndex((r) => r.id === rec.id);
    if (idx >= 0) this.recommendations[idx] = { ...rec };
  }
}

class InMemorySuspensionRepo implements StudentSuspensionRepository {
  suspendedCalls: Array<{
    studentId: string;
    suspendedUntil: string | null;
    reason: string | null;
  }> = [];
  closedSessions = 0;

  async listRoster() {
    return { batches: [], students: [], activeSessions: [] };
  }

  async findStudentById(studentId: string) {
    if (studentId !== 'stu-1') return null;
    return {
      id: 'stu-1',
      batch_id: 'b-1',
      batch_name: 'B19',
      roll_no: 'CS01',
      full_name: 'Aarav Sharma',
      password_hash: 'hash',
      failed_attempts: 0,
      locked_until: null,
      suspended_until: null,
      is_suspended_indefinitely: false,
      suspension_reason: null,
      suspended_at: null,
    };
  }

  async applySuspension(input: {
    studentId: string;
    suspendedUntil: string | null;
    isIndefinite: boolean;
    reason: string | null;
  }) {
    this.suspendedCalls.push({
      studentId: input.studentId,
      suspendedUntil: input.suspendedUntil,
      reason: input.reason,
    });
  }

  async clearSuspension() {}
  async resetPassword() {}
  async setPasswordHash() {}
  async closeActiveSessionsForStudent() {
    this.closedSessions++;
    return 1;
  }
  async writeAuditLog() {}
}

describe('aiGuardService & OpenRouter $0 enforcement', () => {
  beforeEach(() => {
    resetAiCooldownCacheForTests();
  });

  it('enforces $0/:free OpenRouter models and parses vision JSON defensively', async () => {
    expect(isFreeOpenRouterModel('openrouter/free')).toBe(true);
    expect(isFreeOpenRouterModel('nvidia/nemotron-3.5-super-vl:free')).toBe(true);
    expect(isFreeOpenRouterModel('openai/gpt-4o')).toBe(false);

    const fallbacks = buildVisionModelFallbackList('nvidia/nemotron-3.5-super-vl:free');
    expect(fallbacks[0]).toBe('nvidia/nemotron-3.5-super-vl:free');
    expect(fallbacks.every((m) => isFreeOpenRouterModel(m))).toBe(true);

    const parsed = parseVisionJsonResponse(
      '```json\n{"violation":true,"confidence":92,"reason":"Playing Roblox in browser"}\n```'
    );
    expect(parsed).toEqual({
      violation: true,
      confidence: 92,
      reason: 'Playing Roblox in browser',
    });

    const repo = new InMemoryAiGuardRepo();
    await expect(
      updateAiGuardConfig(repo, {
        enabled: true,
        unwanted_rules: 'No gaming',
        default_duration_unit: 'days',
        default_duration_value: 2,
        openrouter_model: 'openai/gpt-4o',
      })
    ).rejects.toMatchObject({ statusCode: 400, code: 'PAID_MODEL_BLOCKED' });
  });

  it('creates pending recommendation with screenshot on violation, enforces cooldown, and clears screenshot on approve/dismiss', async () => {
    const repo = new InMemoryAiGuardRepo();
    const suspRepo = new InMemorySuspensionRepo();
    const t0 = new Date('2026-12-15T10:00:00Z');

    await updateAiGuardConfig(
      repo,
      {
        enabled: true,
        unwanted_rules: 'No gaming or movies',
        default_duration_unit: 'days',
        default_duration_value: 3,
        openrouter_model: 'openrouter/free',
        cooldown_seconds: 15,
      },
      'sk-or-v1-test-key'
    );

    const vision: AiVisionEvaluator = {
      async evaluateScreenshot() {
        return {
          violation: true,
          confidence: 95,
          reason: 'Student is watching an entertainment movie on YouTube.',
          modelUsed: 'nvidia/nemotron-3.5-super-vl:free',
        };
      },
    };

    const first = await inspectScreenForAiGuard(
      repo,
      vision,
      'pc-1',
      {
        session_id: 'sess-1',
        active_app: 'Google Chrome',
        active_window_title: 'Action Movie - YouTube',
        active_domain: 'youtube.com',
        screenshot_data_url: 'data:image/jpeg;base64,ZmFrZQ==',
      },
      'sk-or-v1-test-key',
      t0
    );
    expect(first.checked).toBe(true);
    expect(first.violation).toBe(true);
    expect(first.recommendation_id).toBe('rec-1');

    // Immediate second change within 15s cooldown is skipped cleanly
    const second = await inspectScreenForAiGuard(
      repo,
      vision,
      'pc-1',
      {
        session_id: 'sess-1',
        active_app: 'Google Chrome',
        active_window_title: 'Other Tab',
        active_domain: 'example.com',
        screenshot_data_url: 'data:image/jpeg;base64,ZmFrZQ==',
      },
      'sk-or-v1-test-key',
      new Date(t0.getTime() + 5000)
    );
    expect(second.checked).toBe(false);
    expect(second.skipped_reason).toBe('cooldown');

    const dash = await getAiGuardDashboardData(repo, 'sk-or-v1-test-key');
    expect(dash.pending_count).toBe(1);
    expect(dash.config.api_key_source).toBe('env');
    expect(dash.recommendations[0].screenshot_data_url).toBe('data:image/jpeg;base64,ZmFrZQ==');

    // Approve for 2 days -> suspends student immediately and prunes screenshot
    const approved = await decideAiRecommendation(
      repo,
      suspRepo,
      'rec-1',
      { decision: 'approve', duration_unit: 'days', duration_value: 2 },
      new Date(t0.getTime() + 20_000)
    );
    expect(approved.status).toBe('approved');
    expect(approved.screenshot_data_url).toBeNull();
    expect(suspRepo.suspendedCalls).toHaveLength(1);
    expect(suspRepo.closedSessions).toBe(1);
    const expectedUntil = new Date(t0.getTime() + 20_000 + 2 * 1440 * 60_000).toISOString();
    expect(suspRepo.suspendedCalls[0].suspendedUntil).toBe(expectedUntil);

    // Also test Dismiss clears screenshot without suspending
    const rec2 = await inspectScreenForAiGuard(
      repo,
      vision,
      'pc-1',
      {
        session_id: 'sess-1',
        active_app: 'Chrome',
        active_window_title: 'Game Stream',
        active_domain: 'twitch.tv',
        screenshot_data_url: 'data:image/jpeg;base64,ZmFrZTI=',
      },
      'sk-or-v1-test-key',
      new Date(t0.getTime() + 40_000)
    );
    const dismissed = await decideAiRecommendation(
      repo,
      suspRepo,
      rec2.recommendation_id!,
      { decision: 'dismiss' },
      new Date(t0.getTime() + 45_000)
    );
    expect(dismissed.status).toBe('dismissed');
    expect(dismissed.screenshot_data_url).toBeNull();
    expect(suspRepo.suspendedCalls).toHaveLength(1);
  });
});
