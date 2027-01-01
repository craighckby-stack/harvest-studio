import * as cheerio from 'cheerio';
import crypto from 'node:crypto';
import dns from 'node:dns/promises';
import net from 'node:net';
import type {
  CrawlJobResponse,
  CrawledPageResult,
  DnsMxRecord,
  EmailBreachExposure,
  EmailCrawlResponse,
  EmailDnsReport,
  EmailFinding,
  EmailLookupResponse,
  EmailPageSummary,
  EngineStatus,
  MultiSearchResponse,
  PatternMatches,
  PublicProfileCheck,
  RobotsFinding,
  ScrapedLink,
  SearchEngineHit,
  SearchEngineId,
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

const ASSET_EXTENSIONS = new Set([
  'png', 'jpg', 'jpeg', 'gif', 'svg', 'webp', 'ico', 'avif', 'bmp',
  'css', 'js', 'mjs', 'cjs', 'map', 'woff', 'woff2', 'ttf', 'eot',
  'mp3', 'mp4', 'webm', 'pdf', 'zip', 'gz',
]);

const STANDARD_EMAIL_RE = /\b[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,24}\b/g;

function isPlausibleEmail(candidate: string): boolean {
  const clean = candidate.trim().toLowerCase();
  if (!clean || clean.length > 120 || clean.length < 5) return false;
  const atIndex = clean.indexOf('@');
  if (atIndex <= 0 || atIndex === clean.length - 1) return false;
  const local = clean.slice(0, atIndex);
  const domain = clean.slice(atIndex + 1);
  if (!local || !domain || !domain.includes('.')) return false;
  if (local.startsWith('.') || local.endsWith('.') || local.includes('..')) return false;
  if (domain.startsWith('.') || domain.endsWith('.') || domain.includes('..')) return false;
  const tld = domain.split('.').pop() ?? '';
  if (!tld || tld.length < 2 || /^\d+$/.test(tld) || ASSET_EXTENSIONS.has(tld)) return false;
  return true;
}

function extractContextSnippet(text: string, index: number, matchLen: number): string {
  const start = Math.max(0, index - 40);
  const end = Math.min(text.length, index + matchLen + 45);
  const snippet = text.slice(start, end).replace(/\s+/g, ' ').trim();
  return `${start > 0 ? '…' : ''}${snippet}${end < text.length ? '…' : ''}`;
}

function extractReadableHtmlText(html: string): string {
  const spacedHtml = html
    .replace(/<(?:br|hr)\s*\/?>/gi, ' ')
    .replace(
      /<\/?(?:p|div|li|dt|dd|td|th|tr|section|article|header|footer|aside|nav|h[1-6]|blockquote|pre)\b[^>]*>/gi,
      (tag) => ` ${tag} `,
    );
  const $ = cheerio.load(spacedHtml);
  $('script, style, noscript, svg').remove();
  return $('body').text() || $.text();
}

interface RawPageEmailHit {
  email: string;
  source: 'mailto' | 'text' | 'obfuscated';
  context?: string;
}

function extractDetailedEmailsFromDom(
  $: cheerio.CheerioAPI,
  rawBodyText: string,
  includeObfuscated: boolean,
): RawPageEmailHit[] {
  const hits: RawPageEmailHit[] = [];

  $('a[href]').each((_, el) => {
    const href = $(el).attr('href')?.trim();
    if (!href || !href.toLowerCase().startsWith('mailto:')) return;
    const rawTarget = href.slice(7).split('?')[0];
    let decoded = rawTarget;
    try {
      decoded = decodeURIComponent(rawTarget);
    } catch {
      // keep raw target
    }
    const anchorText = $(el).text().replace(/\s+/g, ' ').trim();
    for (const part of decoded.split(/[;,]/)) {
      const candidate = part.trim().toLowerCase();
      if (isPlausibleEmail(candidate)) {
        hits.push({
          email: candidate,
          source: 'mailto',
          context: anchorText && anchorText.toLowerCase() !== candidate ? `Link text: ${anchorText.slice(0, 80)}` : 'mailto: link',
        });
      }
    }
  });

  const normalizedText = rawBodyText.replace(/\s+/g, ' ');
  for (const match of normalizedText.matchAll(STANDARD_EMAIL_RE)) {
    const candidate = match[0].toLowerCase();
    if (!isPlausibleEmail(candidate)) continue;
    hits.push({
      email: candidate,
      source: 'text',
      context: extractContextSnippet(normalizedText, match.index ?? 0, match[0].length),
    });
  }

  if (includeObfuscated) {
    const obfuscatedPatterns = [
      /\b([a-zA-Z0-9._%+-]+)\s*(?:\[at\]|\(at\)|\{at\}|<at>)\s*([a-zA-Z0-9.-]+)\s*(?:\[dot\]|\(dot\)|\{dot\}|<dot>)\s*([a-zA-Z]{2,12})\b/gi,
      /\b([a-zA-Z0-9._%+-]+)\s+at\s+([a-zA-Z0-9-]+(?:\s+dot\s+[a-zA-Z0-9-]+)*)\s+dot\s+([a-zA-Z]{2,12})\b/gi,
    ];
    for (const re of obfuscatedPatterns) {
      for (const match of normalizedText.matchAll(re)) {
        const local = match[1];
        const middle = match[2].replace(/\s+dot\s+/gi, '.');
        const tld = match[3];
        const candidate = `${local}@${middle}.${tld}`.toLowerCase();
        if (!isPlausibleEmail(candidate)) continue;
        hits.push({
          email: candidate,
          source: 'obfuscated',
          context: extractContextSnippet(normalizedText, match.index ?? 0, match[0].length),
        });
      }
    }
  }

  return hits;
}

function extractPatterns(text: string, customRegexStr?: string, mailtoEmails: string[] = []): PatternMatches {
  const textEmails = (text.match(STANDARD_EMAIL_RE) ?? [])
    .map((e) => e.toLowerCase())
    .filter(isPlausibleEmail);
  const emails = [...new Set([...mailtoEmails, ...textEmails])].slice(0, 40);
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

  const mailtoEmails: string[] = [];
  $('a[href]').each((_, el) => {
    const href = $(el).attr('href')?.trim();
    if (!href || !href.toLowerCase().startsWith('mailto:')) return;
    const rawTarget = href.slice(7).split('?')[0];
    let decoded = rawTarget;
    try {
      decoded = decodeURIComponent(rawTarget);
    } catch {
      // ignore malformed encoding
    }
    for (const part of decoded.split(/[;,]/)) {
      const candidate = part.trim().toLowerCase();
      if (isPlausibleEmail(candidate)) mailtoEmails.push(candidate);
    }
  });

  $('script, style, noscript, svg').remove();
  const rawBodyText = extractReadableHtmlText(html);
  const { cleanText, mlTokensPreview, wordCount, topKeywords } = cleanAndTokenize(rawBodyText);
  const linkTextForPatterns = links.map((l) => l.url).join('\n');
  const patterns = extractPatterns(`${rawBodyText}\n${linkTextForPatterns}`, customRegex, mailtoEmails);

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

const CONTACT_PATH_HINT_RE = /\/(contact|about|team|staff|people|support|help|press|media|legal|privacy|imprint|impressum|directory|connect)\b/i;

function isSameWebsiteHost(seedHost: string, candidateHost: string): boolean {
  const a = seedHost.toLowerCase().replace(/^www\./, '');
  const b = candidateHost.toLowerCase().replace(/^www\./, '');
  return a === b;
}

export async function runEmailCrawl(params: {
  seedUrl: string;
  maxDepth?: number;
  maxPages?: number;
  prioritizeContactPages?: boolean;
  includeObfuscated?: boolean;
}): Promise<EmailCrawlResponse> {
  const startedAt = Date.now();
  const parsedSeed = await assertSafePublicUrl(params.seedUrl);
  const maxDepth = Math.min(Math.max(params.maxDepth ?? 1, 0), 2);
  const maxPages = Math.min(Math.max(params.maxPages ?? 8, 1), 15);
  const prioritizeContactPages = params.prioritizeContactPages ?? true;
  const includeObfuscated = params.includeObfuscated ?? true;

  const visitedHashes = new Set<string>();
  const queuedHashes = new Set<string>([sha256(parsedSeed.toString())]);
  const queue: Array<{ url: string; depth: number; priority: number }> = [
    { url: parsedSeed.toString(), depth: 0, priority: 2 },
  ];

  const emailMap = new Map<
    string,
    {
      sources: Set<'mailto' | 'text' | 'obfuscated'>;
      foundOnUrls: Set<string>;
      occurrences: number;
      context?: string;
    }
  >();
  const pages: EmailPageSummary[] = [];

  while (queue.length > 0 && pages.length < maxPages) {
    if (prioritizeContactPages && queue.length > 1) {
      queue.sort((a, b) => a.depth - b.depth || b.priority - a.priority);
    }
    const current = queue.shift();
    if (!current) break;

    const currentHash = sha256(current.url);
    if (visitedHashes.has(currentHash)) continue;
    visitedHashes.add(currentHash);

    try {
      const checked = await assertSafePublicUrl(current.url);
      const { response, finalUrl, text } = await fetchWithRetry(checked.toString(), {
        timeoutMs: 10000,
        maxRetries: 1,
        userAgentMode: 'rotate',
      });

      const $ = cheerio.load(text);
      const title = $('title').first().text().trim() || $('h1').first().text().trim() || finalUrl;
      const baseParsed = new URL(finalUrl);

      // Extract internal HTML links before removing elements
      const discoveredLinks: Array<{ url: string; priority: number }> = [];
      if (current.depth < maxDepth) {
        $('a[href]').each((_, el) => {
          const rawHref = $(el).attr('href')?.trim();
          if (
            !rawHref ||
            rawHref.startsWith('#') ||
            rawHref.startsWith('javascript:') ||
            rawHref.toLowerCase().startsWith('mailto:')
          ) {
            return;
          }
          try {
            const abs = new URL(rawHref, baseParsed);
            if (abs.protocol !== 'http:' && abs.protocol !== 'https:') return;
            if (!isSameWebsiteHost(parsedSeed.hostname, abs.hostname)) return;
            abs.hash = '';
            const absStr = abs.toString();
            const linkHash = sha256(absStr);
            if (visitedHashes.has(linkHash) || queuedHashes.has(linkHash)) return;
            const anchorText = $(el).text().trim();
            const isContactHint =
              CONTACT_PATH_HINT_RE.test(abs.pathname) ||
              /\b(contact|about|team|support|press|legal|privacy)\b/i.test(anchorText);
            queuedHashes.add(linkHash);
            discoveredLinks.push({ url: absStr, priority: isContactHint ? 2 : 0 });
          } catch {
            // ignore malformed href
          }
        });
      }

      // Remove non-text noise and preserve block spacing before scanning body text
      const rawBodyText = extractReadableHtmlText(text);

      const pageHits = extractDetailedEmailsFromDom($, rawBodyText, includeObfuscated);
      const pageUniqueEmails = new Set<string>();

      for (const hit of pageHits) {
        pageUniqueEmails.add(hit.email);
        let entry = emailMap.get(hit.email);
        if (!entry) {
          entry = {
            sources: new Set(),
            foundOnUrls: new Set(),
            occurrences: 0,
            context: hit.context,
          };
          emailMap.set(hit.email, entry);
        }
        entry.sources.add(hit.source);
        entry.foundOnUrls.add(finalUrl);
        entry.occurrences += 1;
        if (!entry.context && hit.context) {
          entry.context = hit.context;
        }
      }

      pages.push({
        url: finalUrl,
        urlHash: sha256(finalUrl),
        title,
        status: response.status,
        depth: current.depth,
        emailCount: pageUniqueEmails.size,
        emails: [...pageUniqueEmails],
      });

      for (const link of discoveredLinks) {
        queue.push({ url: link.url, depth: current.depth + 1, priority: link.priority });
      }
    } catch (err) {
      pages.push({
        url: current.url,
        urlHash: currentHash,
        title: current.url,
        status: 0,
        depth: current.depth,
        emailCount: 0,
        emails: [],
        error: err instanceof Error ? err.message : 'Failed to fetch page',
      });
    }
  }

  const emails: EmailFinding[] = [...emailMap.entries()]
    .map(([email, info]) => ({
      email,
      emailHash: sha256(email),
      domain: email.split('@')[1] ?? '',
      sources: [...info.sources],
      foundOnUrls: [...info.foundOnUrls],
      occurrences: info.occurrences,
      context: info.context,
    }))
    .sort((a, b) => b.occurrences - a.occurrences || a.email.localeCompare(b.email));

  const mailtoCount = emails.filter((e) => e.sources.includes('mailto')).length;

  return {
    seedUrl: parsedSeed.toString(),
    targetHost: parsedSeed.hostname,
    maxDepth,
    maxPages,
    totalVisited: pages.length,
    totalEmails: emails.length,
    mailtoCount,
    durationMs: Date.now() - startedAt,
    emails,
    pages,
  };
}

function decodeBingRedirectUrl(rawUrl: string): string {
  if (!rawUrl.includes('bing.com/ck/a')) return rawUrl;
  try {
    const parsed = new URL(rawUrl);
    const encoded = parsed.searchParams.get('u');
    if (encoded && encoded.startsWith('a1')) {
      const b64 = encoded.slice(2).replace(/-/g, '+').replace(/_/g, '/');
      const padded = b64 + '='.repeat((4 - (b64.length % 4)) % 4);
      const decoded = Buffer.from(padded, 'base64').toString('utf8');
      if (decoded.startsWith('http://') || decoded.startsWith('https://')) {
        return decoded;
      }
    }
  } catch {
    // keep rawUrl
  }
  return rawUrl;
}

function isChallengeHtml(text: string): boolean {
  return /anomaly-modal|captcha-submit|verify you are human|unusual traffic|just a moment\.\.\.|challenge-platform/i.test(
    text.slice(0, 20000),
  );
}

function hitMatchesQueryRelevance(hit: { title: string; snippet: string; url: string }, rawQuery: string): boolean {
  const haystack = `${hit.title} ${hit.snippet} ${hit.url}`.toLowerCase();
  const clean = rawQuery.replace(/^"+|"+$/g, '').trim().toLowerCase();
  if (!clean) return true;
  if (clean.includes('@')) {
    const localPart = clean.slice(0, clean.lastIndexOf('@'));
    return haystack.includes(clean) || (localPart.length >= 4 && haystack.includes(localPart));
  }
  const tokens = clean.split(/[\s./_-]+/).filter((t) => t.length >= 3);
  if (tokens.length === 0) return true;
  return tokens.some((t) => haystack.includes(t));
}

async function searchDuckDuckGo(
  topic: string,
  limit: number,
  options?: { exact?: boolean; matchType?: SearchEngineHit['matchType'] },
): Promise<{ hits: SearchEngineHit[]; status: EngineStatus }> {
  const start = Date.now();
  const queryStr = options?.exact && !topic.startsWith('"') ? `"${topic}"` : topic;
  try {
    const url = `https://html.duckduckgo.com/html/?q=${encodeURIComponent(queryStr)}`;
    const { response, text } = await fetchWithRetry(url, { timeoutMs: 9000, maxRetries: 0 });
    if (response.status === 202 || isChallengeHtml(text)) {
      return {
        hits: [],
        status: {
          engine: 'duckduckgo',
          ok: false,
          count: 0,
          durationMs: Date.now() - start,
          note: `Blocked by DuckDuckGo bot challenge (HTTP ${response.status})`,
        },
      };
    }
    if (!response.ok) {
      return {
        hits: [],
        status: {
          engine: 'duckduckgo',
          ok: false,
          count: 0,
          durationMs: Date.now() - start,
          note: `HTTP ${response.status}`,
        },
      };
    }
    const $ = cheerio.load(text);
    const hits: SearchEngineHit[] = [];
    let filteredCount = 0;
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
      if (options?.exact && !hitMatchesQueryRelevance({ title, snippet, url: resolvedUrl }, topic)) {
        filteredCount += 1;
        return;
      }
      hits.push({
        url: resolvedUrl,
        urlHash: sha256(resolvedUrl),
        title,
        snippet,
        engine: 'duckduckgo',
        topic,
        matchType: options?.matchType,
      });
    });
    return {
      hits,
      status: {
        engine: 'duckduckgo',
        ok: true,
        count: hits.length,
        durationMs: Date.now() - start,
        note:
          hits.length === 0 && filteredCount > 0
            ? 'No exact matching results returned'
            : hits.length === 0
              ? 'No results found'
              : undefined,
      },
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

async function searchBing(
  topic: string,
  limit: number,
  options?: { exact?: boolean; matchType?: SearchEngineHit['matchType'] },
): Promise<{ hits: SearchEngineHit[]; status: EngineStatus }> {
  const start = Date.now();
  const queryStr = options?.exact && !topic.startsWith('"') ? `"${topic}"` : topic;
  try {
    const url = `https://www.bing.com/search?q=${encodeURIComponent(queryStr)}&count=${Math.max(limit, 8)}`;
    const { response, text } = await fetchWithRetry(url, { timeoutMs: 9000, maxRetries: 0 });
    if (!response.ok) {
      return {
        hits: [],
        status: {
          engine: 'bing',
          ok: false,
          count: 0,
          durationMs: Date.now() - start,
          note: `HTTP ${response.status}`,
        },
      };
    }
    const challengeDetected = isChallengeHtml(text);
    const $ = cheerio.load(text);
    const hits: SearchEngineHit[] = [];
    let filteredCount = 0;
    $('li.b_algo').each((_, el) => {
      if (hits.length >= limit) return;
      const linkEl = $(el).find('h2 a').first();
      const rawHref = linkEl.attr('href') ?? '';
      const href = decodeBingRedirectUrl(rawHref);
      if (!href.startsWith('http')) return;
      const title = linkEl.text().trim() || href;
      const snippet = $(el).find('.b_caption p').text().trim();
      if (options?.exact && !hitMatchesQueryRelevance({ title, snippet, url: href }, topic)) {
        filteredCount += 1;
        return;
      }
      hits.push({
        url: href,
        urlHash: sha256(href),
        title,
        snippet,
        engine: 'bing',
        topic,
        matchType: options?.matchType,
      });
    });

    if (hits.length === 0 && (challengeDetected || filteredCount > 0)) {
      return {
        hits: [],
        status: {
          engine: 'bing',
          ok: false,
          count: 0,
          durationMs: Date.now() - start,
          note: challengeDetected
            ? 'Bing returned a bot challenge from server IP'
            : `Filtered ${filteredCount} unrelated Bing results`,
        },
      };
    }

    return {
      hits,
      status: {
        engine: 'bing',
        ok: hits.length > 0 || !challengeDetected,
        count: hits.length,
        durationMs: Date.now() - start,
        note: hits.length === 0 ? 'No matching results found on Bing' : undefined,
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

async function searchHackerNews(
  topic: string,
  limit: number,
  options?: { exact?: boolean; matchType?: SearchEngineHit['matchType'] },
): Promise<{ hits: SearchEngineHit[]; status: EngineStatus }> {
  const start = Date.now();
  const queryStr = options?.exact && !topic.startsWith('"') ? `"${topic}"` : topic;
  try {
    const url = `https://hn.algolia.com/api/v1/search?query=${encodeURIComponent(queryStr)}&hitsPerPage=${limit}`;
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
      hits?: Array<{
        objectID?: string;
        title?: string;
        story_title?: string;
        url?: string;
        story_url?: string;
        comment_text?: string;
        author?: string;
        points?: number;
        num_comments?: number;
      }>;
    };
    const hits: SearchEngineHit[] = [];
    for (const item of parsed.hits ?? []) {
      const targetUrl =
        item.url ||
        item.story_url ||
        (item.objectID ? `https://news.ycombinator.com/item?id=${item.objectID}` : '');
      if (!targetUrl) continue;
      const title = item.title || item.story_title || (item.author ? `HN comment by ${item.author}` : targetUrl);
      const snippet = item.comment_text
        ? item.comment_text
            .replace(/<[^>]+>/g, ' ')
            .replace(/&#x27;/g, "'")
            .replace(/&quot;/g, '"')
            .replace(/&amp;/g, '&')
            .replace(/\s+/g, ' ')
            .trim()
            .slice(0, 180)
        : `Hacker News · ${item.points ?? 0} points · ${item.num_comments ?? 0} comments`;
      hits.push({
        url: targetUrl,
        urlHash: sha256(targetUrl),
        title,
        snippet,
        engine: 'hackernews',
        topic,
        matchType: options?.matchType,
      });
    }
    return {
      hits,
      status: {
        engine: 'hackernews',
        ok: true,
        count: hits.length,
        durationMs: Date.now() - start,
        note: hits.length === 0 ? 'No stories or comments matched' : undefined,
      },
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

async function searchWikipedia(
  topic: string,
  limit: number,
  options?: { exact?: boolean; matchType?: SearchEngineHit['matchType'] },
): Promise<{ hits: SearchEngineHit[]; status: EngineStatus }> {
  const start = Date.now();
  const queryStr = options?.exact && !topic.startsWith('"') ? `"${topic}"` : topic;
  try {
    const url = `https://en.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(queryStr)}&srlimit=${limit}&format=json`;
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
    const data = JSON.parse(text) as {
      query?: { search?: Array<{ title?: string; snippet?: string; pageid?: number }> };
    };
    const items = data.query?.search ?? [];
    const hits: SearchEngineHit[] = [];
    for (const item of items.slice(0, limit)) {
      if (!item.title) continue;
      const targetUrl = `https://en.wikipedia.org/wiki/${encodeURIComponent(item.title.replace(/ /g, '_'))}`;
      const snippet = (item.snippet ?? '')
        .replace(/<[^>]+>/g, '')
        .replace(/&quot;/g, '"')
        .replace(/&amp;/g, '&')
        .replace(/\s+/g, ' ')
        .trim();
      hits.push({
        url: targetUrl,
        urlHash: sha256(targetUrl),
        title: item.title,
        snippet: snippet || 'Wikipedia encyclopedia article',
        engine: 'wikipedia',
        topic,
        matchType: options?.matchType,
      });
    }
    return {
      hits,
      status: {
        engine: 'wikipedia',
        ok: true,
        count: hits.length,
        durationMs: Date.now() - start,
        note: hits.length === 0 ? 'No article text matched' : undefined,
      },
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

async function searchGitHub(
  topic: string,
  limit: number,
  options?: { exact?: boolean; handle?: string | null; matchType?: SearchEngineHit['matchType'] },
): Promise<{ hits: SearchEngineHit[]; status: EngineStatus }> {
  const start = Date.now();
  const hits: SearchEngineHit[] = [];
  const seenUrls = new Set<string>();
  const ghHeaders = {
    'User-Agent': 'HarvestStudio/1.0 (research-lookup)',
    Accept: 'application/vnd.github+json',
  };

  try {
    const queryStr = options?.exact && !topic.startsWith('"') ? `"${topic}"` : topic;
    const perType = Math.max(2, Math.min(limit, 5));

    const fetchJson = async (url: string) => {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 7000);
      try {
        const res = await fetch(url, { headers: ghHeaders, signal: controller.signal });
        if (!res.ok) return { ok: false, status: res.status, data: null };
        const data = await res.json();
        return { ok: true, status: res.status, data };
      } catch {
        return { ok: false, status: 0, data: null };
      } finally {
        clearTimeout(timer);
      }
    };

    const requests: Array<{ kind: 'users' | 'issues' | 'handle-users' | 'handle-repos'; promise: Promise<{ ok: boolean; status: number; data: unknown }> }> = [
      {
        kind: 'users',
        promise: fetchJson(`https://api.github.com/search/users?q=${encodeURIComponent(topic)}&per_page=${perType}`),
      },
      {
        kind: 'issues',
        promise: fetchJson(`https://api.github.com/search/issues?q=${encodeURIComponent(queryStr)}&per_page=${perType}`),
      },
    ];

    if (options?.handle) {
      requests.push({
        kind: 'handle-users',
        promise: fetchJson(`https://api.github.com/search/users?q=${encodeURIComponent(options.handle)}&per_page=3`),
      });
      requests.push({
        kind: 'handle-repos',
        promise: fetchJson(`https://api.github.com/search/repositories?q=${encodeURIComponent(options.handle)}&per_page=3`),
      });
    }

    const settled = await Promise.all(requests.map(async (r) => ({ kind: r.kind, res: await r.promise })));
    let anyOk = false;
    let rateLimited = false;

    for (const entry of settled) {
      if (entry.res.status === 403 || entry.res.status === 429) rateLimited = true;
      if (!entry.res.ok || !entry.res.data) continue;
      anyOk = true;
      const payload = entry.res.data as {
        items?: Array<{
          login?: string;
          html_url?: string;
          type?: string;
          title?: string;
          body?: string;
          full_name?: string;
          description?: string;
          repository_url?: string;
        }>;
      };
      for (const item of payload.items ?? []) {
        if (!item.html_url || seenUrls.has(item.html_url)) continue;
        seenUrls.add(item.html_url);
        const isHandle = entry.kind === 'handle-users' || entry.kind === 'handle-repos';
        if (entry.kind === 'users' || entry.kind === 'handle-users') {
          hits.push({
            url: item.html_url,
            urlHash: sha256(item.html_url),
            title: `GitHub user: ${item.login ?? item.html_url}`,
            snippet: isHandle
              ? `Public GitHub ${item.type ?? 'User'} matching handle "${options?.handle}"`
              : `Public GitHub ${item.type ?? 'User'} matching "${topic}"`,
            engine: 'github',
            topic: isHandle && options?.handle ? options.handle : topic,
            matchType: isHandle ? 'handle' : options?.matchType ?? 'exact',
          });
        } else if (entry.kind === 'handle-repos') {
          hits.push({
            url: item.html_url,
            urlHash: sha256(item.html_url),
            title: `Repo: ${item.full_name ?? item.html_url}`,
            snippet: item.description || `Public repository matching handle "${options?.handle}"`,
            engine: 'github',
            topic: options?.handle ?? topic,
            matchType: 'handle',
          });
        } else {
          const repoSlug = item.repository_url?.split('/').slice(-2).join('/') ?? 'GitHub';
          hits.push({
            url: item.html_url,
            urlHash: sha256(item.html_url),
            title: item.title || `${repoSlug} issue`,
            snippet: (item.body ?? `Public issue/PR in ${repoSlug}`).replace(/\s+/g, ' ').trim().slice(0, 180),
            engine: 'github',
            topic,
            matchType: options?.matchType ?? 'exact',
          });
        }
      }
    }

    if (!anyOk) {
      return {
        hits: [],
        status: {
          engine: 'github',
          ok: false,
          count: 0,
          durationMs: Date.now() - start,
          note: rateLimited ? 'GitHub public API rate limit reached' : 'GitHub search unavailable',
        },
      };
    }

    return {
      hits: hits.slice(0, Math.max(limit, 8)),
      status: {
        engine: 'github',
        ok: true,
        count: Math.min(hits.length, Math.max(limit, 8)),
        durationMs: Date.now() - start,
        note: hits.length === 0 ? 'No matching users, repos, or issues' : undefined,
      },
    };
  } catch (err) {
    return {
      hits: [],
      status: {
        engine: 'github',
        ok: false,
        count: 0,
        durationMs: Date.now() - start,
        note: err instanceof Error ? err.message : 'Request failed',
      },
    };
  }
}

async function searchStackExchange(
  topic: string,
  limit: number,
  options?: { exact?: boolean; matchType?: SearchEngineHit['matchType'] },
): Promise<{ hits: SearchEngineHit[]; status: EngineStatus }> {
  const start = Date.now();
  const queryStr = options?.exact && !topic.startsWith('"') ? `"${topic}"` : topic;
  try {
    const url = `https://api.stackexchange.com/2.3/search/excerpts?order=desc&sort=relevance&q=${encodeURIComponent(queryStr)}&site=stackoverflow&pagesize=${limit}`;
    const { response, text } = await fetchWithRetry(url, {
      timeoutMs: 8000,
      maxRetries: 0,
      userAgentOverride: 'HarvestStudio/1.0 (research-lookup)',
    });
    if (!response.ok) {
      return {
        hits: [],
        status: { engine: 'stackexchange', ok: false, count: 0, durationMs: Date.now() - start, note: `HTTP ${response.status}` },
      };
    }
    const parsed = JSON.parse(text) as {
      items?: Array<{ title?: string; excerpt?: string; question_id?: number; item_type?: string }>;
    };
    const hits: SearchEngineHit[] = [];
    for (const item of parsed.items ?? []) {
      if (!item.question_id) continue;
      const targetUrl = `https://stackoverflow.com/q/${item.question_id}`;
      const cleanExcerpt = (item.excerpt ?? '')
        .replace(/<[^>]+>/g, '')
        .replace(/&quot;/g, '"')
        .replace(/&amp;/g, '&')
        .replace(/&#39;/g, "'")
        .replace(/\s+/g, ' ')
        .trim();
      hits.push({
        url: targetUrl,
        urlHash: sha256(targetUrl),
        title: (item.title ?? targetUrl).replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/&#39;/g, "'"),
        snippet: cleanExcerpt || `Stack Overflow ${item.item_type ?? 'post'}`,
        engine: 'stackexchange',
        topic,
        matchType: options?.matchType,
      });
    }
    return {
      hits,
      status: {
        engine: 'stackexchange',
        ok: true,
        count: hits.length,
        durationMs: Date.now() - start,
        note: hits.length === 0 ? 'No Stack Overflow posts matched' : undefined,
      },
    };
  } catch (err) {
    return {
      hits: [],
      status: {
        engine: 'stackexchange',
        ok: false,
        count: 0,
        durationMs: Date.now() - start,
        note: err instanceof Error ? err.message : 'Request failed',
      },
    };
  }
}

async function searchWaybackTopics(
  topic: string,
  limit: number,
  options?: { exact?: boolean; matchType?: SearchEngineHit['matchType'] },
): Promise<{ hits: SearchEngineHit[]; status: EngineStatus }> {
  const start = Date.now();
  const queryStr = options?.exact && !topic.startsWith('"') ? `"${topic}"` : topic;
  try {
    const url = `https://archive.org/advancedsearch.php?q=${encodeURIComponent(queryStr)}&fl[]=identifier,title,description,date&rows=${limit}&page=1&output=json`;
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
        matchType: options?.matchType,
      });
    }
    return {
      hits,
      status: {
        engine: 'wayback',
        ok: true,
        count: hits.length,
        durationMs: Date.now() - start,
        note: hits.length === 0 ? 'No Internet Archive records matched' : undefined,
      },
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

async function searchGoogleViaWayback(
  topic: string,
  limit: number,
  options?: { exact?: boolean; matchType?: SearchEngineHit['matchType'] },
): Promise<{ hits: SearchEngineHit[]; status: EngineStatus }> {
  const start = Date.now();
  const cleanTopic = topic.replace(/^"+|"+$/g, '').trim();
  const googleUrl = `https://www.google.com/search?q=${encodeURIComponent(cleanTopic)}`;
  const cdxUrl = `https://web.archive.org/cdx/search/cdx?url=${encodeURIComponent(googleUrl)}&output=json&fl=timestamp,original,statuscode,mimetype&filter=statuscode:200&limit=${Math.min(limit, 8)}&collapse=digest`;
  const availUrl = `https://archive.org/wayback/available?url=${encodeURIComponent(googleUrl)}`;

  try {
    const fetchOpts = {
      timeoutMs: 9000,
      maxRetries: 0,
      userAgentOverride: 'HarvestStudio/1.0 (research-lookup)',
    };
    const [cdxResult, availResult] = await Promise.allSettled([
      fetchWithRetry(cdxUrl, fetchOpts),
      fetchWithRetry(availUrl, fetchOpts),
    ]);

    const hits: SearchEngineHit[] = [];
    const seenArchiveUrls = new Set<string>();
    const rawSnapshots: Array<{ timestamp: string; original: string; archiveUrl: string }> = [];

    if (cdxResult.status === 'fulfilled' && cdxResult.value.response.ok) {
      try {
        const rows = JSON.parse(cdxResult.value.text) as string[][];
        for (let i = rows.length - 1; i >= 1 && rawSnapshots.length < limit; i--) {
          const [timestamp, original] = rows[i];
          if (!timestamp || !original) continue;
          const archiveUrl = `https://web.archive.org/web/${timestamp}/${original}`;
          if (seenArchiveUrls.has(archiveUrl)) continue;
          seenArchiveUrls.add(archiveUrl);
          rawSnapshots.push({ timestamp, original, archiveUrl });
        }
      } catch {
        // ignore non-JSON CDX response and fall through to availability API
      }
    }

    if (rawSnapshots.length === 0 && availResult.status === 'fulfilled' && availResult.value.response.ok) {
      try {
        const availJson = JSON.parse(availResult.value.text) as {
          archived_snapshots?: { closest?: { available?: boolean; url?: string; timestamp?: string } };
        };
        const closest = availJson.archived_snapshots?.closest;
        if (closest?.available && closest.url && closest.timestamp) {
          const httpsUrl = closest.url.replace(/^http:\/\//, 'https://');
          if (!seenArchiveUrls.has(httpsUrl)) {
            seenArchiveUrls.add(httpsUrl);
            rawSnapshots.push({
              timestamp: closest.timestamp,
              original: googleUrl,
              archiveUrl: httpsUrl,
            });
          }
        }
      } catch {
        // ignore malformed availability response
      }
    }

    let extractedLinksCount = 0;
    let snapshotRateLimited = false;

    // Best-effort parse of the most recent archived Google SERP snapshot
    if (rawSnapshots.length > 0) {
      const latest = rawSnapshots[0];
      const rawHtmlUrl = `https://web.archive.org/web/${latest.timestamp}id_/${latest.original}`;
      try {
        const snapRes = await fetchWithRetry(rawHtmlUrl, {
          timeoutMs: 6000,
          maxRetries: 0,
          userAgentOverride: 'HarvestStudio/1.0 (research-lookup)',
        });
        if (snapRes.response.status === 429) {
          snapshotRateLimited = true;
        } else if (snapRes.response.ok && snapRes.text.length > 500) {
          const $ = cheerio.load(snapRes.text);
          const seenTargets = new Set<string>();
          $('a[href]').each((_, el) => {
            if (extractedLinksCount >= limit) return;
            let href = $(el).attr('href')?.trim() ?? '';
            if (href.startsWith('/url?q=')) {
              try {
                const parsed = new URL(href, 'https://www.google.com');
                href = parsed.searchParams.get('q') ?? '';
              } catch {
                return;
              }
            }
            if (!href.startsWith('http://') && !href.startsWith('https://')) return;
            if (/google\.com|webcache\.googleusercontent|youtube\.com\/redirect|archive\.org/i.test(href)) return;
            if (seenTargets.has(href)) return;
            const title = $(el).text().replace(/\s+/g, ' ').trim();
            if (title.length < 4) return;
            seenTargets.add(href);
            extractedLinksCount += 1;
            hits.push({
              url: href,
              urlHash: sha256(href),
              title: title.slice(0, 140),
              snippet: `Extracted from archived Google Search snapshot (${formatWaybackTimestamp(latest.timestamp)})`,
              engine: 'google-wayback',
              topic,
              matchType: options?.matchType,
            });
          });
        }
      } catch {
        snapshotRateLimited = true;
      }
    }

    for (const snap of rawSnapshots) {
      if (hits.length >= Math.max(limit, extractedLinksCount + 2)) break;
      hits.push({
        url: snap.archiveUrl,
        urlHash: sha256(snap.archiveUrl),
        title: `Google Search snapshot for "${cleanTopic}" (${formatWaybackTimestamp(snap.timestamp)})`,
        snippet: `Archived Google SERP in Wayback Machine · Captured ${formatWaybackTimestamp(snap.timestamp)}`,
        engine: 'google-wayback',
        topic,
        matchType: options?.matchType,
      });
    }

    if (hits.length === 0) {
      const bothFailed =
        (cdxResult.status === 'rejected' || !cdxResult.value.response.ok) &&
        (availResult.status === 'rejected' || !availResult.value.response.ok);
      return {
        hits: [],
        status: {
          engine: 'google-wayback',
          ok: !bothFailed,
          count: 0,
          durationMs: Date.now() - start,
          note: bothFailed
            ? 'Wayback Machine unavailable or rate-limited'
            : 'No archived Google Search snapshots found in Wayback Machine',
        },
      };
    }

    return {
      hits,
      status: {
        engine: 'google-wayback',
        ok: true,
        count: hits.length,
        durationMs: Date.now() - start,
        note:
          extractedLinksCount > 0
            ? `Parsed ${extractedLinksCount} links from archived Google SERP`
            : snapshotRateLimited
              ? 'Snapshot HTML rate-limited (HTTP 429); open archived link directly'
              : 'Returned archived Google Search snapshots',
      },
    };
  } catch (err) {
    return {
      hits: [],
      status: {
        engine: 'google-wayback',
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
  engines: SearchEngineId[];
  perEngineLimit?: number;
  exact?: boolean;
  handle?: string | null;
}): Promise<MultiSearchResponse> {
  const topics = params.topics
    .map((t) => t.trim())
    .filter((t) => t.length > 0)
    .slice(0, 5);
  const perEngineLimit = Math.min(Math.max(params.perEngineLimit ?? 6, 1), 15);
  const engines: SearchEngineId[] =
    params.engines.length > 0 ? params.engines : ['duckduckgo', 'wikipedia', 'hackernews', 'github'];

  const allHits: SearchEngineHit[] = [];
  const statusMap = new Map<EngineStatus['engine'], EngineStatus>();

  for (const topic of topics) {
    const tasks: Array<Promise<{ hits: SearchEngineHit[]; status: EngineStatus }>> = [];
    const matchType: SearchEngineHit['matchType'] = params.exact ? 'exact' : undefined;
    if (engines.includes('duckduckgo')) tasks.push(searchDuckDuckGo(topic, perEngineLimit, { exact: params.exact, matchType }));
    if (engines.includes('bing')) tasks.push(searchBing(topic, perEngineLimit, { exact: params.exact, matchType }));
    if (engines.includes('google-wayback')) tasks.push(searchGoogleViaWayback(topic, perEngineLimit, { exact: params.exact, matchType }));
    if (engines.includes('github')) tasks.push(searchGitHub(topic, perEngineLimit, { exact: params.exact, handle: params.handle, matchType }));
    if (engines.includes('hackernews')) {
      tasks.push(
        (async () => {
          const exactRes = await searchHackerNews(topic, perEngineLimit, { exact: params.exact, matchType });
          if (exactRes.hits.length === 0 && params.handle) {
            const handleRes = await searchHackerNews(params.handle, perEngineLimit, { exact: true, matchType: 'handle' });
            if (handleRes.hits.length > 0) return handleRes;
          }
          return exactRes;
        })(),
      );
    }
    if (engines.includes('stackexchange')) {
      tasks.push(
        (async () => {
          const exactRes = await searchStackExchange(topic, perEngineLimit, { exact: params.exact, matchType });
          if (exactRes.hits.length === 0 && params.handle) {
            const handleRes = await searchStackExchange(params.handle, perEngineLimit, { exact: true, matchType: 'handle' });
            if (handleRes.hits.length > 0) return handleRes;
          }
          return exactRes;
        })(),
      );
    }
    if (engines.includes('wikipedia')) tasks.push(searchWikipedia(topic, perEngineLimit, { exact: params.exact, matchType }));
    if (engines.includes('wayback')) tasks.push(searchWaybackTopics(topic, perEngineLimit, { exact: params.exact, matchType }));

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

const ROLE_LOCAL_PARTS = new Set([
  'admin', 'administrator', 'billing', 'careers', 'contact', 'feedback', 'hello',
  'help', 'hr', 'info', 'jobs', 'legal', 'mail', 'marketing', 'media', 'news',
  'no-reply', 'noreply', 'office', 'postmaster', 'press', 'privacy', 'sales',
  'security', 'service', 'support', 'team', 'webmaster',
]);

const DISPOSABLE_DOMAINS = new Set([
  '10minutemail.com', 'guerrillamail.com', 'maildrop.cc', 'mailinator.com',
  'sharklasers.com', 'temp-mail.org', 'tempmail.com', 'throwawaymail.com',
  'trashmail.com', 'yopmail.com',
]);

function inferMailProvider(mxRecords: DnsMxRecord[]): string | null {
  const joined = mxRecords.map((m) => m.exchange.toLowerCase()).join(' ');
  if (!joined) return null;
  if (joined.includes('google.com') || joined.includes('googlemail.com')) return 'Google Workspace';
  if (joined.includes('outlook.com') || joined.includes('protection.outlook.com')) return 'Microsoft 365';
  if (joined.includes('protonmail.ch') || joined.includes('proton.ch')) return 'Proton Mail';
  if (joined.includes('messagingengine.com')) return 'Fastmail';
  if (joined.includes('zoho.com') || joined.includes('zoho.eu')) return 'Zoho Mail';
  if (joined.includes('mx.cloudflare.net')) return 'Cloudflare Email Routing';
  if (joined.includes('amazonses.com')) return 'Amazon SES';
  if (joined.includes('mailgun.org')) return 'Mailgun';
  if (joined.includes('sendgrid.net')) return 'SendGrid';
  if (joined.includes('mimecast.com')) return 'Mimecast';
  if (joined.includes('pphosted.com')) return 'Proofpoint';
  if (joined.includes('yahoodns.net')) return 'Yahoo Mail';
  if (joined.includes('icloud.com')) return 'iCloud Mail';
  return mxRecords[0]?.exchange ?? null;
}

function withTimeout<T>(promise: Promise<T>, ms: number, fallback: T): Promise<T> {
  return Promise.race([
    promise,
    new Promise<T>((resolve) => setTimeout(() => resolve(fallback), ms)),
  ]);
}

async function lookupDnsForDomain(
  domain: string,
  localPart: string | null,
  validFormat: boolean,
): Promise<EmailDnsReport> {
  const isRoleAddress = localPart ? ROLE_LOCAL_PARTS.has(localPart.toLowerCase()) : false;
  const isDisposableDomain = DISPOSABLE_DOMAINS.has(domain.toLowerCase());

  let mxRecords: DnsMxRecord[] = [];
  let spfRecord: string | null = null;
  let dmarcRecord: string | null = null;
  let dnsError: string | undefined;

  try {
    const rawMx = await withTimeout(
      dns.resolveMx(domain).catch(() => [] as Array<{ exchange: string; priority: number }>),
      4500,
      [] as Array<{ exchange: string; priority: number }>,
    );
    mxRecords = rawMx
      .map((r) => ({ exchange: r.exchange.replace(/\.$/, ''), priority: r.priority }))
      .sort((a, b) => a.priority - b.priority);

    const [txtRoot, txtDmarc] = await Promise.all([
      withTimeout(dns.resolveTxt(domain).catch(() => [] as string[][]), 3500, [] as string[][]),
      withTimeout(dns.resolveTxt(`_dmarc.${domain}`).catch(() => [] as string[][]), 3500, [] as string[][]),
    ]);

    for (const chunks of txtRoot) {
      const joined = chunks.join('');
      if (joined.toLowerCase().startsWith('v=spf1')) {
        spfRecord = joined;
        break;
      }
    }
    for (const chunks of txtDmarc) {
      const joined = chunks.join('');
      if (joined.toLowerCase().startsWith('v=dmarc1')) {
        dmarcRecord = joined;
        break;
      }
    }
  } catch (err) {
    dnsError = err instanceof Error ? err.message : 'DNS lookup failed';
  }

  return {
    domain,
    validFormat,
    isRoleAddress,
    isDisposableDomain,
    hasMx: mxRecords.length > 0,
    mxRecords,
    spfRecord,
    dmarcRecord,
    mailProviderHint: inferMailProvider(mxRecords),
    dnsError,
  };
}

const WEBMAIL_DOMAINS = new Set([
  'gmail.com', 'googlemail.com', 'yahoo.com', 'ymail.com', 'outlook.com',
  'hotmail.com', 'live.com', 'msn.com', 'icloud.com', 'me.com', 'mac.com',
  'aol.com', 'proton.me', 'protonmail.com', 'pm.me', 'zoho.com', 'yandex.com',
  'gmx.com', 'mail.com', 'fastmail.com', 'hey.com',
]);

async function checkPublicProfiles(email: string): Promise<PublicProfileCheck[]> {
  const normalized = email.trim().toLowerCase();
  const shaHash = crypto.createHash('sha256').update(normalized).digest('hex');

  const checkGravatar = async (): Promise<PublicProfileCheck> => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    try {
      const res = await fetch(`https://en.gravatar.com/${shaHash}.json`, {
        headers: { 'User-Agent': 'HarvestStudio/1.0 (research-lookup)' },
        signal: controller.signal,
      });
      if (res.status === 404) {
        return { service: 'gravatar', found: false, statusNote: 'No public Gravatar profile' };
      }
      if (!res.ok) {
        return { service: 'gravatar', found: false, statusNote: `Unavailable (HTTP ${res.status})` };
      }
      const data = (await res.json()) as {
        entry?: Array<{ displayName?: string; preferredUsername?: string; profileUrl?: string; thumbnailUrl?: string; aboutMe?: string }>;
      };
      const entry = data.entry?.[0];
      if (!entry) {
        return { service: 'gravatar', found: false, statusNote: 'No public Gravatar profile' };
      }
      return {
        service: 'gravatar',
        found: true,
        statusNote: 'Public Gravatar profile found',
        displayName: entry.displayName || entry.preferredUsername,
        profileUrl: entry.profileUrl,
        avatarUrl: entry.thumbnailUrl,
        details: entry.aboutMe?.slice(0, 140),
      };
    } catch {
      return { service: 'gravatar', found: false, statusNote: 'Timed out checking Gravatar' };
    } finally {
      clearTimeout(timer);
    }
  };

  const checkOpenPgp = async (): Promise<PublicProfileCheck> => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    try {
      const url = `https://keyserver.ubuntu.com/pks/lookup?search=${encodeURIComponent(normalized)}&op=index&options=mr`;
      const res = await fetch(url, {
        headers: { 'User-Agent': 'HarvestStudio/1.0 (research-lookup)' },
        signal: controller.signal,
      });
      if (res.status === 404) {
        return { service: 'openpgp', found: false, statusNote: 'No public PGP keys on Ubuntu keyserver' };
      }
      if (!res.ok) {
        return { service: 'openpgp', found: false, statusNote: `Unavailable (HTTP ${res.status})` };
      }
      const text = await res.text();
      const pubLines = text.split(/\r?\n/).filter((line) => line.startsWith('pub:'));
      if (pubLines.length === 0) {
        return { service: 'openpgp', found: false, statusNote: 'No public PGP keys on Ubuntu keyserver' };
      }
      const firstKey = pubLines[0].split(':')[1] ?? '';
      return {
        service: 'openpgp',
        found: true,
        statusNote: `${pubLines.length} public PGP ${pubLines.length === 1 ? 'key' : 'keys'} found`,
        profileUrl: `https://keyserver.ubuntu.com/pks/lookup?search=${encodeURIComponent(normalized)}&op=index`,
        details: firstKey ? `Primary fingerprint: ${firstKey.slice(0, 20)}…` : undefined,
      };
    } catch {
      return { service: 'openpgp', found: false, statusNote: 'Timed out checking keyserver' };
    } finally {
      clearTimeout(timer);
    }
  };

  return Promise.all([checkGravatar(), checkOpenPgp()]);
}

async function checkBreachExposures(email: string): Promise<EmailBreachExposure[]> {
  const normalized = email.trim().toLowerCase();

  const checkXposedOrNot = async (): Promise<EmailBreachExposure> => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 7000);
    try {
      const res = await fetch(
        `https://api.xposedornot.com/v1/check-email/${encodeURIComponent(normalized)}`,
        {
          headers: { 'User-Agent': 'HarvestStudio/1.0 (research-lookup)' },
          signal: controller.signal,
        },
      );
      if (res.status === 404) {
        return {
          provider: 'xposedornot',
          found: false,
          count: 0,
          sources: [],
          fields: [],
          statusNote: 'No known breaches found in XposedOrNot',
        };
      }
      if (!res.ok) {
        return {
          provider: 'xposedornot',
          found: false,
          count: 0,
          sources: [],
          fields: [],
          statusNote: `Unavailable (HTTP ${res.status})`,
        };
      }
      const data = (await res.json()) as {
        Error?: string;
        breaches?: string[][] | string[];
      };
      if (data.Error || !data.breaches) {
        return {
          provider: 'xposedornot',
          found: false,
          count: 0,
          sources: [],
          fields: [],
          statusNote: 'No known breaches found in XposedOrNot',
        };
      }
      const flat = (Array.isArray(data.breaches[0]) ? data.breaches[0] : data.breaches) as string[];
      const sources = flat.filter((n): n is string => typeof n === 'string' && n.length > 0).map((name) => ({ name }));
      return {
        provider: 'xposedornot',
        found: sources.length > 0,
        count: sources.length,
        sources: sources.slice(0, 100),
        fields: [],
        statusNote:
          sources.length > 0
            ? `Found in ${sources.length} public ${sources.length === 1 ? 'breach' : 'breaches'}`
            : 'No known breaches found in XposedOrNot',
      };
    } catch {
      return {
        provider: 'xposedornot',
        found: false,
        count: 0,
        sources: [],
        fields: [],
        statusNote: 'Timed out checking XposedOrNot',
      };
    } finally {
      clearTimeout(timer);
    }
  };

  const checkLeakCheck = async (): Promise<EmailBreachExposure> => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 7000);
    try {
      const res = await fetch(
        `https://leakcheck.io/api/public?check=${encodeURIComponent(normalized)}`,
        {
          headers: { 'User-Agent': 'HarvestStudio/1.0 (research-lookup)' },
          signal: controller.signal,
        },
      );
      if (res.status === 404) {
        return {
          provider: 'leakcheck',
          found: false,
          count: 0,
          sources: [],
          fields: [],
          statusNote: 'No known exposures found in LeakCheck',
        };
      }
      if (!res.ok) {
        return {
          provider: 'leakcheck',
          found: false,
          count: 0,
          sources: [],
          fields: [],
          statusNote: `Unavailable (HTTP ${res.status})`,
        };
      }
      const data = (await res.json()) as {
        success?: boolean;
        found?: number;
        fields?: string[];
        sources?: Array<{ name?: string; date?: string }>;
        error?: string;
      };
      if (!data.success || !data.found) {
        return {
          provider: 'leakcheck',
          found: false,
          count: 0,
          sources: [],
          fields: [],
          statusNote: 'No known exposures found in LeakCheck',
        };
      }
      const sources = (data.sources ?? [])
        .filter((s): s is { name: string; date?: string } => Boolean(s?.name))
        .slice(0, 100);
      const fields = Array.isArray(data.fields) ? data.fields.filter((f): f is string => typeof f === 'string') : [];
      return {
        provider: 'leakcheck',
        found: true,
        count: data.found,
        sources,
        fields,
        statusNote: `Found ${data.found} public exposure ${data.found === 1 ? 'record' : 'records'}`,
      };
    } catch {
      return {
        provider: 'leakcheck',
        found: false,
        count: 0,
        sources: [],
        fields: [],
        statusNote: 'Timed out checking LeakCheck',
      };
    } finally {
      clearTimeout(timer);
    }
  };

  return Promise.all([checkXposedOrNot(), checkLeakCheck()]);
}

export async function runEmailLookup(params: {
  query: string;
  sources?: {
    dns?: boolean;
    site?: boolean;
    search?: boolean;
    wayback?: boolean;
  };
  engines?: SearchEngineId[];
}): Promise<EmailLookupResponse> {
  const startedAt = Date.now();
  const rawQuery = params.query.trim();
  if (!rawQuery) {
    throw new Error('An email address or domain is required');
  }

  let queryType: 'email' | 'domain' = 'domain';
  let localPart: string | null = null;
  let validFormat = true;
  let domain = '';

  if (rawQuery.includes('@') && !rawQuery.startsWith('http://') && !rawQuery.startsWith('https://')) {
    queryType = 'email';
    const atIdx = rawQuery.lastIndexOf('@');
    localPart = rawQuery.slice(0, atIdx).trim();
    domain = rawQuery.slice(atIdx + 1).trim().toLowerCase();
    validFormat = isPlausibleEmail(rawQuery);
    if (!domain || !domain.includes('.')) {
      throw new Error('Enter a valid email address (e.g. name@example.com)');
    }
  } else {
    const parsed = await assertSafePublicUrl(rawQuery);
    domain = parsed.hostname.toLowerCase();
  }

  const normalizedDomain = domain.replace(/^www\./, '');
  const isWebmailProvider = queryType === 'email' && WEBMAIL_DOMAINS.has(normalizedDomain);
  const handleQueried =
    queryType === 'email' &&
    localPart &&
    localPart.length >= 4 &&
    !ROLE_LOCAL_PARTS.has(localPart.toLowerCase())
      ? localPart
      : null;

  // Validate domain against SSRF / private IP rules
  const safeSiteUrl = (await assertSafePublicUrl(`https://${domain}`)).toString();

  const useDns = params.sources?.dns ?? true;
  const useSite = params.sources?.site ?? true;
  const useSearch = params.sources?.search ?? true;
  const useWayback = params.sources?.wayback ?? true;

  const siteSkippedReason =
    useSite && isWebmailProvider
      ? `Skipped crawling ${domain} because it is a public webmail provider (its homepage only shows a login screen).`
      : null;
  const waybackSkippedReason =
    useWayback && isWebmailProvider
      ? `Skipped Wayback snapshots for ${domain} because it is a public webmail provider.`
      : null;

  const engines: SearchEngineId[] =
    Array.isArray(params.engines) && params.engines.length > 0
      ? params.engines
      : ['duckduckgo', 'bing', 'google-wayback', 'github', 'hackernews', 'stackexchange', 'wikipedia', 'wayback'];

  const [dnsReport, siteResult, searchResult, waybackResult, publicProfiles, breachChecks] = await Promise.all([
    useDns ? lookupDnsForDomain(domain, localPart, validFormat) : Promise.resolve(null),
    useSite && !isWebmailProvider
      ? runEmailCrawl({
          seedUrl: safeSiteUrl,
          maxDepth: 1,
          maxPages: 4,
          prioritizeContactPages: true,
          includeObfuscated: true,
        }).catch(() => null)
      : Promise.resolve(null),
    useSearch
      ? runMultiEngineSearch({
          topics: [rawQuery],
          engines,
          perEngineLimit: 6,
          exact: queryType === 'email',
          handle: handleQueried,
        }).catch(() => null)
      : Promise.resolve(null),
    useWayback && !isWebmailProvider
      ? runWaybackSearch(safeSiteUrl, 8).catch(() => null)
      : Promise.resolve(null),
    queryType === 'email' ? checkPublicProfiles(rawQuery) : Promise.resolve([] as PublicProfileCheck[]),
    queryType === 'email' ? checkBreachExposures(rawQuery) : Promise.resolve([] as EmailBreachExposure[]),
  ]);

  return {
    query: rawQuery,
    queryType,
    domain,
    isWebmailProvider,
    handleQueried,
    durationMs: Date.now() - startedAt,
    dns: dnsReport,
    domainSiteEmails: siteResult?.emails ?? [],
    domainPagesVisited: siteResult?.totalVisited ?? 0,
    siteSkippedReason,
    waybackSkippedReason,
    publicProfiles,
    breachChecks,
    searchHits: searchResult?.results ?? [],
    engineStatuses: searchResult?.engineStatuses ?? [],
    wayback: waybackResult,
  };
}
