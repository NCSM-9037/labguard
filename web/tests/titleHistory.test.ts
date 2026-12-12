import { describe, expect, it } from 'vitest';
import {
  buildWatchedContentFeed,
  cleanContentTitle,
  decodeTitleHistory,
  inferDomainFromWindowTitle,
  mergeWatchedTitle,
} from '@/lib/titleHistory';

describe('titleHistory helpers', () => {
  it('cleans browser suffixes and invisible characters from video/page titles', () => {
    expect(cleanContentTitle('Python\u200B Tutorial - YouTube - Google Chrome')).toBe(
      'Python Tutorial - YouTube'
    );
    expect(cleanContentTitle('SQL Joins - YouTube - Personal - Microsoft Edge')).toBe(
      'SQL Joins - YouTube'
    );
    expect(cleanContentTitle('   ')).toBeNull();
  });

  it('infers streaming domains from window titles when address bar is hidden in fullscreen', () => {
    expect(inferDomainFromWindowTitle('React Hooks - YouTube - Google Chrome')).toBe('youtube.com');
    expect(inferDomainFromWindowTitle('Design Patterns - Udemy - Microsoft Edge')).toBe('udemy.com');
    expect(inferDomainFromWindowTitle('main.ts - Visual Studio Code')).toBeNull();
  });

  it('merges multiple watched video titles without losing earlier videos and decodes legacy rows', () => {
    const t1 = '2026-12-12T10:00:00.000Z';
    const t2 = '2026-12-12T10:05:00.000Z';
    const t3 = '2026-12-12T10:08:00.000Z';

    let stored = mergeWatchedTitle(null, 'Video 1 - YouTube - Google Chrome', 30, t1);
    stored = mergeWatchedTitle(stored, 'Video 2 - YouTube - Google Chrome', 45, t2);
    stored = mergeWatchedTitle(stored, 'Video 1 - YouTube - Google Chrome', 15, t3);
    // Generic boilerplate titles are ignored when recording watched content
    stored = mergeWatchedTitle(stored, 'New Tab - Google Chrome', 10, t3);

    const decoded = decodeTitleHistory(stored);
    expect(decoded.latestTitle).toBe('Video 1 - YouTube');
    expect(decoded.watchedTitles).toHaveLength(2);
    expect(decoded.watchedTitles[0]).toEqual({
      title: 'Video 1 - YouTube',
      seconds: 45,
      last_seen_at: t3,
    });
    expect(decoded.watchedTitles[1]).toEqual({
      title: 'Video 2 - YouTube',
      seconds: 45,
      last_seen_at: t2,
    });

    const legacy = decodeTitleHistory('Legacy Video - YouTube - Google Chrome', 120, t1);
    expect(legacy.latestTitle).toBe('Legacy Video - YouTube');
    expect(legacy.watchedTitles).toEqual([
      { title: 'Legacy Video - YouTube', seconds: 120, last_seen_at: t1 },
    ]);
  });

  it('builds chronological watched content feed across domains', () => {
    const feed = buildWatchedContentFeed([
      {
        domain: 'youtube.com',
        last_title: 'Second Video - YouTube',
        watched_titles: [
          { title: 'Second Video - YouTube', seconds: 90, last_seen_at: '2026-12-12T10:10:00.000Z' },
          { title: 'First Video - YouTube', seconds: 60, last_seen_at: '2026-12-12T10:02:00.000Z' },
        ],
        total_seconds: 150,
        last_visited_at: '2026-12-12T10:10:00.000Z',
      },
      {
        domain: 'udemy.com',
        last_title: 'CSS Grid Course - Udemy',
        total_seconds: 40,
        last_visited_at: '2026-12-12T10:05:00.000Z',
      },
    ]);

    expect(feed.map((f) => `${f.domain}:${f.title}`)).toEqual([
      'youtube.com:Second Video - YouTube',
      'udemy.com:CSS Grid Course - Udemy',
      'youtube.com:First Video - YouTube',
    ]);
  });
});
