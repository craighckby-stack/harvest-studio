export interface ScrapedLink {
  url: string;
  text: string;
  sha256: string;
  internal: boolean;
}

export interface PatternMatches {
  emails: string[];
  financial: string[];
  btcAddresses: string[];
  govDomains: string[];
  custom: string[];
}

export interface CrawledPageResult {
  url: string;
  finalUrl: string;
  urlHash: string;
  contentHash: string;
  status: number;
  durationMs: number;
  depth: number;
  title: string;
  description: string;
  userAgentUsed: string;
  headers: Record<string, string>;
  headings: string[];
  cleanText: string;
  mlTokensPreview: string;
  wordCount: number;
  topKeywords: Array<{ word: string; count: number }>;
  selectorMatches: string[];
  links: ScrapedLink[];
  patterns: PatternMatches;
  error?: string;
}

export interface CrawlJobResponse {
  seedUrl: string;
  maxDepth: number;
  maxPages: number;
  totalVisited: number;
  totalUniqueLinks: number;
  durationMs: number;
  pages: CrawledPageResult[];
}

export interface SearchEngineHit {
  url: string;
  urlHash: string;
  title: string;
  snippet: string;
  engine: 'duckduckgo' | 'bing' | 'wayback' | 'wikipedia' | 'hackernews';
  topic: string;
}

export interface EngineStatus {
  engine: 'duckduckgo' | 'bing' | 'wayback' | 'wikipedia' | 'hackernews';
  ok: boolean;
  count: number;
  durationMs: number;
  note?: string;
}

export interface MultiSearchResponse {
  topics: string[];
  totalUniqueUrls: number;
  engineStatuses: EngineStatus[];
  results: SearchEngineHit[];
}

export interface RobotsFinding {
  type: string;
  severity: 'info' | 'warning' | 'high';
  description: string;
}

export interface SitemapUrlEntry {
  loc: string;
  urlHash: string;
  lastmod?: string;
  priority?: string;
  sourceSitemap: string;
}

export interface SiteAuditResponse {
  baseUrl: string;
  robotsUrl: string;
  robotsStatus: number;
  robotsContent: string | null;
  responseHeaders: Record<string, string>;
  crawlDelay: string | null;
  disallowedPaths: string[];
  allowedPaths: string[];
  sitemapsFound: string[];
  findings: RobotsFinding[];
  sitemapUrls: SitemapUrlEntry[];
  sitemapErrors: string[];
}

export interface WaybackSnapshot {
  timestamp: string;
  formattedDate: string;
  original: string;
  mimetype: string;
  statuscode: string;
  digest: string;
  length: number;
  archiveUrl: string;
}

export interface WaybackSearchResponse {
  queryUrl: string;
  closestAvailable: {
    available: boolean;
    url?: string;
    timestamp?: string;
  };
  snapshots: WaybackSnapshot[];
  error?: string;
}

export interface CollectedDatasetItem {
  id: string;
  url: string;
  urlHash: string;
  sourceModule: 'crawler' | 'multi-search' | 'site-audit' | 'wayback';
  title: string;
  summary: string;
  collectedAt: string;
  meta: string;
}
