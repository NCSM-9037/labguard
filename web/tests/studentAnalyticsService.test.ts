import { describe, expect, it } from 'vitest';
import { buildStudentAnalyticsReport } from '../src/lib/studentAnalyticsService';
import type {
  AnalyticsAppRow,
  AnalyticsSessionRow,
  AnalyticsWebsiteRow,
  StudentAnalyticsRepository,
} from '../src/lib/studentAnalyticsTypes';

class FakeAnalyticsRepo implements StudentAnalyticsRepository {
  sessions: AnalyticsSessionRow[] = [
    {
      id: 'sess-1',
      student_id: 'stu-1',
      computer_id: 'pc-1',
      pc_name: 'LAB-PC-01',
      login_time: '2026-12-07T09:00:00.000Z',
      logout_time: '2026-12-07T10:00:00.000Z',
      last_seen_at: '2026-12-07T10:00:00.000Z',
      status: 'closed',
      logout_reason: 'normal',
    },
    {
      id: 'sess-2',
      student_id: 'stu-1',
      computer_id: 'pc-2',
      pc_name: 'LAB-PC-02',
      login_time: '2026-12-08T10:00:00.000Z',
      logout_time: '2026-12-08T10:30:00.000Z',
      last_seen_at: '2026-12-08T10:30:00.000Z',
      status: 'closed',
      logout_reason: 'schedule',
    },
  ];

  apps: AnalyticsAppRow[] = [
    { session_id: 'sess-1', app_name: 'VS Code', total_seconds: 2400 },
    { session_id: 'sess-2', app_name: 'VS Code', total_seconds: 1200 },
    { session_id: 'sess-2', app_name: 'Google Chrome', total_seconds: 600 },
  ];

  websites: AnalyticsWebsiteRow[] = [
    { session_id: 'sess-2', domain: 'developer.mozilla.org', last_title: 'MDN Docs', total_seconds: 450 },
    { session_id: 'sess-1', domain: 'github.com', last_title: 'GitHub', total_seconds: 150 },
  ];

  async listFilterOptions() {
    return {
      batches: [{ id: 'b-1', name: 'BCA 2026' }],
      students: [
        { id: 'stu-1', roll_no: 'CS01', full_name: 'Aarav Sharma', batch_id: 'b-1', batch_name: 'BCA 2026' },
        { id: 'stu-2', roll_no: 'CS02', full_name: 'Diya Patel', batch_id: 'b-1', batch_name: 'BCA 2026' },
      ],
    };
  }

  async listSessionsInRange(input: { studentId?: string }) {
    return input.studentId
      ? this.sessions.filter((s) => s.student_id === input.studentId)
      : this.sessions;
  }

  async listAppUsageForSessions(sessionIds: string[]) {
    return this.apps.filter((a) => sessionIds.includes(a.session_id));
  }

  async listWebsiteUsageForSessions(sessionIds: string[]) {
    return this.websites.filter((w) => sessionIds.includes(w.session_id));
  }

  async findStudentLiveWatching(studentId: string) {
    if (studentId !== 'stu-1') return null;
    return {
      pc_name: 'LAB-PC-02',
      active_app: 'Google Chrome',
      active_window_title: 'TypeScript Tutorial - YouTube - Google Chrome',
      active_domain: 'youtube.com',
    };
  }
}

describe('studentAnalyticsService', () => {
  it('aggregates leaderboard, individual student totals, watched content, and live watching accurately', async () => {
    const repo = new FakeAnalyticsRepo();
    const report = await buildStudentAnalyticsReport(repo, {
      from: '2026-12-07',
      to: '2026-12-08',
      student_id: 'stu-1',
    });

    expect(report.leaderboard[0].student_id).toBe('stu-1');
    expect(report.leaderboard[0].total_seconds).toBe(5400); // 60m + 30m

    expect(report.individual).not.toBeNull();
    const ind = report.individual!;
    expect(ind.kpis.session_count).toBe(2);
    expect(ind.kpis.total_seconds).toBe(5400);
    expect(ind.kpis.top_app).toBe('VS Code');
    expect(ind.kpis.top_website).toBe('developer.mozilla.org');
    expect(ind.apps[0]).toEqual({ app_name: 'VS Code', total_seconds: 3600, share_percent: 86 });
    expect(ind.live_watching?.pc_name).toBe('LAB-PC-02');
    expect(ind.watched_content.map((c) => c.domain)).toEqual([
      'developer.mozilla.org',
      'github.com',
    ]);
    expect(ind.daily_minutes).toEqual([
      { date: '2026-12-07', minutes: 60, session_count: 1 },
      { date: '2026-12-08', minutes: 30, session_count: 1 },
    ]);
  });
});
