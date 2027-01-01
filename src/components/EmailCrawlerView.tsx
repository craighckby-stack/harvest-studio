import React, { useMemo, useState } from 'react';
import {
  ArrowUpRight,
  BookmarkPlus,
  Check,
  Copy,
  Download,
  ExternalLink,
  Globe,
  Mail,
  Search,
} from 'lucide-react';
import type { CollectedDatasetItem, EmailCrawlResponse, EmailFinding } from '../types.ts';

interface EmailCrawlerViewProps {
  onCrawlUrl: (url: string) => void;
  onSaveItems: (items: Omit<CollectedDatasetItem, 'id' | 'collectedAt'>[]) => void;
}

const EMAIL_PRESETS = [
  {
    title: 'IANA Contact & Registry',
    url: 'https://www.iana.org/contact',
    detail: 'Inspects official mailto links and public organizational contacts',
    depth: 1,
    maxPages: 6,
  },
  {
    title: 'Python.org Community',
    url: 'https://www.python.org/community/sigs/',
    detail: 'Finds mailing list addresses across Python Special Interest Groups',
    depth: 1,
    maxPages: 6,
  },
  {
    title: 'IETF Contact Directory',
    url: 'https://www.ietf.org/contact/',
    detail: 'Extracts public support, secretariat, and working group contacts',
    depth: 1,
    maxPages: 6,
  },
];

export const EmailCrawlerView: React.FC<EmailCrawlerViewProps> = ({
  onCrawlUrl,
  onSaveItems,
}) => {
  const [seedUrl, setSeedUrl] = useState<string>('https://www.iana.org/contact');
  const [maxDepth, setMaxDepth] = useState<number>(1);
  const [maxPages, setMaxPages] = useState<number>(8);
  const [prioritizeContactPages, setPrioritizeContactPages] = useState<boolean>(true);
  const [includeObfuscated, setIncludeObfuscated] = useState<boolean>(true);

  const [loading, setLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<EmailCrawlResponse | null>(null);
  const [filterText, setFilterText] = useState<string>('');
  const [selectedPageUrl, setSelectedPageUrl] = useState<string | null>(null);
  const [copiedEmail, setCopiedEmail] = useState<string | null>(null);
  const [copiedAll, setCopiedAll] = useState<boolean>(false);

  const executeEmailCrawl = async (
    targetUrl: string,
    overrides?: { depth?: number; maxPages?: number },
  ) => {
    const trimmed = targetUrl.trim();
    if (!trimmed) return;
    setLoading(true);
    setError(null);
    setSelectedPageUrl(null);
    setFilterText('');
    try {
      const res = await fetch('/api/scrape/emails', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          seedUrl: trimmed,
          maxDepth: overrides?.depth ?? maxDepth,
          maxPages: overrides?.maxPages ?? maxPages,
          prioritizeContactPages,
          includeObfuscated,
        }),
      });
      const json = (await res.json()) as EmailCrawlResponse & { error?: string };
      if (!res.ok) {
        throw new Error(json.error || `Request failed (${res.status})`);
      }
      setResult(json);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Email crawl failed');
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void executeEmailCrawl(seedUrl);
  };

  const filteredEmails = useMemo(() => {
    if (!result) return [];
    const q = filterText.trim().toLowerCase();
    return result.emails.filter((item) => {
      if (selectedPageUrl && !item.foundOnUrls.includes(selectedPageUrl)) {
        return false;
      }
      if (!q) return true;
      return (
        item.email.toLowerCase().includes(q) ||
        item.domain.toLowerCase().includes(q) ||
        item.foundOnUrls.some((u) => u.toLowerCase().includes(q)) ||
        (item.context?.toLowerCase().includes(q) ?? false)
      );
    });
  }, [result, filterText, selectedPageUrl]);

  const copySingleEmail = async (email: string) => {
    await navigator.clipboard.writeText(email);
    setCopiedEmail(email);
    setTimeout(() => setCopiedEmail(null), 1500);
  };

  const copyAllEmails = async () => {
    if (filteredEmails.length === 0) return;
    await navigator.clipboard.writeText(filteredEmails.map((e) => e.email).join('\n'));
    setCopiedAll(true);
    setTimeout(() => setCopiedAll(false), 1600);
  };

  const exportCsv = () => {
    if (filteredEmails.length === 0) return;
    const escape = (v: string) => `"${v.replace(/"/g, '""')}"`;
    const header = ['email', 'domain', 'sources', 'occurrences', 'source_urls', 'context'].join(',');
    const rows = filteredEmails.map((item) =>
      [
        escape(item.email),
        escape(item.domain),
        escape(item.sources.join('; ')),
        String(item.occurrences),
        escape(item.foundOnUrls.join(' | ')),
        escape(item.context ?? ''),
      ].join(','),
    );
    const csv = [header, ...rows].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `emails-${result?.targetHost ?? 'site'}-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const saveEmailsToDataset = (list: EmailFinding[]) => {
    if (list.length === 0) return;
    onSaveItems(
      list.map((item) => ({
        url: `mailto:${item.email}`,
        urlHash: item.emailHash,
        sourceModule: 'email-crawler',
        title: item.email,
        summary: item.context || `Found on ${item.foundOnUrls[0] ?? result?.seedUrl ?? ''}`,
        meta: `${item.sources.join(', ')} · ${item.foundOnUrls.length} ${item.foundOnUrls.length === 1 ? 'page' : 'pages'}`,
      })),
    );
  };

  return (
    <div className="space-y-6">
      <div className="max-w-2xl">
        <h1 className="text-2xl font-semibold tracking-tight text-zinc-950">
          Website Email Crawler
        </h1>
        <p className="mt-1.5 text-sm leading-relaxed text-zinc-600">
          Scan a specific website for publicly listed email addresses across its homepage and internal contact, about, and support pages.
        </p>
      </div>

      <form
        onSubmit={handleSubmit}
        className="rounded-xl border border-zinc-200/90 bg-white p-5 shadow-[0_1px_2px_rgba(0,0,0,0.03)] space-y-4"
      >
        <div className="flex flex-col gap-3 lg:flex-row lg:items-end">
          <div className="flex-1">
            <label htmlFor="email-crawl-url" className="mb-1.5 block text-xs font-medium text-zinc-700">
              Website URL
            </label>
            <div className="relative">
              <Globe className="pointer-events-none absolute top-2.5 left-3 h-4 w-4 text-zinc-400" />
              <input
                id="email-crawl-url"
                type="text"
                value={seedUrl}
                onChange={(e) => setSeedUrl(e.target.value)}
                placeholder="https://example.com"
                className="w-full rounded-lg border border-zinc-300 bg-white py-2 pr-3 pl-9 font-mono text-sm text-zinc-900 placeholder-zinc-400 transition-colors focus:border-blue-600 focus:outline-none"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3 sm:flex sm:items-end">
            <div>
              <label htmlFor="email-crawl-depth" className="mb-1.5 block text-xs font-medium text-zinc-700">
                Site Depth
              </label>
              <select
                id="email-crawl-depth"
                value={maxDepth}
                onChange={(e) => setMaxDepth(Number(e.target.value))}
                className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 focus:border-blue-600 focus:outline-none"
              >
                <option value={0}>0 · Single Page</option>
                <option value={1}>1 · Follow Site Links</option>
                <option value={2}>2 · Deep Site Scan</option>
              </select>
            </div>

            <div>
              <label htmlFor="email-crawl-max-pages" className="mb-1.5 block text-xs font-medium text-zinc-700">
                Max Pages
              </label>
              <input
                id="email-crawl-max-pages"
                type="number"
                min={1}
                max={15}
                value={maxPages}
                onChange={(e) => setMaxPages(Math.max(1, Math.min(15, Number(e.target.value) || 1)))}
                className="w-full sm:w-24 rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 tabular-nums focus:border-blue-600 focus:outline-none"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={loading}
            className="inline-flex items-center justify-center gap-2 rounded-lg bg-blue-600 px-5 py-2 text-sm font-medium text-white transition-colors hover:bg-blue-700 disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            <Mail className="h-4 w-4" />
            {loading ? 'Scanning…' : 'Scan Emails'}
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-x-6 gap-y-2 border-t border-zinc-100 pt-3">
          <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-zinc-700">
            <input
              type="checkbox"
              checked={prioritizeContactPages}
              onChange={(e) => setPrioritizeContactPages(e.target.checked)}
              className="h-4 w-4 rounded border-zinc-300 text-blue-600"
            />
            Prioritize contact, about, team &amp; support pages
          </label>
          <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-zinc-700">
            <input
              type="checkbox"
              checked={includeObfuscated}
              onChange={(e) => setIncludeObfuscated(e.target.checked)}
              className="h-4 w-4 rounded border-zinc-300 text-blue-600"
            />
            Parse common [at] / (at) text obfuscation
          </label>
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
            <div className="h-3 w-5/6 rounded bg-zinc-100" />
          </div>
        </div>
      )}

      {!loading && !result && !error && (
        <div className="space-y-3">
          <div className="text-xs font-medium text-zinc-500">Quick-start website scans</div>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            {EMAIL_PRESETS.map((preset) => (
              <button
                key={preset.url}
                type="button"
                onClick={() => {
                  setSeedUrl(preset.url);
                  setMaxDepth(preset.depth);
                  setMaxPages(preset.maxPages);
                  void executeEmailCrawl(preset.url, {
                    depth: preset.depth,
                    maxPages: preset.maxPages,
                  });
                }}
                className="group flex flex-col justify-between rounded-xl border border-zinc-200/90 bg-white p-5 text-left transition-colors hover:border-zinc-300 hover:bg-zinc-50/60"
              >
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-semibold text-zinc-900">{preset.title}</span>
                    <ArrowUpRight className="h-4 w-4 text-zinc-400 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-blue-600" />
                  </div>
                  <p className="mt-1.5 text-xs leading-relaxed text-zinc-600">{preset.detail}</p>
                </div>
                <div className="mt-4 truncate font-mono text-[11px] text-zinc-500">
                  {preset.url}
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
                <div className="text-[11px] font-medium text-zinc-500">Unique Emails</div>
                <div className="mt-0.5 text-lg font-semibold text-zinc-950 tabular-nums">
                  {result.totalEmails}
                </div>
              </div>
              <div className="px-4 py-3">
                <div className="text-[11px] font-medium text-zinc-500">Pages Scanned</div>
                <div className="mt-0.5 text-lg font-semibold text-zinc-950 tabular-nums">
                  {result.totalVisited}
                </div>
              </div>
              <div className="px-4 py-3">
                <div className="text-[11px] font-medium text-zinc-500">Mailto Links</div>
                <div className="mt-0.5 text-lg font-semibold text-zinc-950 tabular-nums">
                  {result.mailtoCount}
                </div>
              </div>
              <div className="px-4 py-3">
                <div className="text-[11px] font-medium text-zinc-500">Latency</div>
                <div className="mt-0.5 font-mono text-lg font-semibold text-zinc-950 tabular-nums">
                  {result.durationMs} ms
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={copyAllEmails}
                disabled={filteredEmails.length === 0}
                className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 bg-white px-3.5 py-2 text-xs font-medium text-zinc-700 hover:bg-zinc-50 disabled:opacity-40 whitespace-nowrap"
              >
                {copiedAll ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                {copiedAll ? 'Copied' : 'Copy Emails'}
              </button>
              <button
                type="button"
                onClick={exportCsv}
                disabled={filteredEmails.length === 0}
                className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 bg-white px-3.5 py-2 text-xs font-medium text-zinc-700 hover:bg-zinc-50 disabled:opacity-40 whitespace-nowrap"
              >
                <Download className="h-3.5 w-3.5" />
                Export CSV
              </button>
              <button
                type="button"
                onClick={() => saveEmailsToDataset(filteredEmails)}
                disabled={filteredEmails.length === 0}
                className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 bg-white px-3.5 py-2 text-xs font-medium text-zinc-700 hover:bg-zinc-50 disabled:opacity-40 whitespace-nowrap"
              >
                <BookmarkPlus className="h-3.5 w-3.5 text-blue-600" />
                Save ({filteredEmails.length})
              </button>
            </div>
          </div>

          {/* Master-Detail Workspace: Scanned Pages + Discovered Emails */}
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            <div className="lg:col-span-4 rounded-xl border border-zinc-200/90 bg-white overflow-hidden">
              <div className="flex items-center justify-between border-b border-zinc-200 bg-zinc-50/70 px-4 py-3">
                <span className="text-xs font-semibold text-zinc-700">
                  Scanned Pages ({result.pages.length})
                </span>
                {selectedPageUrl && (
                  <button
                    type="button"
                    onClick={() => setSelectedPageUrl(null)}
                    className="text-xs font-medium text-blue-600 hover:underline"
                  >
                    Show all
                  </button>
                )}
              </div>
              <div className="divide-y divide-zinc-100 max-h-[540px] overflow-y-auto">
                {result.pages.map((p, idx) => {
                  const isSelected = selectedPageUrl === p.url;
                  const statusOk = p.status >= 200 && p.status < 300;
                  return (
                    <button
                      key={`${p.urlHash}-${idx}`}
                      type="button"
                      onClick={() => setSelectedPageUrl((prev) => (prev === p.url ? null : p.url))}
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
                        {p.url}
                      </div>
                      <div className="mt-1 flex items-center gap-2 text-[11px] text-zinc-500 tabular-nums">
                        <span>Depth {p.depth}</span>
                        <span aria-hidden="true">·</span>
                        <span className={p.emailCount > 0 ? 'font-semibold text-blue-700' : ''}>
                          {p.emailCount} {p.emailCount === 1 ? 'email' : 'emails'}
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="lg:col-span-8 rounded-xl border border-zinc-200/90 bg-white overflow-hidden">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-200 px-5 py-3.5">
                <div className="text-sm font-semibold text-zinc-950">
                  Discovered Email Addresses ({filteredEmails.length})
                </div>
                <div className="relative w-full sm:w-64">
                  <Search className="pointer-events-none absolute top-2.5 left-3 h-3.5 w-3.5 text-zinc-400" />
                  <input
                    type="text"
                    value={filterText}
                    onChange={(e) => setFilterText(e.target.value)}
                    placeholder="Filter email, domain, or page…"
                    className="w-full rounded-lg border border-zinc-300 bg-white py-1.5 pr-3 pl-8 text-xs text-zinc-900 placeholder-zinc-400 focus:border-blue-600 focus:outline-none"
                  />
                </div>
              </div>

              <div className="p-5">
                {filteredEmails.length === 0 ? (
                  <div className="py-12 text-center">
                    <p className="text-sm font-medium text-zinc-700">
                      {result.totalEmails === 0
                        ? `No public email addresses detected across ${result.totalVisited} scanned ${result.totalVisited === 1 ? 'page' : 'pages'}.`
                        : 'No emails match your current filter.'}
                    </p>
                    <p className="mt-1 text-xs text-zinc-500">
                      {result.totalEmails === 0
                        ? 'Try increasing Site Depth or Max Pages, or targeting the site’s /contact or /about page directly.'
                        : 'Clear the filter or selected page to view all discovered addresses.'}
                    </p>
                  </div>
                ) : (
                  <div className="overflow-x-auto max-h-[500px] overflow-y-auto">
                    <table className="w-full text-left text-xs">
                      <thead>
                        <tr className="border-b border-zinc-200 text-zinc-500">
                          <th className="py-2 pr-3 font-medium">Email Address</th>
                          <th className="py-2 px-3 font-medium">Source</th>
                          <th className="py-2 px-3 font-medium">Found On</th>
                          <th className="py-2 pl-3 text-right font-medium">Actions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-zinc-100">
                        {filteredEmails.map((item) => (
                          <tr key={item.emailHash} className="hover:bg-zinc-50">
                            <td className="py-3 pr-3 align-top">
                              <div className="flex items-center gap-2">
                                <a
                                  href={`mailto:${item.email}`}
                                  className="font-mono text-xs font-medium text-blue-600 hover:underline break-all"
                                >
                                  {item.email}
                                </a>
                              </div>
                              {item.context && (
                                <p className="mt-1 max-w-md text-[11px] leading-relaxed text-zinc-500 line-clamp-2">
                                  {item.context}
                                </p>
                              )}
                            </td>
                            <td className="py-3 px-3 align-top whitespace-nowrap">
                              <div className="flex flex-col gap-0.5 text-[11px] text-zinc-600">
                                <span className="font-medium capitalize">
                                  {item.sources.join(', ')}
                                </span>
                                <span className="text-zinc-400 tabular-nums">
                                  {item.occurrences} {item.occurrences === 1 ? 'hit' : 'hits'}
                                </span>
                              </div>
                            </td>
                            <td className="py-3 px-3 align-top max-w-[220px]">
                              {item.foundOnUrls.map((pageUrl) => (
                                <div key={pageUrl} className="flex items-center gap-1 truncate">
                                  <a
                                    href={pageUrl}
                                    target="_blank"
                                    rel="noreferrer"
                                    className="font-mono text-[11px] text-zinc-600 hover:text-blue-600 hover:underline truncate"
                                    title={pageUrl}
                                  >
                                    {pageUrl}
                                  </a>
                                  <ExternalLink className="h-2.5 w-2.5 shrink-0 text-zinc-400" />
                                </div>
                              ))}
                            </td>
                            <td className="py-3 pl-3 align-top text-right whitespace-nowrap">
                              <div className="inline-flex items-center gap-2">
                                <button
                                  type="button"
                                  onClick={() => copySingleEmail(item.email)}
                                  className="inline-flex items-center gap-1 font-medium text-zinc-600 hover:text-zinc-900"
                                  title="Copy email"
                                >
                                  {copiedEmail === item.email ? (
                                    <Check className="h-3.5 w-3.5 text-emerald-600" />
                                  ) : (
                                    <Copy className="h-3.5 w-3.5" />
                                  )}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => saveEmailsToDataset([item])}
                                  className="inline-flex items-center gap-1 font-medium text-zinc-600 hover:text-blue-600"
                                  title="Save to dataset"
                                >
                                  <BookmarkPlus className="h-3.5 w-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => onCrawlUrl(item.foundOnUrls[0])}
                                  className="font-medium text-blue-600 hover:underline"
                                >
                                  Inspect Page
                                </button>
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
