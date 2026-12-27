import React, { useEffect, useState } from 'react';
import {
  ArrowUpRight,
  BookmarkPlus,
  Check,
  Copy,
  ExternalLink,
  Globe,
  Play,
  SlidersHorizontal,
} from 'lucide-react';
import type { CollectedDatasetItem, CrawlJobResponse, CrawledPageResult } from '../types.ts';

interface CrawlerViewProps {
  crawlRequest: { url: string; seq: number } | null;
  onSaveItems: (items: Omit<CollectedDatasetItem, 'id' | 'collectedAt'>[]) => void;
}

type InspectorTab = 'text' | 'links' | 'patterns' | 'selectors' | 'headers' | 'json';

const CRAWL_RECIPES = [
  {
    title: 'Python Standard Library Docs',
    url: 'https://docs.python.org/3/library/urllib.html',
    detail: 'Deep link extraction and technical keyword tokenization',
    depth: 1,
    selector: 'h1, h2, dt.sig',
  },
  {
    title: 'Hacker News Frontpage',
    url: 'https://news.ycombinator.com',
    detail: 'Story link harvesting with outbound URL deduplication',
    depth: 0,
    selector: '.titleline > a',
  },
  {
    title: 'IANA Example Domain',
    url: 'https://example.com',
    detail: 'Baseline single-page fetch, headers, and SHA-256 checksum',
    depth: 0,
    selector: 'h1, p',
  },
];

export const CrawlerView: React.FC<CrawlerViewProps> = ({ crawlRequest, onSaveItems }) => {
  const [seedUrl, setSeedUrl] = useState<string>('https://example.com');
  const [maxDepth, setMaxDepth] = useState<number>(0);
  const [maxPages, setMaxPages] = useState<number>(5);
  const [sameDomainOnly, setSameDomainOnly] = useState<boolean>(true);
  const [userAgentMode, setUserAgentMode] = useState<'rotate' | 'desktop' | 'mobile'>('rotate');
  const [showAdvanced, setShowAdvanced] = useState<boolean>(false);
  const [cssSelector, setCssSelector] = useState<string>('');
  const [customRegex, setCustomRegex] = useState<string>('');

  const [loading, setLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<CrawlJobResponse | null>(null);
  const [selectedIndex, setSelectedIndex] = useState<number>(0);
  const [tab, setTab] = useState<InspectorTab>('text');
  const [copiedText, setCopiedText] = useState<boolean>(false);
  const [copiedJson, setCopiedJson] = useState<boolean>(false);

  const executeCrawl = async (
    targetUrl: string,
    overrides?: { depth?: number; selector?: string },
  ) => {
    const trimmed = targetUrl.trim();
    if (!trimmed) return;
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/scrape/crawl', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          seedUrl: trimmed,
          maxDepth: overrides?.depth ?? maxDepth,
          maxPages,
          sameDomainOnly,
          userAgentMode,
          cssSelector: (overrides?.selector ?? cssSelector).trim() || undefined,
          customRegex: customRegex.trim() || undefined,
        }),
      });
      const json = (await res.json()) as CrawlJobResponse & { error?: string };
      if (!res.ok) {
        throw new Error(json.error || `Request failed (${res.status})`);
      }
      setResult(json);
      setSelectedIndex(0);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Crawl failed');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (crawlRequest?.url) {
      setSeedUrl(crawlRequest.url);
      void executeCrawl(crawlRequest.url);
    }
  }, [crawlRequest]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void executeCrawl(seedUrl);
  };

  const activePage: CrawledPageResult | null =
    result && result.pages[selectedIndex] ? result.pages[selectedIndex] : null;

  const savePageToDataset = (page: CrawledPageResult) => {
    onSaveItems([
      {
        url: page.finalUrl,
        urlHash: page.urlHash,
        sourceModule: 'crawler',
        title: page.title,
        summary: page.description || page.cleanText.slice(0, 180),
        meta: `${page.wordCount} words · HTTP ${page.status}`,
      },
    ]);
  };

  const saveAllLinksToDataset = (page: CrawledPageResult) => {
    const items = page.links.slice(0, 100).map((link) => ({
      url: link.url,
      urlHash: link.sha256,
      sourceModule: 'crawler' as const,
      title: link.text || link.url,
      summary: `Extracted from ${page.finalUrl}`,
      meta: link.internal ? 'Internal link' : 'External link',
    }));
    onSaveItems(items);
  };

  const copyCleanText = async () => {
    if (!activePage?.cleanText) return;
    await navigator.clipboard.writeText(activePage.cleanText);
    setCopiedText(true);
    setTimeout(() => setCopiedText(false), 1500);
  };

  const copyPageJson = async () => {
    if (!activePage) return;
    await navigator.clipboard.writeText(JSON.stringify(activePage, null, 2));
    setCopiedJson(true);
    setTimeout(() => setCopiedJson(false), 1500);
  };

  return (
    <div className="space-y-6">
      <div className="max-w-2xl">
        <h1 className="text-2xl font-semibold tracking-tight text-zinc-950">
          URL Crawler & Content Extractor
        </h1>
        <p className="mt-1.5 text-sm leading-relaxed text-zinc-600">
          Fetch pages with rotating user agents, crawl links recursively, deduplicate via SHA-256, and inspect clean text, CSS selectors, regex patterns, and structured JSON.
        </p>
      </div>

      {/* Configuration Surface */}
      <form
        onSubmit={handleSubmit}
        className="rounded-xl border border-zinc-200/90 bg-white p-5 shadow-[0_1px_2px_rgba(0,0,0,0.03)] space-y-4"
      >
        <div className="flex flex-col gap-3 lg:flex-row lg:items-end">
          <div className="flex-1">
            <label htmlFor="crawl-url" className="mb-1.5 block text-xs font-medium text-zinc-700">
              Target URL
            </label>
            <div className="relative">
              <Globe className="pointer-events-none absolute top-2.5 left-3 h-4 w-4 text-zinc-400" />
              <input
                id="crawl-url"
                type="text"
                value={seedUrl}
                onChange={(e) => setSeedUrl(e.target.value)}
                placeholder="https://example.com"
                className="w-full rounded-lg border border-zinc-300 bg-white py-2 pr-3 pl-9 font-mono text-sm text-zinc-900 placeholder-zinc-400 transition-colors focus:border-blue-600 focus:outline-none"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:flex lg:items-end">
            <div>
              <label htmlFor="crawl-depth" className="mb-1.5 block text-xs font-medium text-zinc-700">
                Crawl Depth
              </label>
              <select
                id="crawl-depth"
                value={maxDepth}
                onChange={(e) => setMaxDepth(Number(e.target.value))}
                className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 focus:border-blue-600 focus:outline-none"
              >
                <option value={0}>0 · Single Page</option>
                <option value={1}>1 · Follow Links</option>
                <option value={2}>2 · Deep Dive</option>
              </select>
            </div>

            <div>
              <label htmlFor="crawl-max-pages" className="mb-1.5 block text-xs font-medium text-zinc-700">
                Max Pages
              </label>
              <input
                id="crawl-max-pages"
                type="number"
                min={1}
                max={15}
                value={maxPages}
                onChange={(e) => setMaxPages(Math.max(1, Math.min(15, Number(e.target.value) || 1)))}
                className="w-full sm:w-24 rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 tabular-nums focus:border-blue-600 focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="ua-mode" className="mb-1.5 block text-xs font-medium text-zinc-700">
                User-Agent
              </label>
              <select
                id="ua-mode"
                value={userAgentMode}
                onChange={(e) => setUserAgentMode(e.target.value as 'rotate' | 'desktop' | 'mobile')}
                className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 focus:border-blue-600 focus:outline-none"
              >
                <option value="rotate">Rotate Pool</option>
                <option value="desktop">Desktop Chrome</option>
                <option value="mobile">Mobile Android</option>
              </select>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setShowAdvanced((v) => !v)}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-3.5 py-2 text-sm font-medium transition-colors whitespace-nowrap shrink-0 ${
                showAdvanced
                  ? 'border-blue-200 bg-blue-50 text-blue-700'
                  : 'border-zinc-300 bg-white text-zinc-700 hover:bg-zinc-50'
              }`}
            >
              <SlidersHorizontal className="h-4 w-4" />
              Rules
            </button>
            <button
              type="submit"
              disabled={loading}
              className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-5 py-2 text-sm font-medium text-white transition-colors hover:bg-blue-700 disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <Play className="h-4 w-4" />
              {loading ? 'Crawling…' : 'Run Crawl'}
            </button>
          </div>
        </div>

        {showAdvanced && (
          <div className="grid grid-cols-1 gap-4 border-t border-zinc-100 pt-4 md:grid-cols-3">
            <div>
              <label htmlFor="css-selector" className="mb-1 block text-xs font-medium text-zinc-700">
                CSS Selector (optional)
              </label>
              <input
                id="css-selector"
                type="text"
                value={cssSelector}
                onChange={(e) => setCssSelector(e.target.value)}
                placeholder="article h2, .price, table td"
                className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-1.5 font-mono text-xs text-zinc-900 placeholder-zinc-400 focus:border-blue-600 focus:outline-none"
              />
            </div>
            <div>
              <label htmlFor="custom-regex" className="mb-1 block text-xs font-medium text-zinc-700">
                Custom Regex Pattern (optional)
              </label>
              <input
                id="custom-regex"
                type="text"
                value={customRegex}
                onChange={(e) => setCustomRegex(e.target.value)}
                placeholder="v\d+\.\d+\.\d+"
                className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-1.5 font-mono text-xs text-zinc-900 placeholder-zinc-400 focus:border-blue-600 focus:outline-none"
              />
            </div>
            <div className="flex items-end pb-1.5">
              <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-zinc-700">
                <input
                  type="checkbox"
                  checked={sameDomainOnly}
                  onChange={(e) => setSameDomainOnly(e.target.checked)}
                  className="h-4 w-4 rounded border-zinc-300 text-blue-600"
                />
                Restrict recursive crawl to same domain
              </label>
            </div>
          </div>
        )}
      </form>

      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {error}
        </div>
      )}

      {loading && (
        <div className="rounded-xl border border-zinc-200 bg-white p-8">
          <div className="space-y-3 animate-pulse">
            <div className="h-4 w-48 rounded bg-zinc-200" />
            <div className="h-3 w-full rounded bg-zinc-100" />
            <div className="h-3 w-5/6 rounded bg-zinc-100" />
          </div>
        </div>
      )}

      {!loading && !result && !error && (
        <div className="space-y-3">
          <div className="text-xs font-medium text-zinc-500">Quick-start crawl recipes</div>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            {CRAWL_RECIPES.map((recipe) => (
              <button
                key={recipe.url}
                type="button"
                onClick={() => {
                  setSeedUrl(recipe.url);
                  setMaxDepth(recipe.depth);
                  setCssSelector(recipe.selector);
                  setShowAdvanced(true);
                  void executeCrawl(recipe.url, { depth: recipe.depth, selector: recipe.selector });
                }}
                className="group flex flex-col justify-between rounded-xl border border-zinc-200/90 bg-white p-5 text-left transition-colors hover:border-zinc-300 hover:bg-zinc-50/60"
              >
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-semibold text-zinc-900">{recipe.title}</span>
                    <ArrowUpRight className="h-4 w-4 text-zinc-400 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-blue-600" />
                  </div>
                  <p className="mt-1.5 text-xs leading-relaxed text-zinc-600">{recipe.detail}</p>
                </div>
                <div className="mt-4 flex items-center gap-2 font-mono text-[11px] text-zinc-500">
                  <span>Depth {recipe.depth}</span>
                  <span aria-hidden="true">·</span>
                  <span className="truncate">{recipe.selector}</span>
                </div>
              </button>
            ))}
          </div>
        </div>
      )}

      {!loading && result && (
        <div className="space-y-5">
          {/* Segmented KPI Strip */}
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="grid flex-1 grid-cols-2 divide-y divide-zinc-200 overflow-hidden rounded-xl border border-zinc-200/90 bg-white sm:grid-cols-4 sm:divide-x sm:divide-y-0">
              <div className="px-4 py-3">
                <div className="text-[11px] font-medium text-zinc-500">Pages Visited</div>
                <div className="mt-0.5 text-lg font-semibold text-zinc-950 tabular-nums">
                  {result.totalVisited}
                </div>
              </div>
              <div className="px-4 py-3">
                <div className="text-[11px] font-medium text-zinc-500">Unique Links</div>
                <div className="mt-0.5 text-lg font-semibold text-zinc-950 tabular-nums">
                  {result.totalUniqueLinks}
                </div>
              </div>
              <div className="px-4 py-3">
                <div className="text-[11px] font-medium text-zinc-500">Crawl Depth</div>
                <div className="mt-0.5 text-lg font-semibold text-zinc-950 tabular-nums">
                  {result.maxDepth}
                </div>
              </div>
              <div className="px-4 py-3">
                <div className="text-[11px] font-medium text-zinc-500">Total Latency</div>
                <div className="mt-0.5 font-mono text-lg font-semibold text-zinc-950 tabular-nums">
                  {result.durationMs} ms
                </div>
              </div>
            </div>

            {activePage && (
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => savePageToDataset(activePage)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 bg-white px-3.5 py-2 text-xs font-medium text-zinc-700 hover:bg-zinc-50 whitespace-nowrap"
                >
                  <BookmarkPlus className="h-3.5 w-3.5 text-blue-600" />
                  Save Page
                </button>
                <button
                  type="button"
                  onClick={() => saveAllLinksToDataset(activePage)}
                  disabled={activePage.links.length === 0}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 bg-white px-3.5 py-2 text-xs font-medium text-zinc-700 hover:bg-zinc-50 disabled:opacity-40 whitespace-nowrap"
                >
                  <BookmarkPlus className="h-3.5 w-3.5 text-blue-600" />
                  Save {activePage.links.length} Links
                </button>
              </div>
            )}
          </div>

          {/* Master-Detail Workspace */}
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            <div className="lg:col-span-4 rounded-xl border border-zinc-200/90 bg-white overflow-hidden">
              <div className="border-b border-zinc-200 bg-zinc-50/70 px-4 py-3 text-xs font-semibold text-zinc-700">
                Crawled Pages
              </div>
              <div className="divide-y divide-zinc-100 max-h-[580px] overflow-y-auto">
                {result.pages.map((p, idx) => {
                  const isSelected = idx === selectedIndex;
                  const statusOk = p.status >= 200 && p.status < 300;
                  return (
                    <button
                      key={`${p.urlHash}-${idx}`}
                      type="button"
                      onClick={() => setSelectedIndex(idx)}
                      className={`block w-full px-4 py-3 text-left transition-colors ${
                        isSelected ? 'bg-blue-50/70' : 'hover:bg-zinc-50'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-medium text-zinc-900 truncate">
                          {p.title || p.url}
                        </span>
                        <span
                          className={`font-mono text-[11px] font-medium shrink-0 ${
                            p.error
                              ? 'text-red-600'
                              : statusOk
                                ? 'text-emerald-700'
                                : 'text-amber-700'
                          }`}
                        >
                          {p.error ? 'ERR' : `HTTP ${p.status}`}
                        </span>
                      </div>
                      <div className="mt-1 truncate font-mono text-[11px] text-zinc-500">
                        {p.finalUrl}
                      </div>
                      <div className="mt-1 flex items-center gap-2 text-[11px] text-zinc-500 tabular-nums">
                        <span>Depth {p.depth}</span>
                        <span aria-hidden="true">·</span>
                        <span>{p.links.length} links</span>
                        <span aria-hidden="true">·</span>
                        <span>{p.wordCount} words</span>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {activePage && (
              <div className="lg:col-span-8 rounded-xl border border-zinc-200/90 bg-white overflow-hidden">
                <div className="border-b border-zinc-200 px-5 py-4">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <h2 className="text-base font-semibold text-zinc-950 truncate">
                        {activePage.title}
                      </h2>
                      <a
                        href={activePage.finalUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="mt-0.5 inline-flex items-center gap-1 font-mono text-xs text-blue-600 hover:underline max-w-full"
                      >
                        <span className="truncate">{activePage.finalUrl}</span>
                        <ExternalLink className="h-3 w-3 shrink-0" />
                      </a>
                    </div>
                    <div className="flex flex-wrap items-center gap-1 bg-zinc-100 p-1 rounded-lg">
                      {(
                        [
                          { id: 'text', label: 'Clean Text' },
                          { id: 'links', label: `Links (${activePage.links.length})` },
                          { id: 'patterns', label: 'Patterns' },
                          { id: 'selectors', label: `Selectors (${activePage.selectorMatches.length})` },
                          { id: 'headers', label: 'Headers' },
                          { id: 'json', label: 'JSON' },
                        ] as const
                      ).map((item) => (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => setTab(item.id)}
                          className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                            tab === item.id
                              ? 'bg-white text-zinc-950 shadow-xs'
                              : 'text-zinc-600 hover:text-zinc-950'
                          }`}
                        >
                          {item.label}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                <div className="p-5">
                  {activePage.error ? (
                    <div className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700">
                      {activePage.error}
                    </div>
                  ) : tab === 'text' ? (
                    <div className="space-y-5">
                      {activePage.description && (
                        <div>
                          <div className="text-xs font-semibold text-zinc-700">Meta Description</div>
                          <p className="mt-1 text-sm text-zinc-600">{activePage.description}</p>
                        </div>
                      )}

                      {activePage.headings.length > 0 && (
                        <div className="border-t border-zinc-100 pt-4">
                          <div className="text-xs font-semibold text-zinc-700">
                            Heading Outline ({activePage.headings.length})
                          </div>
                          <ul className="mt-2 space-y-1 text-xs text-zinc-600">
                            {activePage.headings.slice(0, 8).map((heading, idx) => (
                              <li key={`${heading}-${idx}`} className="truncate">
                                <span className="mr-2 font-mono text-zinc-400 tabular-nums">
                                  {idx + 1}.
                                </span>
                                {heading}
                              </li>
                            ))}
                          </ul>
                        </div>
                      )}

                      {activePage.topKeywords.length > 0 && (
                        <div className="border-t border-zinc-100 pt-4">
                          <div className="text-xs font-semibold text-zinc-700">
                            Top Keywords (Stopwords Removed)
                          </div>
                          <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-zinc-600 tabular-nums">
                            {activePage.topKeywords.map((kw) => (
                              <span key={kw.word} className="font-mono">
                                {kw.word} <span className="text-zinc-400">×{kw.count}</span>
                              </span>
                            ))}
                          </div>
                        </div>
                      )}

                      <div className="border-t border-zinc-100 pt-4">
                        <div className="mb-2 flex items-center justify-between">
                          <span className="text-xs font-semibold text-zinc-700">
                            Normalized Body Text ({activePage.wordCount.toLocaleString()} words)
                          </span>
                          <button
                            type="button"
                            onClick={copyCleanText}
                            className="inline-flex items-center gap-1 text-xs font-medium text-blue-600 hover:underline"
                          >
                            {copiedText ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                            {copiedText ? 'Copied' : 'Copy Text'}
                          </button>
                        </div>
                        <div className="max-h-72 overflow-y-auto rounded-lg border border-zinc-200 bg-zinc-50 p-4 text-sm leading-relaxed text-zinc-700">
                          {activePage.cleanText || 'No readable body text extracted.'}
                        </div>
                      </div>

                      {activePage.mlTokensPreview && (
                        <div className="border-t border-zinc-100 pt-4">
                          <div className="text-xs font-semibold text-zinc-700">
                            Preprocessed Token Stream
                          </div>
                          <p className="mt-1.5 font-mono text-xs leading-relaxed text-zinc-500">
                            {activePage.mlTokensPreview}
                          </p>
                        </div>
                      )}
                    </div>
                  ) : tab === 'links' ? (
                    <div className="overflow-x-auto max-h-[500px] overflow-y-auto">
                      {activePage.links.length === 0 ? (
                        <p className="py-8 text-center text-sm text-zinc-500">No links found on this page.</p>
                      ) : (
                        <table className="w-full text-left text-xs">
                          <thead>
                            <tr className="border-b border-zinc-200 text-zinc-500">
                              <th className="py-2 pr-3 font-medium">Anchor / URL</th>
                              <th className="py-2 px-3 font-medium">Scope</th>
                              <th className="py-2 px-3 font-medium">SHA-256</th>
                              <th className="py-2 pl-3 text-right font-medium">Action</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-zinc-100">
                            {activePage.links.map((link) => (
                              <tr key={link.sha256} className="hover:bg-zinc-50">
                                <td className="py-2.5 pr-3 max-w-sm">
                                  <div className="font-medium text-zinc-800 truncate">{link.text}</div>
                                  <a
                                    href={link.url}
                                    target="_blank"
                                    rel="noreferrer"
                                    className="font-mono text-[11px] text-blue-600 hover:underline block truncate"
                                  >
                                    {link.url}
                                  </a>
                                </td>
                                <td className="py-2.5 px-3 text-zinc-600 whitespace-nowrap">
                                  {link.internal ? 'Internal' : 'External'}
                                </td>
                                <td className="py-2.5 px-3 font-mono text-[11px] text-zinc-500 whitespace-nowrap">
                                  {link.sha256.slice(0, 12)}
                                </td>
                                <td className="py-2.5 pl-3 text-right whitespace-nowrap">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setSeedUrl(link.url);
                                      void executeCrawl(link.url);
                                    }}
                                    className="font-medium text-blue-600 hover:underline"
                                  >
                                    Crawl
                                  </button>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      )}
                    </div>
                  ) : tab === 'patterns' ? (
                    <div className="space-y-4 text-xs">
                      {[
                        { label: 'Email Addresses', values: activePage.patterns.emails },
                        { label: 'Financial Amounts', values: activePage.patterns.financial },
                        { label: 'Government / Edu URLs', values: activePage.patterns.govDomains },
                        { label: 'Bitcoin Address Patterns', values: activePage.patterns.btcAddresses },
                        { label: 'Custom Regex Matches', values: activePage.patterns.custom },
                      ].map((group) => (
                        <div key={group.label} className="border-b border-zinc-100 pb-3 last:border-none">
                          <div className="font-semibold text-zinc-700">
                            {group.label} ({group.values.length})
                          </div>
                          {group.values.length === 0 ? (
                            <p className="mt-1 text-zinc-400">No matches detected.</p>
                          ) : (
                            <ul className="mt-1.5 space-y-1 font-mono text-zinc-700">
                              {group.values.map((val, i) => (
                                <li key={`${val}-${i}`} className="break-all">
                                  {val}
                                </li>
                              ))}
                            </ul>
                          )}
                        </div>
                      ))}
                    </div>
                  ) : tab === 'selectors' ? (
                    <div>
                      {activePage.selectorMatches.length === 0 ? (
                        <p className="py-8 text-center text-sm text-zinc-500">
                          {cssSelector.trim()
                            ? `No DOM elements matched "${cssSelector}".`
                            : 'Open "Rules" above to supply a CSS selector (e.g. h2, article p).'}
                        </p>
                      ) : (
                        <ul className="divide-y divide-zinc-100 text-sm text-zinc-700">
                          {activePage.selectorMatches.map((m, i) => (
                            <li key={i} className="py-2.5">
                              <span className="mr-2 font-mono text-xs text-zinc-400 tabular-nums">
                                {i + 1}.
                              </span>
                              {m}
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  ) : tab === 'headers' ? (
                    <div className="space-y-4 text-xs">
                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 border-b border-zinc-100 pb-4">
                        <div>
                          <span className="text-zinc-500">URL SHA-256: </span>
                          <span className="font-mono text-zinc-800 break-all">{activePage.urlHash}</span>
                        </div>
                        <div>
                          <span className="text-zinc-500">Content SHA-256: </span>
                          <span className="font-mono text-zinc-800 break-all">{activePage.contentHash}</span>
                        </div>
                        <div className="sm:col-span-2">
                          <span className="text-zinc-500">User-Agent Sent: </span>
                          <span className="font-mono text-zinc-800 break-all">
                            {activePage.userAgentUsed}
                          </span>
                        </div>
                      </div>
                      <div>
                        <div className="mb-2 font-semibold text-zinc-700">Captured HTTP Headers</div>
                        {Object.keys(activePage.headers).length === 0 ? (
                          <p className="text-zinc-400">No tracked security/cache headers present.</p>
                        ) : (
                          <dl className="divide-y divide-zinc-100">
                            {Object.entries(activePage.headers).map(([k, v]) => (
                              <div key={k} className="flex flex-wrap justify-between gap-2 py-2">
                                <dt className="font-mono font-medium text-zinc-700">{k}</dt>
                                <dd className="font-mono text-zinc-600 break-all">{v}</dd>
                              </div>
                            ))}
                          </dl>
                        )}
                      </div>
                    </div>
                  ) : (
                    <div className="space-y-3">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-semibold text-zinc-700">
                          Structured Extraction Payload
                        </span>
                        <button
                          type="button"
                          onClick={copyPageJson}
                          className="inline-flex items-center gap-1 text-xs font-medium text-blue-600 hover:underline"
                        >
                          {copiedJson ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                          {copiedJson ? 'Copied JSON' : 'Copy JSON'}
                        </button>
                      </div>
                      <pre className="max-h-[440px] overflow-auto rounded-lg border border-zinc-200 bg-zinc-50 p-4 font-mono text-xs leading-relaxed text-zinc-800">
                        {JSON.stringify(activePage, null, 2)}
                      </pre>
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
