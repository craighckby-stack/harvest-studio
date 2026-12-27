import React, { useState } from 'react';
import { ArrowUpRight, BookmarkPlus, ExternalLink, Search, ShieldCheck } from 'lucide-react';
import type { CollectedDatasetItem, SiteAuditResponse } from '../types.ts';

interface SiteAuditViewProps {
  onCrawlUrl: (url: string) => void;
  onSaveItems: (items: Omit<CollectedDatasetItem, 'id' | 'collectedAt'>[]) => void;
}

const AUDIT_PRESETS = [
  { label: 'Python Docs', url: 'https://docs.python.org', note: 'Multi-version disallow rules + XML sitemap' },
  { label: 'MDN Web Docs', url: 'https://developer.mozilla.org', note: 'Large-scale documentation sitemap index' },
  { label: 'GitHub', url: 'https://github.com', note: 'Crawl-delay directives and strict security headers' },
];

export const SiteAuditView: React.FC<SiteAuditViewProps> = ({
  onCrawlUrl,
  onSaveItems,
}) => {
  const [urlInput, setUrlInput] = useState<string>('https://docs.python.org');
  const [sitemapFilter, setSitemapFilter] = useState<string>('');
  const [loading, setLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [audit, setAudit] = useState<SiteAuditResponse | null>(null);

  const runAudit = async (target: string) => {
    const clean = target.trim();
    if (!clean) return;
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/scrape/audit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: clean }),
      });
      const json = (await res.json()) as SiteAuditResponse & { error?: string };
      if (!res.ok) {
        throw new Error(json.error || `Audit failed (${res.status})`);
      }
      setAudit(json);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Site audit failed');
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void runAudit(urlInput);
  };

  const filteredSitemapUrls =
    audit?.sitemapUrls.filter((entry) =>
      sitemapFilter.trim()
        ? entry.loc.toLowerCase().includes(sitemapFilter.trim().toLowerCase())
        : true,
    ) ?? [];

  const saveFilteredSitemapUrls = () => {
    if (!audit) return;
    onSaveItems(
      filteredSitemapUrls.slice(0, 100).map((entry) => ({
        url: entry.loc,
        urlHash: entry.urlHash,
        sourceModule: 'site-audit',
        title: entry.loc,
        summary: `Discovered in ${entry.sourceSitemap}`,
        meta: entry.lastmod ? `Last modified ${entry.lastmod}` : 'Sitemap URL',
      })),
    );
  };

  return (
    <div className="space-y-6">
      <div className="max-w-2xl">
        <h1 className="text-2xl font-semibold tracking-tight text-zinc-950">
          Robots.txt & XML Sitemap Auditor
        </h1>
        <p className="mt-1.5 text-sm leading-relaxed text-zinc-600">
          Inspect robots.txt directives, flag sensitive disallowed routes, inspect HTTP security headers, and recursively expand XML sitemaps.
        </p>
      </div>

      <form
        onSubmit={handleSubmit}
        className="rounded-xl border border-zinc-200/90 bg-white p-5 shadow-[0_1px_2px_rgba(0,0,0,0.03)]"
      >
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
          <div className="flex-1">
            <label htmlFor="audit-url" className="mb-1.5 block text-xs font-medium text-zinc-700">
              Domain or Base URL
            </label>
            <input
              id="audit-url"
              type="text"
              value={urlInput}
              onChange={(e) => setUrlInput(e.target.value)}
              placeholder="https://docs.python.org"
              className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 font-mono text-sm text-zinc-900 placeholder-zinc-400 focus:border-blue-600 focus:outline-none"
            />
          </div>
          <button
            type="submit"
            disabled={loading}
            className="inline-flex items-center justify-center gap-2 rounded-lg bg-blue-600 px-5 py-2 text-sm font-medium text-white transition-colors hover:bg-blue-700 disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            <ShieldCheck className="h-4 w-4" />
            {loading ? 'Auditing…' : 'Audit Site'}
          </button>
        </div>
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
            <div className="h-3 w-3/4 rounded bg-zinc-100" />
          </div>
        </div>
      )}

      {!loading && !audit && !error && (
        <div className="space-y-3">
          <div className="text-xs font-medium text-zinc-500">Quick-start domain audits</div>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            {AUDIT_PRESETS.map((preset) => (
              <button
                key={preset.url}
                type="button"
                onClick={() => {
                  setUrlInput(preset.url);
                  void runAudit(preset.url);
                }}
                className="group flex flex-col justify-between rounded-xl border border-zinc-200/90 bg-white p-5 text-left transition-colors hover:border-zinc-300 hover:bg-zinc-50/60"
              >
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-semibold text-zinc-900">{preset.label}</span>
                    <ArrowUpRight className="h-4 w-4 text-zinc-400 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-blue-600" />
                  </div>
                  <p className="mt-1.5 text-xs text-zinc-600">{preset.note}</p>
                </div>
                <div className="mt-4 font-mono text-[11px] text-zinc-500 truncate">{preset.url}</div>
              </button>
            ))}
          </div>
        </div>
      )}

      {!loading && audit && (
        <div className="space-y-6">
          <div className="grid grid-cols-2 divide-y divide-zinc-200 overflow-hidden rounded-xl border border-zinc-200/90 bg-white sm:grid-cols-4 sm:divide-x sm:divide-y-0">
            <div className="px-4 py-3">
              <div className="text-[11px] font-medium text-zinc-500">robots.txt Status</div>
              <div className="mt-0.5 font-mono text-lg font-semibold text-zinc-950 tabular-nums">
                {audit.robotsStatus ? `HTTP ${audit.robotsStatus}` : 'Unreachable'}
              </div>
            </div>
            <div className="px-4 py-3">
              <div className="text-[11px] font-medium text-zinc-500">Disallow Rules</div>
              <div className="mt-0.5 text-lg font-semibold text-zinc-950 tabular-nums">
                {audit.disallowedPaths.length}
              </div>
            </div>
            <div className="px-4 py-3">
              <div className="text-[11px] font-medium text-zinc-500">Sitemaps Listed</div>
              <div className="mt-0.5 text-lg font-semibold text-zinc-950 tabular-nums">
                {audit.sitemapsFound.length}
              </div>
            </div>
            <div className="px-4 py-3">
              <div className="text-[11px] font-medium text-zinc-500">Extracted URLs</div>
              <div className="mt-0.5 text-lg font-semibold text-zinc-950 tabular-nums">
                {audit.sitemapUrls.length}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            <div className="lg:col-span-5 space-y-5">
              <div className="rounded-xl border border-zinc-200/90 bg-white p-5 space-y-4">
                <h2 className="text-sm font-semibold text-zinc-950">Directive Findings</h2>
                {audit.findings.length === 0 ? (
                  <p className="text-xs text-zinc-500">No notable directive warnings detected.</p>
                ) : (
                  <ul className="divide-y divide-zinc-100 text-xs">
                    {audit.findings.map((f, i) => (
                      <li key={i} className="py-2.5 first:pt-0 last:pb-0">
                        <span
                          className={`mr-2 font-semibold uppercase tracking-wide ${
                            f.severity === 'warning' ? 'text-amber-700' : 'text-zinc-600'
                          }`}
                        >
                          {f.severity}
                        </span>
                        <span className="text-zinc-700">{f.description}</span>
                      </li>
                    ))}
                  </ul>
                )}

                {Object.keys(audit.responseHeaders).length > 0 && (
                  <div className="border-t border-zinc-100 pt-4">
                    <div className="mb-2 text-xs font-semibold text-zinc-700">HTTP Response Headers</div>
                    <dl className="divide-y divide-zinc-100 text-[11px]">
                      {Object.entries(audit.responseHeaders).map(([k, v]) => (
                        <div key={k} className="flex flex-wrap justify-between gap-2 py-1.5">
                          <dt className="font-mono font-medium text-zinc-700">{k}</dt>
                          <dd className="font-mono text-zinc-500 break-all">{v}</dd>
                        </div>
                      ))}
                    </dl>
                  </div>
                )}

                {audit.robotsContent && (
                  <div className="border-t border-zinc-100 pt-4">
                    <div className="mb-2 text-xs font-semibold text-zinc-700">Raw robots.txt</div>
                    <pre className="max-h-60 overflow-auto rounded-lg border border-zinc-200 bg-zinc-50 p-3 font-mono text-[11px] leading-relaxed text-zinc-700">
                      {audit.robotsContent}
                    </pre>
                  </div>
                )}
              </div>
            </div>

            <div className="lg:col-span-7 rounded-xl border border-zinc-200/90 bg-white overflow-hidden">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-200 px-5 py-3.5">
                <div className="text-sm font-semibold text-zinc-950 tabular-nums">
                  Sitemap URLs ({filteredSitemapUrls.length})
                </div>
                <div className="flex items-center gap-2">
                  <div className="relative">
                    <Search className="pointer-events-none absolute top-2 left-2.5 h-3.5 w-3.5 text-zinc-400" />
                    <input
                      type="text"
                      value={sitemapFilter}
                      onChange={(e) => setSitemapFilter(e.target.value)}
                      placeholder="Filter URLs…"
                      className="w-44 rounded-lg border border-zinc-300 bg-white py-1 pr-2.5 pl-8 text-xs text-zinc-900 focus:border-blue-600 focus:outline-none"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={saveFilteredSitemapUrls}
                    disabled={filteredSitemapUrls.length === 0}
                    className="inline-flex items-center gap-1 rounded-lg border border-zinc-200 bg-white px-2.5 py-1.5 text-xs font-medium text-zinc-700 hover:bg-zinc-50 disabled:opacity-40 whitespace-nowrap"
                  >
                    <BookmarkPlus className="h-3.5 w-3.5 text-blue-600" />
                    Save
                  </button>
                </div>
              </div>

              {audit.sitemapErrors.length > 0 && (
                <div className="border-b border-amber-200 bg-amber-50 px-5 py-2.5 text-xs text-amber-800">
                  {audit.sitemapErrors.join(' · ')}
                </div>
              )}

              <div className="max-h-[520px] overflow-y-auto divide-y divide-zinc-100">
                {filteredSitemapUrls.length === 0 ? (
                  <p className="p-8 text-center text-sm text-zinc-500">
                    No XML sitemap URLs discovered for this domain.
                  </p>
                ) : (
                  filteredSitemapUrls.map((entry, idx) => (
                    <div
                      key={`${entry.urlHash}-${idx}`}
                      className="flex items-center justify-between gap-4 px-5 py-2.5 hover:bg-zinc-50"
                    >
                      <div className="min-w-0 flex-1">
                        <a
                          href={entry.loc}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 font-mono text-xs text-blue-600 hover:underline max-w-full"
                        >
                          <span className="truncate">{entry.loc}</span>
                          <ExternalLink className="h-3 w-3 shrink-0" />
                        </a>
                        <div className="mt-0.5 flex items-center gap-2 text-[11px] text-zinc-500 tabular-nums">
                          <span className="font-mono">{entry.urlHash.slice(0, 12)}</span>
                          {entry.lastmod && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span>Last modified {entry.lastmod}</span>
                            </>
                          )}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => onCrawlUrl(entry.loc)}
                        className="text-xs font-medium text-blue-600 hover:underline whitespace-nowrap shrink-0"
                      >
                        Crawl
                      </button>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
