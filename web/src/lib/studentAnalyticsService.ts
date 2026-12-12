import { computeSessionDurationSeconds } from './sessionHistoryService';
import { decodeTitleHistory, type WatchedContentFeedItem } from './titleHistory';
import type {
  IndividualStudentReport,
  LeaderboardStudentItem,
  StudentAnalyticsRepository,
} from './studentAnalyticsTypes';

const ABNORMAL_REASONS = new Set(['forced', 'unexpected_shutdown', 'suspended', 'disconnect']);

function enumerateDates(fromYmd: string, toYmd: string): string[] {
  const result: string[] = [];
  const start = new Date(`${fromYmd}T00:00:00Z`);
  const end = new Date(`${toYmd}T00:00:00Z`);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || start > end) {
    return result;
  }

  const cursor = new Date(start);
  let guard = 0;
  while (cursor <= end && guard < 120) {
    result.push(cursor.toISOString().slice(0, 10));
    cursor.setUTCDate(cursor.getUTCDate() + 1);
    guard++;
  }
  return result;
}

export async function buildStudentAnalyticsReport(
  repo: StudentAnalyticsRepository,
  filters: {
    from: string;
    to: string;
    batch_id?: string;
    student_id?: string;
  },
  now: Date = new Date()
) {
  const fromIso = `${filters.from}T00:00:00.000Z`;
  const toIso = `${filters.to}T23:59:59.999Z`;

  const [{ batches, students }, sessions] = await Promise.all([
    repo.listFilterOptions(),
    repo.listSessionsInRange({
      fromIso,
      toIso,
      batchId: filters.batch_id,
    }),
  ]);

  const studentById = new Map(students.map((s) => [s.id, s]));
  const aggByStudent = new Map<
    string,
    {
      session_count: number;
      total_seconds: number;
      abnormal_logout_count: number;
      last_login_at: string | null;
    }
  >();

  for (const s of students) {
    if (filters.batch_id && s.batch_id !== filters.batch_id) continue;
    aggByStudent.set(s.id, {
      session_count: 0,
      total_seconds: 0,
      abnormal_logout_count: 0,
      last_login_at: null,
    });
  }

  for (const sess of sessions) {
    const bucket = aggByStudent.get(sess.student_id);
    if (!bucket) continue;
    const dur = computeSessionDurationSeconds(sess.login_time, sess.logout_time, sess.last_seen_at, now);
    bucket.session_count += 1;
    bucket.total_seconds += dur;
    if (sess.logout_reason && ABNORMAL_REASONS.has(sess.logout_reason)) {
      bucket.abnormal_logout_count += 1;
    }
    if (!bucket.last_login_at || sess.login_time > bucket.last_login_at) {
      bucket.last_login_at = sess.login_time;
    }
  }

  const leaderboard: LeaderboardStudentItem[] = Array.from(aggByStudent.entries())
    .map(([studentId, stats]) => {
      const stu = studentById.get(studentId)!;
      return {
        student_id: studentId,
        roll_no: stu.roll_no,
        full_name: stu.full_name,
        batch_id: stu.batch_id,
        batch_name: stu.batch_name,
        session_count: stats.session_count,
        total_seconds: stats.total_seconds,
        avg_session_seconds:
          stats.session_count > 0 ? Math.round(stats.total_seconds / stats.session_count) : 0,
        abnormal_logout_count: stats.abnormal_logout_count,
        last_login_at: stats.last_login_at,
      };
    })
    .sort((a, b) => b.total_seconds - a.total_seconds || a.full_name.localeCompare(b.full_name));

  let individual: IndividualStudentReport | null = null;
  if (filters.student_id && studentById.has(filters.student_id)) {
    const targetStudent = studentById.get(filters.student_id)!;
    const studentSessions = sessions.filter((s) => s.student_id === targetStudent.id);
    const sessionIds = studentSessions.map((s) => s.id);

    const [appRows, webRows, liveWatching] = await Promise.all([
      sessionIds.length > 0
        ? repo.listAppUsageForSessions(sessionIds)
        : Promise.resolve([]),
      sessionIds.length > 0
        ? repo.listWebsiteUsageForSessions(sessionIds)
        : Promise.resolve([]),
      repo.findStudentLiveWatching
        ? repo.findStudentLiveWatching(targetStudent.id)
        : Promise.resolve(null),
    ]);

    let totalSeconds = 0;
    let abnormalCount = 0;
    const reasonCounts = new Map<string, number>();
    const dailyMap = new Map<string, { seconds: number; count: number }>();

    for (const day of enumerateDates(filters.from, filters.to)) {
      dailyMap.set(day, { seconds: 0, count: 0 });
    }

    const recentSessions = studentSessions
      .map((s) => {
        const dur = computeSessionDurationSeconds(s.login_time, s.logout_time, s.last_seen_at, now);
        totalSeconds += dur;
        if (s.logout_reason && ABNORMAL_REASONS.has(s.logout_reason)) {
          abnormalCount += 1;
        }
        const reasonKey = s.status === 'active' ? 'active' : s.logout_reason ?? 'normal';
        reasonCounts.set(reasonKey, (reasonCounts.get(reasonKey) ?? 0) + 1);

        const dayKey = s.login_time.slice(0, 10);
        const dayBucket = dailyMap.get(dayKey) ?? { seconds: 0, count: 0 };
        dayBucket.seconds += dur;
        dayBucket.count += 1;
        dailyMap.set(dayKey, dayBucket);

        return {
          id: s.id,
          pc_name: s.pc_name,
          login_time: s.login_time,
          logout_time: s.logout_time,
          duration_seconds: dur,
          status: s.status,
          logout_reason: s.logout_reason,
        };
      })
      .sort((a, b) => b.login_time.localeCompare(a.login_time));

    const appTotals = new Map<string, number>();
    let totalAppSec = 0;
    for (const r of appRows) {
      appTotals.set(r.app_name, (appTotals.get(r.app_name) ?? 0) + r.total_seconds);
      totalAppSec += r.total_seconds;
    }

    const apps = Array.from(appTotals.entries())
      .map(([app_name, secs]) => ({
        app_name,
        total_seconds: secs,
        share_percent: totalAppSec > 0 ? Math.round((secs / totalAppSec) * 100) : 0,
      }))
      .sort((a, b) => b.total_seconds - a.total_seconds);

    const sessionLoginMap = new Map(studentSessions.map((s) => [s.id, s.last_seen_at || s.login_time]));
    const webTotals = new Map<string, { seconds: number; title: string | null }>();
    const contentTotals = new Map<string, WatchedContentFeedItem>();
    let totalWebSec = 0;

    for (const w of webRows) {
      const prev = webTotals.get(w.domain);
      const fallbackTs = w.last_visited_at ?? sessionLoginMap.get(w.session_id) ?? '';
      const decoded = decodeTitleHistory(w.last_title, w.total_seconds, fallbackTs);
      webTotals.set(w.domain, {
        seconds: (prev?.seconds ?? 0) + w.total_seconds,
        title: decoded.latestTitle ?? prev?.title ?? null,
      });
      totalWebSec += w.total_seconds;

      for (const entry of decoded.watchedTitles) {
        const key = `${w.domain}|${entry.title.toLowerCase()}`;
        const existing = contentTotals.get(key);
        if (existing) {
          existing.seconds += entry.seconds;
          if (entry.last_seen_at > existing.last_seen_at) {
            existing.last_seen_at = entry.last_seen_at;
          }
        } else {
          contentTotals.set(key, {
            domain: w.domain,
            title: entry.title,
            seconds: entry.seconds,
            last_seen_at: entry.last_seen_at,
          });
        }
      }
    }

    const websites = Array.from(webTotals.entries())
      .map(([domain, info]) => ({
        domain,
        last_title: info.title,
        total_seconds: info.seconds,
        share_percent: totalWebSec > 0 ? Math.round((info.seconds / totalWebSec) * 100) : 0,
      }))
      .sort((a, b) => b.total_seconds - a.total_seconds);

    const watched_content = Array.from(contentTotals.values()).sort((a, b) =>
      b.last_seen_at.localeCompare(a.last_seen_at)
    );

    individual = {
      student: targetStudent,
      from: filters.from,
      to: filters.to,
      kpis: {
        total_seconds: totalSeconds,
        session_count: studentSessions.length,
        avg_session_seconds:
          studentSessions.length > 0 ? Math.round(totalSeconds / studentSessions.length) : 0,
        top_app: apps[0]?.app_name ?? null,
        top_website: websites[0]?.domain ?? null,
        abnormal_logout_count: abnormalCount,
      },
      apps,
      websites,
      watched_content,
      live_watching: liveWatching,
      daily_minutes: Array.from(dailyMap.entries())
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([date, info]) => ({
          date,
          minutes: Math.round(info.seconds / 60),
          session_count: info.count,
        })),
      logout_reasons: Array.from(reasonCounts.entries()).map(([reason, count]) => ({
        reason,
        count,
      })),
      recent_sessions: recentSessions.slice(0, 40),
    };
  }

  return {
    batches,
    students,
    leaderboard,
    individual,
  };
}
