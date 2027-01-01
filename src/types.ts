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

export type SearchEngineId =
  | 'duckduckgo'
  | 'bing'
  | 'google-wayback'
  | 'wayback'
  | 'wikipedia'
  | 'hackernews'
  | 'github'
  | 'stackexchange';

export interface SearchEngineHit {
  url: string;
  urlHash: string;
  title: string;
  snippet: string;
  engine: SearchEngineId;
  topic: string;
  matchType?: 'exact' | 'handle' | 'domain';
}

export interface EngineStatus {
  engine: SearchEngineId;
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

export interface EmailFinding {
  email: string;
  emailHash: string;
  domain: string;
  sources: Array<'mailto' | 'text' | 'obfuscated'>;
  foundOnUrls: string[];
  occurrences: number;
  context?: string;
}

export interface EmailPageSummary {
  url: string;
  urlHash: string;
  title: string;
  status: number;
  depth: number;
  emailCount: number;
  emails: string[];
  error?: string;
}

export interface EmailCrawlResponse {
  seedUrl: string;
  targetHost: string;
  maxDepth: number;
  maxPages: number;
  totalVisited: number;
  totalEmails: number;
  mailtoCount: number;
  durationMs: number;
  emails: EmailFinding[];
  pages: EmailPageSummary[];
}

export interface DnsMxRecord {
  exchange: string;
  priority: number;
}

export interface EmailDnsReport {
  domain: string;
  validFormat: boolean;
  isRoleAddress: boolean;
  isDisposableDomain: boolean;
  hasMx: boolean;
  mxRecords: DnsMxRecord[];
  spfRecord: string | null;
  dmarcRecord: string | null;
  mailProviderHint: string | null;
  dnsError?: string;
}

export interface PublicProfileCheck {
  service: 'gravatar' | 'openpgp';
  found: boolean;
  statusNote: string;
  profileUrl?: string;
  displayName?: string;
  avatarUrl?: string;
  details?: string;
}

export interface EmailBreachExposure {
  provider: 'xposedornot' | 'leakcheck';
  found: boolean;
  count: number;
  sources: Array<{ name: string; date?: string }>;
  fields: string[];
  statusNote: string;
}

export interface EmailLookupResponse {
  query: string;
  queryType: 'email' | 'domain';
  domain: string;
  isWebmailProvider: boolean;
  handleQueried: string | null;
  durationMs: number;
  dns: EmailDnsReport | null;
  domainSiteEmails: EmailFinding[];
  domainPagesVisited: number;
  siteSkippedReason: string | null;
  waybackSkippedReason: string | null;
  publicProfiles: PublicProfileCheck[];
  breachChecks: EmailBreachExposure[];
  searchHits: SearchEngineHit[];
  engineStatuses: EngineStatus[];
  wayback: WaybackSearchResponse | null;
}

export interface CollectedDatasetItem {
  id: string;
  url: string;
  urlHash: string;
  sourceModule: 'crawler' | 'multi-search' | 'site-audit' | 'wayback' | 'email-crawler' | 'email-lookup';
  title: string;
  summary: string;
  collectedAt: string;
  meta: string;
}
