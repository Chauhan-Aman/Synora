import * as cheerio from 'cheerio';

const YOUTUBE_HOST_PATTERN = /^(www\.|m\.|music\.)?(youtube\.com|youtube-nocookie\.com|youtu\.be)$/i;

/** Returns true if the value is empty or looks like a raw HTTP/HTTPS URL rather than a human title. */
export function looksLikeUrl(value?: string | null): boolean {
  const trimmed = value?.trim();
  if (!trimmed) return true;
  return /^https?:\/\//i.test(trimmed);
}

/** Returns true if the URL points to a YouTube domain. */
export function isYouTubeUrl(url?: string | null): boolean {
  if (!url) return false;
  try {
    const parsed = new URL(url);
    return YOUTUBE_HOST_PATTERN.test(parsed.hostname);
  } catch {
    return /youtube\.com|youtu\.be/i.test(url);
  }
}

/** Extracts the 11-character (or general) YouTube video ID from watch, short, shorts, live, or embed URLs. */
export function extractYouTubeVideoId(url: string): string | null {
  try {
    const parsed = new URL(url);
    const host = parsed.hostname.toLowerCase();

    if (host === 'youtu.be' || host.endsWith('.youtu.be')) {
      const id = parsed.pathname.split('/').filter(Boolean)[0];
      return id || null;
    }

    const vParam = parsed.searchParams.get('v');
    if (vParam) return vParam;

    const segments = parsed.pathname.split('/').filter(Boolean);
    if (segments.length >= 2 && ['shorts', 'live', 'embed', 'v'].includes(segments[0])) {
      return segments[1] || null;
    }
  } catch {
    // Ignore malformed URLs
  }
  return null;
}

function cleanExtractedTitle(raw?: string | null): string | null {
  if (!raw) return null;
  let cleaned = raw.replace(/\s+/g, ' ').trim();
  cleaned = cleaned.replace(/\s*-\s*YouTube$/i, '').trim();
  if (!cleaned || cleaned.toLowerCase() === 'youtube' || looksLikeUrl(cleaned)) {
    return null;
  }
  return cleaned;
}

/** Extracts the best human-readable page title from an HTML document. */
export function extractHtmlTitle(html?: string | null): string | null {
  if (!html) return null;
  try {
    const $ = cheerio.load(html);
    const candidates = [
      $('meta[property="og:title"]').attr('content'),
      $('meta[name="twitter:title"]').attr('content'),
      $('meta[name="title"]').attr('content'),
      $('title').first().text(),
    ];

    for (const candidate of candidates) {
      const cleaned = cleanExtractedTitle(candidate);
      if (cleaned) return cleaned;
    }
  } catch {
    // Ignore HTML parsing errors
  }
  return null;
}

/**
 * Resolves the real video title for a YouTube URL using YouTube oEmbed first,
 * with fallback to HTML metadata / player JSON parsing.
 */
export async function fetchYouTubeTitle(
  url: string,
  prefetchedHtml?: string,
  timeoutMs = 4000,
): Promise<string | null> {
  const videoId = extractYouTubeVideoId(url);
  const canonicalUrl = videoId ? `https://www.youtube.com/watch?v=${videoId}` : url;

  try {
    const oembedUrl = `https://www.youtube.com/oembed?url=${encodeURIComponent(canonicalUrl)}&format=json`;
    const res = await fetch(oembedUrl, {
      method: 'GET',
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (res.ok) {
      const data = await res.json();
      const title = cleanExtractedTitle(data?.title);
      if (title) return title;
    }
  } catch {
    // Fall back to HTML metadata below
  }

  const fromPrefetched = extractHtmlTitle(prefetchedHtml);
  if (fromPrefetched) return fromPrefetched;

  try {
    const res = await fetch(canonicalUrl, {
      method: 'GET',
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36',
        'Accept-Language': 'en-US,en;q=0.9',
      },
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (res.ok) {
      const html = (await res.text()).slice(0, 250_000);
      const htmlTitle = extractHtmlTitle(html);
      if (htmlTitle) return htmlTitle;
    }
  } catch {
    // Best-effort lookup
  }

  return null;
}

/** Resolves an initial human-readable title for any captured URL. */
export async function resolveUrlTitle(
  url: string,
  prefetchedHtml?: string,
  timeoutMs = 4000,
): Promise<string | null> {
  if (isYouTubeUrl(url)) {
    return fetchYouTubeTitle(url, prefetchedHtml, timeoutMs);
  }
  return extractHtmlTitle(prefetchedHtml);
}

