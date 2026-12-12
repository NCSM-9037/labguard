export interface WatchedTitleEntry {
  title: string;
  seconds: number;
  last_seen_at: string;
}

const TITLE_HISTORY_PREFIX = '__lg_titles_v1__:';
const MAX_WATCHED_TITLES_PER_DOMAIN = 25;

const BROWSER_SUFFIX_REGEX =
  /(?:\s+[-–—]\s+(?:Personal|Work|Profile\s+\d+|Guest))?(?:\s+[-–—]\s+(?:Google Chrome|Microsoft Edge|Mozilla Firefox|Brave|Opera|Vivaldi|Chromium))$/i;

const GENERIC_IGNORED_TITLES = new Set([
  'new tab',
  'about:blank',
  'untitled',
  'blank page',
  'extensions',
  'settings',
  'history',
  'downloads',
]);

const KNOWN_TITLE_DOMAINS: Array<{ pattern: RegExp; domain: string }> = [
  { pattern: /(?:^|\s[-–—]\s)YouTube(?:\s+Music)?$/i, domain: 'youtube.com' },
  { pattern: /\s[-–—]\sVimeo$/i, domain: 'vimeo.com' },
  { pattern: /\s[-–—]\sUdemy$/i, domain: 'udemy.com' },
  { pattern: /\s[-–—]\sCoursera$/i, domain: 'coursera.org' },
  { pattern: /\s[-–—]\sKhan Academy$/i, domain: 'khanacademy.org' },
  { pattern: /\s[-–—]\sTwitch$/i, domain: 'twitch.tv' },
  { pattern: /\s[-–—]\sNetflix$/i, domain: 'netflix.com' },
];

/**
 * Normalizes a window/tab title by removing zero-width characters and trailing browser names.
 */
export function cleanContentTitle(raw: string | null | undefined): string | null {
  if (!raw) return null;
  let cleaned = raw.replace(/[\u200B-\u200D\uFEFF]/g, '').replace(/\s+/g, ' ').trim();
  if (!cleaned) return null;

  // Strip up to two trailing browser/profile suffixes (e.g. "Video - YouTube - Personal - Microsoft Edge")
  for (let i = 0; i < 2; i++) {
    const next = cleaned.replace(BROWSER_SUFFIX_REGEX, '').trim();
    if (next === cleaned) break;
    cleaned = next;
  }

  return cleaned ? cleaned.slice(0, 180) : null;
}

/**
 * Infers known streaming/learning domains when fullscreen playback hides the browser address bar.
 */
export function inferDomainFromWindowTitle(rawTitle: string | null | undefined): string | null {
  const cleaned = cleanContentTitle(rawTitle);
  if (!cleaned) return null;

  for (const rule of KNOWN_TITLE_DOMAINS) {
    if (rule.pattern.test(cleaned)) {
      return rule.domain;
    }
  }
  return null;
}

/**
 * Decodes `session_website_usage.last_title` (supporting both legacy plain text and v1 history JSON).
 */
export function decodeTitleHistory(
  rawLastTitle: string | null | undefined,
  fallbackSeconds = 0,
  fallbackTimestamp = ''
): { latestTitle: string | null; watchedTitles: WatchedTitleEntry[] } {
  if (!rawLastTitle) {
    return { latestTitle: null, watchedTitles: [] };
  }

  if (rawLastTitle.startsWith(TITLE_HISTORY_PREFIX)) {
    try {
      const parsed = JSON.parse(rawLastTitle.slice(TITLE_HISTORY_PREFIX.length));
      if (Array.isArray(parsed)) {
        const items: WatchedTitleEntry[] = [];
        for (const row of parsed) {
          if (!row || typeof row !== 'object') continue;
          const t = cleanContentTitle((row as { title?: unknown }).title as string | undefined);
          if (!t) continue;
          const secRaw = (row as { seconds?: unknown }).seconds;
          const seconds = typeof secRaw === 'number' && Number.isFinite(secRaw) ? Math.max(0, Math.round(secRaw)) : 0;
          const seenRaw = (row as { last_seen_at?: unknown }).last_seen_at;
          const last_seen_at = typeof seenRaw === 'string' ? seenRaw : fallbackTimestamp;
          items.push({ title: t, seconds, last_seen_at });
        }

        items.sort((a, b) => b.last_seen_at.localeCompare(a.last_seen_at));
        return {
          latestTitle: items[0]?.title ?? null,
          watchedTitles: items,
        };
      }
    } catch {
      // Fall through to plain text fallback if malformed
    }
  }

  const cleaned = cleanContentTitle(rawLastTitle);
  if (!cleaned) {
    return { latestTitle: null, watchedTitles: [] };
  }

  return {
    latestTitle: cleaned,
    watchedTitles: [
      {
        title: cleaned,
        seconds: Math.max(0, Math.round(fallbackSeconds)),
        last_seen_at: fallbackTimestamp,
      },
    ],
  };
}

/**
 * Merges a newly observed title delta into the stored `last_title` history string.
 */
export function mergeWatchedTitle(
  existingRaw: string | null | undefined,
  incomingTitle: string | null | undefined,
  addSeconds: number,
  nowIso: string,
  maxItems = MAX_WATCHED_TITLES_PER_DOMAIN
): string | null {
  const existing = decodeTitleHistory(existingRaw);
  const items = [...existing.watchedTitles];

  const cleanedIncoming = cleanContentTitle(incomingTitle);
  const isIgnoredGeneric = cleanedIncoming
    ? GENERIC_IGNORED_TITLES.has(cleanedIncoming.toLowerCase())
    : true;

  if (cleanedIncoming && !isIgnoredGeneric) {
    const key = cleanedIncoming.toLowerCase();
    const match = items.find((item) => item.title.toLowerCase() === key);
    if (match) {
      match.title = cleanedIncoming;
      match.seconds += Math.max(0, Math.round(addSeconds));
      match.last_seen_at = nowIso;
    } else {
      items.unshift({
        title: cleanedIncoming,
        seconds: Math.max(0, Math.round(addSeconds)),
        last_seen_at: nowIso,
      });
    }
  }

  if (items.length === 0) {
    return existingRaw ?? null;
  }

  items.sort((a, b) => b.last_seen_at.localeCompare(a.last_seen_at));
  const capped = items.slice(0, Math.max(1, maxItems));
  return `${TITLE_HISTORY_PREFIX}${JSON.stringify(capped)}`;
}

export interface WatchedContentFeedItem {
  domain: string;
  title: string;
  seconds: number;
  last_seen_at: string;
}

/**
 * Flattens per-website watched title histories into a chronological feed (most recent first).
 */
export function buildWatchedContentFeed(
  websites: Array<{
    domain: string;
    last_title: string | null;
    watched_titles?: WatchedTitleEntry[];
    total_seconds: number;
    last_visited_at: string;
  }>
): WatchedContentFeedItem[] {
  return websites
    .flatMap((site) => {
      const entries =
        site.watched_titles && site.watched_titles.length > 0
          ? site.watched_titles
          : site.last_title
            ? [
                {
                  title: cleanContentTitle(site.last_title) ?? site.last_title,
                  seconds: site.total_seconds,
                  last_seen_at: site.last_visited_at,
                },
              ]
            : [];
      return entries.map((entry) => ({
        domain: site.domain,
        title: entry.title,
        seconds: entry.seconds,
        last_seen_at: entry.last_seen_at,
      }));
    })
    .sort((a, b) => b.last_seen_at.localeCompare(a.last_seen_at));
}
