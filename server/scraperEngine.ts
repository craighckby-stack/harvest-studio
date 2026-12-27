import * as cheerio from 'cheerio';
import crypto from 'node:crypto';
import dns from 'node:dns/promises';
import net from 'node:net';
import type {
  CrawlJobResponse,
  CrawledPageResult,
  EngineStatus,
  MultiSearchResponse,
  PatternMatches,
  RobotsFinding,
  ScrapedLink,
  SearchEngineHit,
  SiteAuditResponse,
  SitemapUrlEntry,
  WaybackSearchResponse,
  WaybackSnapshot,
} from '../src/types.ts';

const USER_AGENTS = [
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_7_1) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  'Mozilla/5.0 (X11; Linux x86_64; rv:133.0) Gecko/20100101 Firefox/133.0',
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_7_1) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15',
  'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
];

const STOPWORDS = new Set([
  'the', 'be', 'to', 'of', 'and', 'a', 'in', 'that', 'have', 'i', 'it', 'for',
  'not', 'on', 'with', 'he', 'as', 'you', 'do', 'at', 'this', 'but', 'his',
  'by', 'from', 'they', 'we', 'say', 'her', 'she', 'or', 'an', 'will', 'my',
  'one', 'all', 'would', 'there', 'their', 'what', 'so', 'up', 'out', 'if',
  'about', 'who', 'get', 'which', 'go', 'me', 'when', 'make', 'can', 'like',
  'time', 'no', 'just', 'him', 'know', 'take', 'people', 'into', 'year', 'your',
  'good', 'some', 'could', 'them', 'see', 'other', 'than', 'then', 'now', 'look',
  'only', 'come', 'its', 'over', 'think', 'also', 'back', 'after', 'use', 'two',
  'how', 'our', 'work', 'first', 'well', 'way', 'even', 'new', 'want', 'because',
  'any', 'these', 'give', 'day', 'most', 'us', 'is', 'are', 'was', 'were', 'been',
  'has', 'had', 'more', 'may', 'such', 'page', 'home', 'site', 'menu', 'skip',
]);

export function sha256(value: string): string {
  return crypto.createHash('sha256').update(value).digest('hex');
}

export function pickUserAgent(mode: 'rotate' | 'desktop' | 'mobile' = 'rotate'): string {
  if (mode === 'desktop') return USER_AGENTS[0];
  if (mode === 'mobile') return USER_AGENTS[4];
  return USER_AGENTS[Math.floor(Math.random() * USER_AGENTS.length)];
}

function isPrivateIp(ip: string): boolean {
  if (net.isIPv4(ip)) {
    const parts = ip.split('.').map(Number);
    const [a, b] = parts;
    if (a === 10) return true;
    if (a === 127) return true;
    if (a === 0) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    return false;
  }
  if (net.isIPv6(ip)) {
    const lower = ip.toLowerCase();
    return (
      lower === '::1' ||
      lower === '::' ||
      lower.startsWith('fc') ||
      lower.startsWith('fd') ||
      lower.startsWith('fe80') ||
      lower.startsWith('::ffff:127.') ||
      lower.startsWith('::ffff:10.') ||
      lower.startsWith('::ffff:192.168.') ||
      lower.startsWith('::ffff:169.254.')
    );
  }
  return true;
}

export async function assertSafePublicUrl(rawUrl: string): Promise<URL> {
  const normalized = rawUrl.trim().startsWith('http') ? rawUrl.trim() : `https://${rawUrl.trim()}`;
  const parsed = new URL(normalized);
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Only http and https URLs are supported');
  }
  const hostname = parsed.hostname.toLowerCase();
  if (
    hostname === 'localhost' ||
    hostname.endsWith('.local') ||
    hostname.endsWith('.internal')
  ) {
    throw new Error('Local or internal hostnames are blocked');
  }
  if (net.isIP(hostname)) {
    if (isPrivateIp(hostname)) {
      throw new Error('Private IP addresses are blocked');
    }
    return parsed;
  }
  const records = await dns.lookup(hostname, { all: true });
  if (records.length === 0) {
    throw new Error(`Could not resolve host ${hostname}`);
  }
  for (const record of records) {
    if (isPrivateIp(record.address)) {
      throw new Error(`Host ${hostname} resolves to a private network address`);
    }
  }
  return parsed;
}

async function fetchWithRetry(
  url: string,
  options: {
    timeoutMs?: number;
    maxRetries?: number;
    userAgentMode?: 'rotate' | 'desktop' | 'mobile';
    userAgentOverride?: string;
  } = {},
): Promise<{ response: Response; finalUrl: string; text: string; userAgent: string; durationMs: number }> {
  const timeoutMs = Math.min(Math.max(options.timeoutMs ?? 10000, 1500), 20000);
  const maxRetries = Math.min(Math.max(options.maxRetries ?? 2, 0), 4);
  let lastError: Error | null = null;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    const userAgent = options.userAgentOverride ?? pickUserAgent(options.userAgentMode ?? 'rotate');
    const startedAt = Date.now();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
      let currentUrl = url;
      let response: Response | null = null;

      for (let hop = 0; hop <= 5; hop++) {
        await assertSafePublicUrl(currentUrl);
        response = await fetch(currentUrl, {
          signal: controller.signal,
          redirect: 'manual',
          headers: {
            'User-Agent': userAgent,
            Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
            'Accept-Language': 'en-US,en;q=0.9',
          },
        });

        if (response.status >= 300 && response.status < 400) {
          const location = response.headers.get('location');
          if (!location) break;
          currentUrl = new URL(location, currentUrl).toString();
          continue;
        }
        break;
      }

      if (!response) {
        throw new Error('No response received');
      }

      const rawText = await response.text();
      const text = rawText.length > 2_000_000 ? rawText.slice(0, 2_000_000) : rawText;
      clearTimeout(timer);
      return {
        response,
        finalUrl: currentUrl,
        text,
        userAgent,
        durationMs: Date.now() - startedAt,
      };
    } catch (err) {
      clearTimeout(timer);
      lastError = err instanceof Error ? err : new Error(String(err));
      if (attempt < maxRetries) {
        await new Promise((r) => setTimeout(r, 350 * (attempt + 1)));
      }
    }
  }

  throw lastError ?? new Error('Request failed');
}

function cleanAndTokenize(rawText: string): {
  cleanText: string;
  mlTokensPreview: string;
  wordCount: number;
  topKeywords: Array<{ word: string; count: number }>;
} {
  const cleanText = rawText.replace(/\s+/g, ' ').trim();
  const words = cleanText
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length > 2 && !STOPWORDS.has(w) && !/^\d+$/.test(w));

  const counts = new Map<string, number>();
  for (const w of words) {
    counts.set(w, (counts.get(w) ?? 0) + 1);
  }

  const topKeywords = [...counts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 12)
    .map(([word, count]) => ({ word, count }));

  return {
    cleanText,
    mlTokensPreview: words.slice(0, 80).join(' '),
    wordCount: cleanText ? cleanText.split(/\s+/).length : 0,
    topKeywords,
  };
}

function extractPatterns(text: string, customRegexStr?: string): PatternMatches {
  const emails = [...new Set(text.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g) ?? [])].slice(0, 20);
  const financial = [...new Set(text.match(/[$€£]\s?\d[\d,]*(?:\.\d{1,2})?(?:\s?(?:million|billion|thousand|[MBK]))?/gi) ?? [])].slice(0, 20);
  const btcAddresses = [...new Set(text.match(/\b(?:[13][a-km-zA-HJ-NP-Z1-9]{25,34}|bc1[a-z0-9]{25,59})\b/g) ?? [])].slice(0, 15);
  const govDomains = [...new Set(text.match(/https?:\/\/[a-zA-Z0-9.-]+\.(?:gov|gov\.[a-z]{2}|edu)\b[^\s"'<>]*/gi) ?? [])].slice(0, 20);

  let custom: string[] = [];
  if (customRegexStr && customRegexStr.trim().length > 0 && customRegexStr.trim().length <= 160) {
    try {
      const re = new RegExp(customRegexStr.trim(), 'gi');
      custom = [...new Set((text.match(re) ?? []).map((m) => m.trim()).filter((m) => m.length > 0))].slice(0, 30);
    } catch {
      custom = [];
    }
  }

  return { emails, financial, btcAddresses, govDomains, custom };
}

function parseSinglePage(
  requestedUrl: string,
  finalUrl: string,
  status: number,
  durationMs: number,
  depth: number,
  userAgentUsed: string,
  headersObj: Record<string, string>,
  html: string,
  cssSelector?: string,
  customRegex?: string,
): CrawledPageResult {
  const $ = cheerio.load(html);
  const title = $('title').first().text().trim() || $('h1').first().text().trim() || finalUrl;
  const description =
    $('meta[name="description"]').attr('content')?.trim() ||
    $('meta[property="og:description"]').attr('content')?.trim() ||
    '';

  const headings: string[] = [];
  $('h1, h2, h3').each((_, el) => {
    const t = $(el).text().replace(/\s+/g, ' ').trim();
    if (t && headings.length < 25) headings.push(t);
  });

  const selectorMatches: string[] = [];
  if (cssSelector && cssSelector.trim().length > 0) {
    try {
      $(cssSelector.trim()).each((_, el) => {
        const txt = $(el).text().replace(/\s+/g, ' ').trim();
        if (txt && selectorMatches.length < 50) {
          selectorMatches.push(txt);
        }
      });
    } catch {
      // ignore invalid selector gracefully
    }
  }

  const baseParsed = new URL(finalUrl);
  const seenLinks = new Set<string>();
  const links: ScrapedLink[] = [];

  $('a[href]').each((_, el) => {
    const rawHref = $(el).attr('href')?.trim();
    if (!rawHref || rawHref.startsWith('#') || rawHref.startsWith('javascript:') || rawHref.startsWith('mailto:')) {
      return;
    }
    try {
      const abs = new URL(rawHref, baseParsed);
      if (abs.protocol !== 'http:' && abs.protocol !== 'https:') return;
      abs.hash = '';
      const absStr = abs.toString();
      if (seenLinks.has(absStr)) return;
      seenLinks.add(absStr);
      links.push({
        url: absStr,
        text: $(el).text().replace(/\s+/g, ' ').trim().slice(0, 100) || abs.pathname,
        sha256: sha256(absStr),
        internal: abs.hostname === baseParsed.hostname,
      });
    } catch {
      // ignore malformed href
    }
  });

  $('script, style, noscript, svg').remove();
  const rawBodyText = $('body').text() || $.text();
  const { cleanText, mlTokensPreview, wordCount, topKeywords } = cleanAndTokenize(rawBodyText);
  const linkTextForPatterns = links.map((l) => l.url).join('\n');
  const patterns = extractPatterns(`${rawBodyText}\n${linkTextForPatterns}`, customRegex);

  return {
    url: requestedUrl,
    finalUrl,
    urlHash: sha256(finalUrl),
    contentHash: sha256(cleanText),
    status,
    durationMs,
    depth,
    title,
    description,
    userAgentUsed,
    headers: headersObj,
    headings,
    cleanText: cleanText.slice(0, 12000),
    mlTokensPreview,
    wordCount,
    topKeywords,
    selectorMatches,
    links: links.slice(0, 150),
    patterns,
  };
}

export async function runCrawlJob(params: {
  seedUrl: string;
  maxDepth?: number;
  maxPages?: number;
  sameDomainOnly?: boolean;
  cssSelector?: string;
  customRegex?: string;
  userAgentMode?: 'rotate' | 'desktop' | 'mobile';
  timeoutMs?: number;
}): Promise<CrawlJobResponse> {
  const startedAt = Date.now();
  const parsedSeed = await assertSafePublicUrl(params.seedUrl);
  const maxDepth = Math.min(Math.max(params.maxDepth ?? 0, 0), 2);
  const maxPages = Math.min(Math.max(params.maxPages ?? 5, 1), 15);
  const sameDomainOnly = params.sameDomainOnly ?? true;

  const visitedHashes = new Set<string>();
  const allUniqueLinkHashes = new Set<string>();
  const queue: Array<{ url: string; depth: number }> = [{ url: parsedSeed.toString(), depth: 0 }];
  const pages: CrawledPageResult[] = [];

  while (queue.length > 0 && pages.length < maxPages) {
    const current = queue.shift();
    if (!current) break;

    const currentHash = sha256(current.url);
    if (visitedHashes.has(currentHash)) continue;
    visitedHashes.add(currentHash);

    try {
      const checked = await assertSafePublicUrl(current.url);
      const { response, finalUrl, text, userAgent, durationMs } = await fetchWithRetry(checked.toString(), {
        timeoutMs: params.timeoutMs ?? 10000,
        maxRetries: 1,
        userAgentMode: params.userAgentMode ?? 'rotate',
      });

      const headersObj: Record<string, string> = {};
      for (const key of ['content-type', 'server', 'cache-control', 'x-frame-options', 'strict-transport-security', 'content-security-policy']) {
        const v = response.headers.get(key);
        if (v) headersObj[key] = v;
      }

      const parsed = parseSinglePage(
        current.url,
        finalUrl,
        response.status,
        durationMs,
        current.depth,
        userAgent,
        headersObj,
        text,
        params.cssSelector,
        params.customRegex,
      );

      pages.push(parsed);
      for (const l of parsed.links) {
        allUniqueLinkHashes.add(l.sha256);
      }

      if (current.depth < maxDepth) {
        for (const link of parsed.links) {
          if (sameDomainOnly && !link.internal) continue;
          if (!visitedHashes.has(link.sha256)) {
            queue.push({ url: link.url, depth: current.depth + 1 });
          }
        }
      }
    } catch (err) {
      pages.push({
        url: current.url,
        finalUrl: current.url,
        urlHash: currentHash,
        contentHash: '',
        status: 0,
        durationMs: 0,
        depth: current.depth,
        title: current.url,
        description: '',
        userAgentUsed: pickUserAgent(params.userAgentMode ?? 'rotate'),
        headers: {},
        headings: [],
        cleanText: '',
        mlTokensPreview: '',
        wordCount: 0,
        topKeywords: [],
        selectorMatches: [],
        links: [],
        patterns: { emails: [], financial: [], btcAddresses: [], govDomains: [], custom: [] },
        error: err instanceof Error ? err.message : 'Failed to fetch page',
      });
    }
  }

  return {
    seedUrl: parsedSeed.toString(),
    maxDepth,
    maxPages,
    totalVisited: pages.length,
    totalUniqueLinks: allUniqueLinkHashes.size,
    durationMs: Date.now() - startedAt,
    pages,
  };
}

async function searchDuckDuckGo(topic: string, limit: number): Promise<{ hits: SearchEngineHit[]; status: EngineStatus }> {
  const start = Date.now();
  try {
    const url = `https://html.duckduckgo.com/html/?q=${encodeURIComponent(topic)}`;
    const { response, text } = await fetchWithRetry(url, { timeoutMs: 9000, maxRetries: 1 });
    if (!response.ok) {
      return {
        hits: [],
        status: { engine: 'duckduckgo', ok: false, count: 0, durationMs: Date.now() - start, note: `HTTP ${response.status}` },
      };
    }
    const $ = cheerio.load(text);
    const hits: SearchEngineHit[] = [];
    $('.result').each((_, el) => {
      if (hits.length >= limit) return;
      const linkEl = $(el).find('a.result__a').first();
      const rawHref = linkEl.attr('href') ?? '';
      let resolvedUrl = rawHref;
      if (rawHref.includes('uddg=')) {
        try {
          const parsed = new URL(rawHref.startsWith('http') ? rawHref : `https:${rawHref}`);
          const uddg = parsed.searchParams.get('uddg');
          if (uddg) resolvedUrl = uddg;
        } catch {
          // keep rawHref
        }
      }
      if (!resolvedUrl.startsWith('http')) return;
      const title = linkEl.text().trim() || resolvedUrl;
      const snippet = $(el).find('.result__snippet').text().trim();
      hits.push({
        url: resolvedUrl,
        urlHash: sha256(resolvedUrl),
        title,
        snippet,
        engine: 'duckduckgo',
        topic,
      });
    });
    return {
      hits,
      status: { engine: 'duckduckgo', ok: true, count: hits.length, durationMs: Date.now() - start },
    };
  } catch (err) {
    return {
      hits: [],
      status: {
        engine: 'duckduckgo',
        ok: false,
        count: 0,
        durationMs: Date.now() - start,
        note: err instanceof Error ? err.message : 'Request failed',
      },
    };
  }
}

async function searchBing(topic: string, limit: number): Promise<{ hits: SearchEngineHit[]; status: EngineStatus }> {
  const start = Date.now();
  try {
    const url = `https://www.bing.com/search?q=${encodeURIComponent(topic)}&count=${limit}`;
    const { response, text } = await fetchWithRetry(url, { timeoutMs: 9000, maxRetries: 0 });
    if (!response.ok) {
      return {
        hits: [],
        status: { engine: 'bing', ok: false, count: 0, durationMs: Date.now() - start, note: `HTTP ${response.status}` },
      };
    }
    const $ = cheerio.load(text);
    const hits: SearchEngineHit[] = [];
    $('li.b_algo').each((_, el) => {
      if (hits.length >= limit) return;
      const linkEl = $(el).find('h2 a').first();
      const href = linkEl.attr('href') ?? '';
      if (!href.startsWith('http')) return;
      const title = linkEl.text().trim() || href;
      const snippet = $(el).find('.b_caption p').text().trim();
      hits.push({
        url: href,
        urlHash: sha256(href),
        title,
        snippet,
        engine: 'bing',
        topic,
      });
    });
    return {
      hits,
      status: {
        engine: 'bing',
        ok: hits.length > 0,
        count: hits.length,
        durationMs: Date.now() - start,
        note: hits.length === 0 ? 'Blocked or JS challenge returned by Bing' : undefined,
      },
    };
  } catch (err) {
    return {
      hits: [],
      status: {
        engine: 'bing',
        ok: false,
        count: 0,
        durationMs: Date.now() - start,
        note: err instanceof Error ? err.message : 'Request failed',
      },
    };
  }
}

async function searchHackerNews(topic: string, limit: number): Promise<{ hits: SearchEngineHit[]; status: EngineStatus }> {
  const start = Date.now();
  try {
    const url = `https://hn.algolia.com/api/v1/search?query=${encodeURIComponent(topic)}&tags=story&hitsPerPage=${limit}`;
    const { response, text } = await fetchWithRetry(url, {
      timeoutMs: 8000,
      maxRetries: 1,
      userAgentOverride: 'HarvestStudio/1.0 (research-crawler)',
    });
    if (!response.ok) {
      return {
        hits: [],
        status: { engine: 'hackernews', ok: false, count: 0, durationMs: Date.now() - start, note: `HTTP ${response.status}` },
      };
    }
    const parsed = JSON.parse(text) as {
      hits?: Array<{ objectID?: string; title?: string; url?: string; author?: string; points?: number; num_comments?: number }>;
    };
    const hits: SearchEngineHit[] = [];
    for (const item of parsed.hits ?? []) {
      const targetUrl = item.url || (item.objectID ? `https://news.ycombinator.com/item?id=${item.objectID}` : '');
      if (!targetUrl) continue;
      hits.push({
        url: targetUrl,
        urlHash: sha256(targetUrl),
        title: item.title || targetUrl,
        snippet: `Hacker News discussion · ${item.points ?? 0} points · ${item.num_comments ?? 0} comments`,
        engine: 'hackernews',
        topic,
      });
    }
    return {
      hits,
      status: { engine: 'hackernews', ok: true, count: hits.length, durationMs: Date.now() - start },
    };
  } catch (err) {
    return {
      hits: [],
      status: {
        engine: 'hackernews',
        ok: false,
        count: 0,
        durationMs: Date.now() - start,
        note: err instanceof Error ? err.message : 'Request failed',
      },
    };
  }
}

async function searchWikipedia(topic: string, limit: number): Promise<{ hits: SearchEngineHit[]; status: EngineStatus }> {
  const start = Date.now();
  try {
    const url = `https://en.wikipedia.org/w/api.php?action=opensearch&search=${encodeURIComponent(topic)}&limit=${limit}&namespace=0&format=json`;
    const { response, text } = await fetchWithRetry(url, {
      timeoutMs: 8000,
      maxRetries: 1,
      userAgentOverride: 'HarvestStudio/1.0 (https://archive.org; research-crawler)',
    });
    if (!response.ok) {
      return {
        hits: [],
        status: { engine: 'wikipedia', ok: false, count: 0, durationMs: Date.now() - start, note: `HTTP ${response.status}` },
      };
    }
    const data = JSON.parse(text) as [string, string[], string[], string[]];
    const titles = data[1] ?? [];
    const snippets = data[2] ?? [];
    const urls = data[3] ?? [];
    const hits: SearchEngineHit[] = [];
    for (let i = 0; i < urls.length && i < limit; i++) {
      const targetUrl = urls[i];
      if (!targetUrl) continue;
      hits.push({
        url: targetUrl,
        urlHash: sha256(targetUrl),
        title: titles[i] || targetUrl,
        snippet: snippets[i] || 'Wikipedia encyclopedia reference',
        engine: 'wikipedia',
        topic,
      });
    }
    return {
      hits,
      status: { engine: 'wikipedia', ok: true, count: hits.length, durationMs: Date.now() - start },
    };
  } catch (err) {
    return {
      hits: [],
      status: {
        engine: 'wikipedia',
        ok: false,
        count: 0,
        durationMs: Date.now() - start,
        note: err instanceof Error ? err.message : 'Request failed',
      },
    };
  }
}

async function searchWaybackTopics(topic: string, limit: number): Promise<{ hits: SearchEngineHit[]; status: EngineStatus }> {
  const start = Date.now();
  try {
    const url = `https://archive.org/advancedsearch.php?q=${encodeURIComponent(topic)}&fl[]=identifier,title,description,date&rows=${limit}&page=1&output=json`;
    const { response, text } = await fetchWithRetry(url, {
      timeoutMs: 10000,
      maxRetries: 0,
      userAgentOverride: 'HarvestStudio/1.0 (research-crawler)',
    });
    if (!response.ok) {
      return {
        hits: [],
        status: { engine: 'wayback', ok: false, count: 0, durationMs: Date.now() - start, note: `HTTP ${response.status}` },
      };
    }
    const parsed = JSON.parse(text) as {
      response?: { docs?: Array<{ identifier?: string; title?: string; description?: string; date?: string }> };
    };
    const docs = parsed.response?.docs ?? [];
    const hits: SearchEngineHit[] = [];
    for (const doc of docs) {
      if (!doc.identifier) continue;
      const itemUrl = `https://archive.org/details/${doc.identifier}`;
      const rawDesc = Array.isArray(doc.description) ? doc.description[0] : doc.description;
      hits.push({
        url: itemUrl,
        urlHash: sha256(itemUrl),
        title: doc.title || doc.identifier,
        snippet: (rawDesc || `Internet Archive record (${doc.date ? doc.date.slice(0, 10) : 'archived'})`)
          .replace(/<[^>]+>/g, ' ')
          .replace(/\s+/g, ' ')
          .trim()
          .slice(0, 180),
        engine: 'wayback',
        topic,
      });
    }
    return {
      hits,
      status: { engine: 'wayback', ok: true, count: hits.length, durationMs: Date.now() - start },
    };
  } catch (err) {
    return {
      hits: [],
      status: {
        engine: 'wayback',
        ok: false,
        count: 0,
        durationMs: Date.now() - start,
        note: err instanceof Error ? err.message : 'Request failed',
      },
    };
  }
}

export async function runMultiEngineSearch(params: {
  topics: string[];
  engines: Array<'duckduckgo' | 'bing' | 'wayback' | 'wikipedia' | 'hackernews'>;
  perEngineLimit?: number;
}): Promise<MultiSearchResponse> {
  const topics = params.topics
    .map((t) => t.trim())
    .filter((t) => t.length > 0)
    .slice(0, 5);
  const perEngineLimit = Math.min(Math.max(params.perEngineLimit ?? 6, 1), 15);
  const engines = params.engines.length > 0 ? params.engines : ['duckduckgo', 'wikipedia', 'hackernews'];

  const allHits: SearchEngineHit[] = [];
  const statusMap = new Map<EngineStatus['engine'], EngineStatus>();

  for (const topic of topics) {
    const tasks: Array<Promise<{ hits: SearchEngineHit[]; status: EngineStatus }>> = [];
    if (engines.includes('duckduckgo')) tasks.push(searchDuckDuckGo(topic, perEngineLimit));
    if (engines.includes('wikipedia')) tasks.push(searchWikipedia(topic, perEngineLimit));
    if (engines.includes('hackernews')) tasks.push(searchHackerNews(topic, perEngineLimit));
    if (engines.includes('wayback')) tasks.push(searchWaybackTopics(topic, perEngineLimit));
    if (engines.includes('bing')) tasks.push(searchBing(topic, perEngineLimit));

    const settled = await Promise.all(tasks);
    for (const item of settled) {
      allHits.push(...item.hits);
      const prev = statusMap.get(item.status.engine);
      if (!prev) {
        statusMap.set(item.status.engine, item.status);
      } else {
        statusMap.set(item.status.engine, {
          engine: prev.engine,
          ok: prev.ok || item.status.ok,
          count: prev.count + item.status.count,
          durationMs: prev.durationMs + item.status.durationMs,
          note: item.status.note ?? prev.note,
        });
      }
    }
  }

  const uniqueHashes = new Set(allHits.map((h) => h.urlHash));
  return {
    topics,
    totalUniqueUrls: uniqueHashes.size,
    engineStatuses: [...statusMap.values()],
    results: allHits,
  };
}

async function extractSitemapRecursive(
  sitemapUrl: string,
  depth: number,
  visitedSitemaps: Set<string>,
  errors: string[],
): Promise<SitemapUrlEntry[]> {
  if (depth > 2 || visitedSitemaps.has(sitemapUrl) || visitedSitemaps.size >= 8) {
    return [];
  }
  visitedSitemaps.add(sitemapUrl);

  try {
    const checked = await assertSafePublicUrl(sitemapUrl);
    const { response, text } = await fetchWithRetry(checked.toString(), { timeoutMs: 10000, maxRetries: 1 });
    if (!response.ok) {
      errors.push(`${sitemapUrl}: HTTP ${response.status}`);
      return [];
    }
    const $ = cheerio.load(text, { xmlMode: true });
    const results: SitemapUrlEntry[] = [];

    const nestedSitemaps = $('sitemap > loc')
      .map((_, el) => $(el).text().trim())
      .get()
      .filter(Boolean);

    if (nestedSitemaps.length > 0) {
      for (const childUrl of nestedSitemaps.slice(0, 4)) {
        const childEntries = await extractSitemapRecursive(childUrl, depth + 1, visitedSitemaps, errors);
        results.push(...childEntries);
        if (results.length >= 600) break;
      }
      return results.slice(0, 600);
    }

    $('url').each((_, el) => {
      if (results.length >= 600) return;
      const loc = $(el).find('loc').first().text().trim();
      if (!loc) return;
      results.push({
        loc,
        urlHash: sha256(loc),
        lastmod: $(el).find('lastmod').first().text().trim() || undefined,
        priority: $(el).find('priority').first().text().trim() || undefined,
        sourceSitemap: sitemapUrl,
      });
    });

    return results;
  } catch (err) {
    errors.push(`${sitemapUrl}: ${err instanceof Error ? err.message : 'Failed to parse XML'}`);
    return [];
  }
}

export async function runSiteAudit(rawUrl: string): Promise<SiteAuditResponse> {
  const parsed = await assertSafePublicUrl(rawUrl);
  const baseUrl = `${parsed.protocol}//${parsed.host}`;
  const robotsUrl = `${baseUrl}/robots.txt`;

  let robotsStatus = 0;
  let robotsContent: string | null = null;
  const responseHeaders: Record<string, string> = {};

  try {
    const { response, text } = await fetchWithRetry(robotsUrl, { timeoutMs: 9000, maxRetries: 1 });
    robotsStatus = response.status;
    for (const key of ['content-type', 'server', 'cache-control', 'x-frame-options', 'strict-transport-security', 'content-security-policy']) {
      const v = response.headers.get(key);
      if (v) responseHeaders[key] = v;
    }
    if (response.ok) {
      robotsContent = text;
    }
  } catch {
    robotsStatus = 0;
  }

  const disallowedPaths: string[] = [];
  const allowedPaths: string[] = [];
  const sitemapsFound: string[] = [];
  const findings: RobotsFinding[] = [];
  let crawlDelay: string | null = null;

  if (robotsContent) {
    for (const rawLine of robotsContent.split(/\r?\n/)) {
      const line = rawLine.split('#')[0].trim();
      if (!line) continue;
      const lower = line.toLowerCase();
      if (lower.startsWith('disallow:')) {
        const val = line.slice(9).trim();
        if (val) disallowedPaths.push(val);
      } else if (lower.startsWith('allow:')) {
        const val = line.slice(6).trim();
        if (val) allowedPaths.push(val);
      } else if (lower.startsWith('crawl-delay:')) {
        crawlDelay = line.slice(12).trim();
      } else if (lower.startsWith('sitemap:')) {
        const val = line.slice(8).trim();
        if (val) {
          try {
            const absSitemap = new URL(val, baseUrl).toString();
            if (!sitemapsFound.includes(absSitemap)) sitemapsFound.push(absSitemap);
          } catch {
            // ignore malformed sitemap directive
          }
        }
      }
    }

    const sensitiveChecks = ['/admin', '/wp-admin', '/backup', '/config', '/.env', '/phpmyadmin', '/api/'];
    for (const pathPattern of sensitiveChecks) {
      if (disallowedPaths.some((p) => p.toLowerCase().includes(pathPattern))) {
        findings.push({
          type: 'sensitive_path_disallowed',
          severity: 'warning',
          description: `Sensitive path pattern "${pathPattern}" is explicitly disallowed in robots.txt.`,
        });
      }
    }
    if (disallowedPaths.some((p) => p.includes('*.'))) {
      findings.push({
        type: 'wildcard_disallow',
        severity: 'info',
        description: 'Wildcard extension disallow rules detected.',
      });
    }
    if (robotsContent.length > 10000) {
      findings.push({
        type: 'large_robots_txt',
        severity: 'warning',
        description: `Unusually large robots.txt (${robotsContent.length.toLocaleString()} bytes).`,
      });
    }
    if (crawlDelay) {
      findings.push({
        type: 'crawl_delay',
        severity: 'info',
        description: `Crawl-delay of ${crawlDelay}s requested by host.`,
      });
    }
  } else {
    findings.push({
      type: 'missing_robots',
      severity: 'info',
      description: `No readable robots.txt returned (HTTP ${robotsStatus || 'unreachable'}). Falling back to ${baseUrl}/sitemap.xml.`,
    });
  }

  const candidateSitemaps = sitemapsFound.length > 0 ? sitemapsFound : [`${baseUrl}/sitemap.xml`];
  const visitedSitemaps = new Set<string>();
  const sitemapErrors: string[] = [];
  const sitemapUrls: SitemapUrlEntry[] = [];

  for (const smUrl of candidateSitemaps.slice(0, 4)) {
    const entries = await extractSitemapRecursive(smUrl, 0, visitedSitemaps, sitemapErrors);
    sitemapUrls.push(...entries);
    if (sitemapUrls.length >= 600) break;
  }

  return {
    baseUrl,
    robotsUrl,
    robotsStatus,
    robotsContent: robotsContent ? robotsContent.slice(0, 15000) : null,
    responseHeaders,
    crawlDelay,
    disallowedPaths: disallowedPaths.slice(0, 200),
    allowedPaths: allowedPaths.slice(0, 100),
    sitemapsFound,
    findings,
    sitemapUrls: sitemapUrls.slice(0, 600),
    sitemapErrors,
  };
}

function formatWaybackTimestamp(ts: string): string {
  if (ts.length < 14) return ts;
  return `${ts.slice(0, 4)}-${ts.slice(4, 6)}-${ts.slice(6, 8)} ${ts.slice(8, 10)}:${ts.slice(10, 12)}`;
}

export async function runWaybackSearch(rawUrl: string, limit = 25): Promise<WaybackSearchResponse> {
  const parsed = await assertSafePublicUrl(rawUrl);
  const targetUrl = parsed.toString();
  const safeLimit = Math.min(Math.max(limit, 1), 50);

  const [availRes, cdxRes] = await Promise.all([
    fetchWithRetry(`https://archive.org/wayback/available?url=${encodeURIComponent(targetUrl)}`, {
      timeoutMs: 10000,
      maxRetries: 1,
    }),
    fetchWithRetry(
      `https://web.archive.org/cdx/search/cdx?url=${encodeURIComponent(targetUrl)}&output=json&fl=timestamp,original,mimetype,statuscode,digest,length&limit=${safeLimit}&collapse=digest`,
      { timeoutMs: 12000, maxRetries: 1 },
    ),
  ]);

  let closestAvailable: WaybackSearchResponse['closestAvailable'] = { available: false };
  try {
    const availJson = JSON.parse(availRes.text) as {
      archived_snapshots?: { closest?: { available?: boolean; url?: string; timestamp?: string } };
    };
    const closest = availJson.archived_snapshots?.closest;
    if (closest?.available) {
      closestAvailable = {
        available: true,
        url: closest.url,
        timestamp: closest.timestamp,
      };
    }
  } catch {
    // ignore malformed availability JSON
  }

  const snapshots: WaybackSnapshot[] = [];
  try {
    const rows = JSON.parse(cdxRes.text) as string[][];
    for (let i = 1; i < rows.length; i++) {
      const [timestamp, original, mimetype, statuscode, digest, lengthStr] = rows[i];
      if (!timestamp || !original) continue;
      snapshots.push({
        timestamp,
        formattedDate: formatWaybackTimestamp(timestamp),
        original,
        mimetype: mimetype || 'text/html',
        statuscode: statuscode || '200',
        digest: digest || '',
        length: Number.parseInt(lengthStr || '0', 10) || 0,
        archiveUrl: `https://web.archive.org/web/${timestamp}/${original}`,
      });
    }
  } catch {
    return {
      queryUrl: targetUrl,
      closestAvailable,
      snapshots: [],
      error: 'Wayback CDX returned a non-JSON response or rate-limited the request.',
    };
  }

  return {
    queryUrl: targetUrl,
    closestAvailable,
    snapshots: snapshots.reverse(),
  };
}
