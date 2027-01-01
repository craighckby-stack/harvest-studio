import React, { useState } from 'react';
import {
  Archive,
  ArrowUpRight,
  AtSign,
  BookmarkPlus,
  Check,
  Copy,
  ExternalLink,
  Globe,
  KeyRound,
  Mail,
  Search,
  Server,
  ShieldAlert,
  UserCheck,
} from 'lucide-react';
import type { CollectedDatasetItem, EmailLookupResponse, SearchEngineId } from '../types.ts';

interface EmailLookupViewProps {
  onCrawlUrl: (url: string) => void;
  onSaveItems: (items: Omit<CollectedDatasetItem, 'id' | 'collectedAt'>[]) => void;
}

type LookupTab = 'mentions' | 'dns' | 'site' | 'wayback';

const ALL_ENGINES: Array<{ id: SearchEngineId; label: string }> = [
  { id: 'github', label: 'GitHub' },
  { id: 'hackernews', label: 'Hacker News' },
  { id: 'stackexchange', label: 'Stack Overflow' },
  { id: 'wikipedia', label: 'Wikipedia' },
  { id: 'google-wayback', label: 'Google (Wayback)' },
  { id: 'wayback', label: 'Internet Archive' },
  { id: 'duckduckgo', label: 'DuckDuckGo' },
  { id: 'bing', label: 'Bing' },
];

const ENGINE_LABELS: Record<SearchEngineId, string> = {
  github: 'GitHub',
  hackernews: 'Hacker News',
  stackexchange: 'Stack Overflow',
  wikipedia: 'Wikipedia',
  'google-wayback': 'Google (Wayback)',
  wayback: 'Internet Archive',
  duckduckgo: 'DuckDuckGo',
  bing: 'Bing',
};

const LOOKUP_PRESETS = [
  {
    title: 'support@ietf.org',
    query: 'support@ietf.org',
    detail: 'Verify MX/SPF/DMARC, GitHub issues, public contacts, and mentions across all 8 engines',
  },
  {
    title: 'torvalds@linux-foundation.org',
    query: 'torvalds@linux-foundation.org',
    detail: 'Check public PGP keys, GitHub mentions, Stack Overflow, and DNS records',
  },
  {
    title: 'ietf.org',
    query: 'ietf.org',
    detail: 'All-source domain lookup across DNS mail servers, live contact pages, search, and archive',
  },
];

function getDirectSearchLinks(rawQuery: string) {
  const clean = rawQuery.trim();
  const isEmail = clean.includes('@');
  const exact = isEmail ? `"${clean}"` : clean;
  const encExact = encodeURIComponent(exact);
  const encClean = encodeURIComponent(clean);
  const links = [
    { label: 'Google', url: `https://www.google.com/search?q=${encExact}` },
    {
      label: 'Google (Wayback)',
      url: `https://web.archive.org/web/*/https://www.google.com/search?q=${encClean}`,
    },
    { label: 'DuckDuckGo', url: `https://duckduckgo.com/?q=${encExact}` },
    { label: 'Bing', url: `https://www.bing.com/search?q=${encExact}` },
    { label: 'Brave', url: `https://search.brave.com/search?q=${encExact}` },
    { label: 'Yahoo', url: `https://search.yahoo.com/search?p=${encExact}` },
    { label: 'Yandex', url: `https://yandex.com/search/?text=${encExact}` },
  ];
  if (isEmail) {
    links.push({
      label: 'Have I Been Pwned',
      url: `https://haveibeenpwned.com/account/${encodeURIComponent(clean)}`,
    });
  }
  return links;
}

export const EmailLookupView: React.FC<EmailLookupViewProps> = ({
  onCrawlUrl,
  onSaveItems,
}) => {
  const [query, setQuery] = useState<string>('support@ietf.org');
  const [useDns, setUseDns] = useState<boolean>(true);
  const [useSite, setUseSite] = useState<boolean>(true);
  const [useSearch, setUseSearch] = useState<boolean>(true);
  const [useWayback, setUseWayback] = useState<boolean>(true);

  const [loading, setLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<EmailLookupResponse | null>(null);
  const [activeTab, setActiveTab] = useState<LookupTab>('mentions');
  const [copiedEmail, setCopiedEmail] = useState<string | null>(null);

  const executeLookup = async (targetQuery: string) => {
    const clean = targetQuery.trim();
    if (!clean) return;
    if (!useDns && !useSite && !useSearch && !useWayback) {
      setError('Select at least one lookup source.');
      return;
    }

    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/scrape/email-lookup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          query: clean,
          sources: {
            dns: useDns,
            site: useSite,
            search: useSearch,
            wayback: useWayback,
          },
          engines: ALL_ENGINES.map((e) => e.id),
        }),
      });
      const json = (await res.json()) as EmailLookupResponse & { error?: string };
      if (!res.ok) {
        throw new Error(json.error || `Lookup failed (${res.status})`);
      }
      setResult(json);
      // Show the most useful tab automatically
      if (useSearch) setActiveTab('mentions');
      else if (useSite && json.domainSiteEmails.length > 0) setActiveTab('site');
      else if (useDns) setActiveTab('dns');
      else setActiveTab('wayback');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Email lookup failed');
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void executeLookup(query);
  };

  const copyText = async (val: string) => {
    await navigator.clipboard.writeText(val);
    setCopiedEmail(val);
    setTimeout(() => setCopiedEmail(null), 1500);
  };

  const saveAllFindings = () => {
    if (!result) return;
    const items: Omit<CollectedDatasetItem, 'id' | 'collectedAt'>[] = [];
    for (const emailItem of result.domainSiteEmails) {
      items.push({
        url: `mailto:${emailItem.email}`,
        urlHash: emailItem.emailHash,
        sourceModule: 'email-lookup',
        title: emailItem.email,
        summary: emailItem.context || `Found on ${emailItem.foundOnUrls[0] ?? result.domain}`,
        meta: `Site scan · ${emailItem.sources.join(', ')}`,
      });
    }
    for (const hit of result.searchHits) {
      items.push({
        url: hit.url,
        urlHash: hit.urlHash,
        sourceModule: 'email-lookup',
        title: hit.title,
        summary: hit.snippet,
        meta: `${ENGINE_LABELS[hit.engine] ?? hit.engine}${hit.matchType === 'handle' ? ' (handle)' : ''} · ${result.query}`,
      });
    }
    onSaveItems(items);
  };

  const profilesFoundCount = result ? result.publicProfiles.filter((p) => p.found).length : 0;
  const totalBreachCount = result
    ? result.breachChecks.reduce((sum, b) => sum + b.count, 0)
    : 0;

  return (
    <div className="space-y-6">
      <div className="max-w-2xl">
        <h1 className="text-2xl font-semibold tracking-tight text-zinc-950">
          All-Source Email &amp; Domain Lookup
        </h1>
        <p className="mt-1.5 text-sm leading-relaxed text-zinc-600">
          Look up an email address or domain across 8 search engines (GitHub, Hacker News, Stack Overflow, Wikipedia, Google via Wayback, Internet Archive, DuckDuckGo, Bing), public profiles (Gravatar, OpenPGP), DNS mail records, and Wayback snapshots.
        </p>
      </div>

      <form
        onSubmit={handleSubmit}
        className="rounded-xl border border-zinc-200/90 bg-white p-5 shadow-[0_1px_2px_rgba(0,0,0,0.03)] space-y-4"
      >
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
          <div className="flex-1">
            <label htmlFor="email-lookup-query" className="mb-1.5 block text-xs font-medium text-zinc-700">
              Email Address or Domain
            </label>
            <div className="relative">
              <AtSign className="pointer-events-none absolute top-2.5 left-3 h-4 w-4 text-zinc-400" />
              <input
                id="email-lookup-query"
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="support@ietf.org or iana.org"
                className="w-full rounded-lg border border-zinc-300 bg-white py-2 pr-3 pl-9 font-mono text-sm text-zinc-900 placeholder-zinc-400 transition-colors focus:border-blue-600 focus:outline-none"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={loading}
            className="inline-flex items-center justify-center gap-2 rounded-lg bg-blue-600 px-5 py-2 text-sm font-medium text-white transition-colors hover:bg-blue-700 disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            <Search className="h-4 w-4" />
            {loading ? 'Looking up…' : 'Lookup via All'}
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-x-6 gap-y-2 border-t border-zinc-100 pt-3">
          <span className="text-xs font-medium text-zinc-500">Sources:</span>
          <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-zinc-700">
            <input
              type="checkbox"
              checked={useSearch}
              onChange={(e) => setUseSearch(e.target.checked)}
              className="h-4 w-4 rounded border-zinc-300 text-blue-600"
            />
            All 8 Search Engines
          </label>
          <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-zinc-700">
            <input
              type="checkbox"
              checked={useDns}
              onChange={(e) => setUseDns(e.target.checked)}
              className="h-4 w-4 rounded border-zinc-300 text-blue-600"
            />
            DNS (MX, SPF, DMARC)
          </label>
          <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-zinc-700">
            <input
              type="checkbox"
              checked={useSite}
              onChange={(e) => setUseSite(e.target.checked)}
              className="h-4 w-4 rounded border-zinc-300 text-blue-600"
            />
            Domain Website Emails
          </label>
          <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-zinc-700">
            <input
              type="checkbox"
              checked={useWayback}
              onChange={(e) => setUseWayback(e.target.checked)}
              className="h-4 w-4 rounded border-zinc-300 text-blue-600"
            />
            Wayback Archive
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
            <div className="h-4 w-56 rounded bg-zinc-200" />
            <div className="h-3 w-full rounded bg-zinc-100" />
            <div className="h-3 w-4/5 rounded bg-zinc-100" />
          </div>
        </div>
      )}

      {!loading && !result && !error && (
        <div className="space-y-3">
          <div className="text-xs font-medium text-zinc-500">Quick-start all-source lookups</div>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            {LOOKUP_PRESETS.map((preset) => (
              <button
                key={preset.query}
                type="button"
                onClick={() => {
                  setQuery(preset.query);
                  void executeLookup(preset.query);
                }}
                className="group flex flex-col justify-between rounded-xl border border-zinc-200/90 bg-white p-5 text-left transition-colors hover:border-zinc-300 hover:bg-zinc-50/60"
              >
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-sm font-semibold text-zinc-900 truncate">
                      {preset.title}
                    </span>
                    <ArrowUpRight className="h-4 w-4 shrink-0 text-zinc-400 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-blue-600" />
                  </div>
                  <p className="mt-1.5 text-xs leading-relaxed text-zinc-600">{preset.detail}</p>
                </div>
                <div className="mt-4 text-[11px] font-medium text-blue-600">
                  Run full lookup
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
                <div className="text-[11px] font-medium text-zinc-500">Search Hits</div>
                <div className="mt-0.5 text-lg font-semibold text-zinc-950 tabular-nums">
                  {result.searchHits.length}
                </div>
              </div>
              <div className="px-4 py-3">
                <div className="text-[11px] font-medium text-zinc-500">Breach Exposures</div>
                <div className={`mt-0.5 text-lg font-semibold tabular-nums ${totalBreachCount > 0 ? 'text-amber-700' : 'text-zinc-950'}`}>
                  {result.queryType === 'email' ? totalBreachCount : '—'}
                </div>
              </div>
              <div className="px-4 py-3">
                <div className="text-[11px] font-medium text-zinc-500">Public Profiles</div>
                <div className="mt-0.5 text-lg font-semibold text-zinc-950 tabular-nums">
                  {result.queryType === 'email' ? `${profilesFoundCount}/${result.publicProfiles.length}` : '—'}
                </div>
              </div>
              <div className="px-4 py-3">
                <div className="text-[11px] font-medium text-zinc-500">MX Mail Servers</div>
                <div className="mt-0.5 text-lg font-semibold text-zinc-950 tabular-nums">
                  {result.dns ? result.dns.mxRecords.length : '—'}
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={saveAllFindings}
              disabled={result.domainSiteEmails.length === 0 && result.searchHits.length === 0}
              className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 bg-white px-4 py-2 text-xs font-medium text-zinc-700 hover:bg-zinc-50 disabled:opacity-40 whitespace-nowrap shrink-0"
            >
              <BookmarkPlus className="h-3.5 w-3.5 text-blue-600" />
              Save All Findings
            </button>
          </div>

          {/* Public Profiles Card (Gravatar / OpenPGP) */}
          {result.queryType === 'email' && result.publicProfiles.length > 0 && (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {result.publicProfiles.map((profile) => (
                <div
                  key={profile.service}
                  className={`flex items-start justify-between gap-3 rounded-xl border p-4 ${
                    profile.found
                      ? 'border-emerald-200 bg-emerald-50/40'
                      : 'border-zinc-200/90 bg-white'
                  }`}
                >
                  <div className="flex items-start gap-3 min-w-0">
                    {profile.avatarUrl ? (
                      <img
                        src={profile.avatarUrl}
                        alt={profile.displayName || profile.service}
                        className="h-9 w-9 rounded-full border border-zinc-200 shrink-0"
                      />
                    ) : (
                      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-zinc-100 text-zinc-500">
                        {profile.service === 'openpgp' ? (
                          <KeyRound className="h-4 w-4" />
                        ) : (
                          <UserCheck className="h-4 w-4" />
                        )}
                      </div>
                    )}
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-zinc-900">
                        {profile.service === 'gravatar' ? 'Gravatar Profile' : 'Ubuntu OpenPGP Keyserver'}
                      </div>
                      <div className={`mt-0.5 text-xs ${profile.found ? 'text-emerald-800 font-medium' : 'text-zinc-500'}`}>
                        {profile.statusNote}
                        {profile.displayName ? ` · ${profile.displayName}` : ''}
                      </div>
                      {profile.details && (
                        <div className="mt-1 truncate font-mono text-[11px] text-zinc-600">
                          {profile.details}
                        </div>
                      )}
                    </div>
                  </div>
                  {profile.profileUrl && (
                    <a
                      href={profile.profileUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex shrink-0 items-center gap-1 text-xs font-medium text-blue-600 hover:underline"
                    >
                      Open
                      <ExternalLink className="h-3 w-3" />
                    </a>
                  )}
                </div>
              ))}
            </div>
          )}

          {/* Breach & Site Exposure Checks (XposedOrNot / LeakCheck) */}
          {result.queryType === 'email' && result.breachChecks && result.breachChecks.length > 0 && (
            <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
              {result.breachChecks.map((check) => (
                <div
                  key={check.provider}
                  className={`rounded-xl border p-4 ${
                    check.found
                      ? 'border-amber-200 bg-amber-50/40'
                      : 'border-zinc-200/90 bg-white'
                  }`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-start gap-2.5 min-w-0">
                      <div
                        className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full ${
                          check.found ? 'bg-amber-100 text-amber-700' : 'bg-zinc-100 text-zinc-500'
                        }`}
                      >
                        <ShieldAlert className="h-4 w-4" />
                      </div>
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-zinc-900">
                          {check.provider === 'xposedornot' ? 'XposedOrNot Breach Index' : 'LeakCheck Public Index'}
                        </div>
                        <div className={`mt-0.5 text-xs ${check.found ? 'text-amber-900 font-medium' : 'text-zinc-500'}`}>
                          {check.statusNote}
                        </div>
                      </div>
                    </div>
                    {check.found && (
                      <span className="font-mono text-xs font-semibold text-amber-800 tabular-nums shrink-0">
                        {check.count}
                      </span>
                    )}
                  </div>

                  {check.fields.length > 0 && (
                    <div className="mt-3 flex flex-wrap gap-1.5">
                      {check.fields.slice(0, 12).map((field) => (
                        <span
                          key={field}
                          className="rounded border border-amber-200/80 bg-white px-2 py-0.5 font-mono text-[10px] text-amber-800"
                        >
                          {field}
                        </span>
                      ))}
                    </div>
                  )}

                  {check.sources.length > 0 && (
                    <div className="mt-3 max-h-36 overflow-y-auto flex flex-wrap gap-1.5">
                      {check.sources.map((src, i) => (
                        <span
                          key={`${src.name}-${src.date ?? i}`}
                          className="rounded border border-zinc-200 bg-white px-2 py-0.5 text-[11px] text-zinc-700"
                        >
                          {src.name}
                          {src.date ? <span className="ml-1 font-mono text-[10px] text-zinc-400">{src.date}</span> : null}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}

          {/* Unified Tabbed Workspace */}
          <div className="rounded-xl border border-zinc-200/90 bg-white overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-200 px-5 py-3.5">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono text-sm font-semibold text-zinc-950">
                    {result.query}
                  </span>
                  <span className="rounded bg-zinc-100 px-2 py-0.5 text-[11px] font-medium text-zinc-600">
                    {result.queryType === 'email' ? 'Email Query' : 'Domain Query'}
                  </span>
                  {result.isWebmailProvider && (
                    <span className="rounded bg-amber-50 border border-amber-200 px-2 py-0.5 text-[11px] font-medium text-amber-800">
                      Public Webmail Provider
                    </span>
                  )}
                  {result.handleQueried && (
                    <span className="rounded bg-blue-50 border border-blue-200 px-2 py-0.5 text-[11px] font-medium text-blue-700 font-mono">
                      Handle: {result.handleQueried}
                    </span>
                  )}
                </div>
                <div className="mt-0.5 text-xs text-zinc-500 tabular-nums">
                  Target domain: <span className="font-mono text-zinc-700">{result.domain}</span> · Completed in {result.durationMs} ms
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-1 rounded-lg bg-zinc-100 p-1">
                {(
                  [
                    { id: 'mentions', label: `Web Mentions (${result.searchHits.length})` },
                    { id: 'dns', label: 'DNS & Mail' },
                    { id: 'site', label: `Site Emails (${result.siteSkippedReason ? '—' : result.domainSiteEmails.length})` },
                    { id: 'wayback', label: `Wayback (${result.waybackSkippedReason ? '—' : result.wayback?.snapshots.length ?? 0})` },
                  ] as const
                ).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setActiveTab(item.id)}
                    className={`rounded-md px-3 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                      activeTab === item.id
                        ? 'bg-white text-zinc-950 shadow-xs'
                        : 'text-zinc-600 hover:text-zinc-950'
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="p-5">
              {activeTab === 'mentions' && (
                <div className="space-y-5">
                  {/* Live Engine Status Grid */}
                  {result.engineStatuses.length > 0 && (
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4 border-b border-zinc-100 pb-4">
                      {result.engineStatuses.map((st) => (
                        <div
                          key={st.engine}
                          className={`rounded-lg border px-3 py-2 text-xs ${
                            !st.ok
                              ? 'border-amber-200 bg-amber-50/60'
                              : st.count > 0
                                ? 'border-emerald-200 bg-emerald-50/50'
                                : 'border-zinc-200 bg-zinc-50/60'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-semibold text-zinc-900">
                              {ENGINE_LABELS[st.engine] ?? st.engine}
                            </span>
                            <span
                              className={`font-mono text-[11px] font-medium tabular-nums ${
                                !st.ok
                                  ? 'text-amber-700'
                                  : st.count > 0
                                    ? 'text-emerald-700'
                                    : 'text-zinc-500'
                              }`}
                            >
                              {!st.ok ? 'Blocked' : `${st.count} ${st.count === 1 ? 'hit' : 'hits'}`}
                            </span>
                          </div>
                          {st.note && (
                            <p className="mt-1 text-[11px] leading-snug text-zinc-600">
                              {st.note}
                            </p>
                          )}
                        </div>
                      ))}
                    </div>
                  )}

                  {/* Direct Browser Search Links */}
                  <div className="flex flex-wrap items-center gap-2 rounded-lg border border-zinc-200 bg-zinc-50/70 px-3.5 py-2.5 text-xs">
                    <span className="font-medium text-zinc-600">Open directly in browser:</span>
                    {getDirectSearchLinks(result.query).map((link) => (
                      <a
                        key={link.label}
                        href={link.url}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 rounded-md border border-zinc-200 bg-white px-2.5 py-1 text-[11px] font-medium text-zinc-800 hover:border-blue-300 hover:text-blue-600"
                      >
                        {link.label}
                        <ExternalLink className="h-2.5 w-2.5 text-zinc-400" />
                      </a>
                    ))}
                  </div>

                  {result.searchHits.length === 0 ? (
                    <div className="py-10 text-center">
                      <Globe className="mx-auto h-6 w-6 text-zinc-300" />
                      <p className="mt-2 text-sm font-medium text-zinc-700">
                        No automated public matches returned for &ldquo;{result.query}&rdquo;.
                      </p>
                      <p className="mt-1 text-xs text-zinc-500">
                        Consumer search engines often challenge datacenter requests; use the direct browser buttons above to check Google, DuckDuckGo, Bing, Brave, Yahoo, or Have I Been Pwned directly.
                      </p>
                    </div>
                  ) : (
                    <div className="divide-y divide-zinc-100">
                      {result.searchHits.map((hit, idx) => (
                        <div
                          key={`${hit.urlHash}-${hit.engine}-${idx}`}
                          className="flex flex-col gap-2 py-3 sm:flex-row sm:items-start sm:justify-between"
                        >
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="rounded bg-zinc-100 px-1.5 py-0.5 text-[10px] font-medium uppercase text-zinc-600">
                                {ENGINE_LABELS[hit.engine] ?? hit.engine}
                              </span>
                              {hit.matchType === 'handle' && (
                                <span className="rounded bg-blue-50 border border-blue-200 px-1.5 py-0.5 text-[10px] font-medium text-blue-700">
                                  Handle match ({hit.topic})
                                </span>
                              )}
                              {hit.matchType === 'exact' && (
                                <span className="rounded bg-emerald-50 border border-emerald-200 px-1.5 py-0.5 text-[10px] font-medium text-emerald-700">
                                  Exact match
                                </span>
                              )}
                              <a
                                href={hit.url}
                                target="_blank"
                                rel="noreferrer"
                                className="truncate text-sm font-medium text-zinc-900 hover:text-blue-600"
                              >
                                {hit.title}
                              </a>
                            </div>
                            <a
                              href={hit.url}
                              target="_blank"
                              rel="noreferrer"
                              className="mt-0.5 inline-flex items-center gap-1 font-mono text-[11px] text-blue-600 hover:underline max-w-full"
                            >
                              <span className="truncate">{hit.url}</span>
                              <ExternalLink className="h-2.5 w-2.5 shrink-0" />
                            </a>
                            {hit.snippet && (
                              <p className="mt-1 text-xs leading-relaxed text-zinc-600 line-clamp-2">
                                {hit.snippet}
                              </p>
                            )}
                          </div>
                          <button
                            type="button"
                            onClick={() => onCrawlUrl(hit.url)}
                            className="shrink-0 self-start rounded-md border border-zinc-200 bg-white px-2.5 py-1 text-xs font-medium text-zinc-700 hover:bg-zinc-50"
                          >
                            Crawl Page
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {activeTab === 'dns' && (
                <div className="space-y-6">
                  {!result.dns ? (
                    <p className="py-8 text-center text-sm text-zinc-500">
                      DNS lookup was disabled for this run.
                    </p>
                  ) : (
                    <>
                      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                        <div className="rounded-lg border border-zinc-200 p-3.5">
                          <div className="text-[11px] font-medium text-zinc-500">Syntax &amp; Format</div>
                          <div className="mt-1 text-sm font-semibold text-zinc-900">
                            {result.dns.validFormat ? 'Valid format' : 'Invalid syntax'}
                          </div>
                          {result.queryType === 'email' && (
                            <div className="mt-0.5 text-xs text-zinc-500">
                              {result.dns.isRoleAddress ? 'Role-based address' : 'Personal / standard mailbox'}
                            </div>
                          )}
                        </div>

                        <div className="rounded-lg border border-zinc-200 p-3.5">
                          <div className="text-[11px] font-medium text-zinc-500">Mail Provider</div>
                          <div className="mt-1 truncate text-sm font-semibold text-zinc-900">
                            {result.dns.mailProviderHint || (result.dns.hasMx ? 'Custom MX' : 'No MX found')}
                          </div>
                          <div className="mt-0.5 text-xs text-zinc-500">
                            {result.dns.isDisposableDomain ? 'Disposable domain' : 'Non-disposable domain'}
                          </div>
                        </div>

                        <div className="rounded-lg border border-zinc-200 p-3.5">
                          <div className="text-[11px] font-medium text-zinc-500">SPF Record</div>
                          <div className="mt-1 text-sm font-semibold text-zinc-900">
                            {result.dns.spfRecord ? 'Configured' : 'Not detected'}
                          </div>
                          <div className="mt-0.5 text-xs text-zinc-500">Sender Policy Framework</div>
                        </div>

                        <div className="rounded-lg border border-zinc-200 p-3.5">
                          <div className="text-[11px] font-medium text-zinc-500">DMARC Record</div>
                          <div className="mt-1 text-sm font-semibold text-zinc-900">
                            {result.dns.dmarcRecord ? 'Configured' : 'Not detected'}
                          </div>
                          <div className="mt-0.5 text-xs text-zinc-500">_dmarc.{result.dns.domain}</div>
                        </div>
                      </div>

                      <div>
                        <div className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-zinc-700">
                          <Server className="h-3.5 w-3.5 text-zinc-500" />
                          MX Records ({result.dns.mxRecords.length})
                        </div>
                        {result.dns.mxRecords.length === 0 ? (
                          <p className="rounded-lg border border-zinc-200 bg-zinc-50 p-4 text-xs text-zinc-500">
                            No MX records returned for {result.dns.domain}.
                          </p>
                        ) : (
                          <table className="w-full text-left text-xs border border-zinc-200 rounded-lg overflow-hidden">
                            <thead className="bg-zinc-50 text-zinc-500">
                              <tr className="border-b border-zinc-200">
                                <th className="px-4 py-2 font-medium w-24">Priority</th>
                                <th className="px-4 py-2 font-medium">Mail Exchanger Host</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-zinc-100">
                              {result.dns.mxRecords.map((mx) => (
                                <tr key={`${mx.priority}-${mx.exchange}`}>
                                  <td className="px-4 py-2 font-mono text-zinc-600 tabular-nums">
                                    {mx.priority}
                                  </td>
                                  <td className="px-4 py-2 font-mono text-zinc-900">
                                    {mx.exchange}
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        )}
                      </div>

                      {(result.dns.spfRecord || result.dns.dmarcRecord) && (
                        <div className="space-y-3 border-t border-zinc-100 pt-4 text-xs">
                          {result.dns.spfRecord && (
                            <div>
                              <div className="mb-1 font-semibold text-zinc-700">SPF TXT Record</div>
                              <pre className="overflow-x-auto rounded-lg border border-zinc-200 bg-zinc-50 p-3 font-mono text-[11px] text-zinc-700">
                                {result.dns.spfRecord}
                              </pre>
                            </div>
                          )}
                          {result.dns.dmarcRecord && (
                            <div>
                              <div className="mb-1 font-semibold text-zinc-700">DMARC TXT Record</div>
                              <pre className="overflow-x-auto rounded-lg border border-zinc-200 bg-zinc-50 p-3 font-mono text-[11px] text-zinc-700">
                                {result.dns.dmarcRecord}
                              </pre>
                            </div>
                          )}
                        </div>
                      )}
                    </>
                  )}
                </div>
              )}

              {activeTab === 'site' && (
                <div>
                  {result.siteSkippedReason ? (
                    <div className="rounded-lg border border-amber-200 bg-amber-50 p-4 text-xs text-amber-800">
                      {result.siteSkippedReason}
                    </div>
                  ) : result.domainSiteEmails.length === 0 ? (
                    <div className="py-10 text-center">
                      <Mail className="mx-auto h-6 w-6 text-zinc-300" />
                      <p className="mt-2 text-sm font-medium text-zinc-700">
                        No public email addresses found across {result.domainPagesVisited} scanned pages of {result.domain}.
                      </p>
                      <button
                        type="button"
                        onClick={() => onCrawlUrl(`https://${result.domain}`)}
                        className="mt-3 text-xs font-medium text-blue-600 hover:underline"
                      >
                        Open {result.domain} in URL Crawler
                      </button>
                    </div>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-xs">
                        <thead>
                          <tr className="border-b border-zinc-200 text-zinc-500">
                            <th className="py-2 pr-3 font-medium">Email</th>
                            <th className="py-2 px-3 font-medium">Source</th>
                            <th className="py-2 px-3 font-medium">Found On</th>
                            <th className="py-2 pl-3 text-right font-medium">Action</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-zinc-100">
                          {result.domainSiteEmails.map((item) => (
                            <tr key={item.emailHash} className="hover:bg-zinc-50">
                              <td className="py-2.5 pr-3">
                                <a
                                  href={`mailto:${item.email}`}
                                  className="font-mono font-medium text-blue-600 hover:underline"
                                >
                                  {item.email}
                                </a>
                                {item.context && (
                                  <p className="mt-0.5 text-[11px] text-zinc-500 line-clamp-1">
                                    {item.context}
                                  </p>
                                )}
                              </td>
                              <td className="py-2.5 px-3 text-zinc-600 capitalize whitespace-nowrap">
                                {item.sources.join(', ')}
                              </td>
                              <td className="py-2.5 px-3 max-w-xs truncate font-mono text-[11px] text-zinc-600">
                                {item.foundOnUrls[0]}
                              </td>
                              <td className="py-2.5 pl-3 text-right whitespace-nowrap">
                                <button
                                  type="button"
                                  onClick={() => copyText(item.email)}
                                  className="inline-flex items-center gap-1 font-medium text-zinc-700 hover:text-blue-600"
                                >
                                  {copiedEmail === item.email ? (
                                    <Check className="h-3.5 w-3.5 text-emerald-600" />
                                  ) : (
                                    <Copy className="h-3.5 w-3.5" />
                                  )}
                                  {copiedEmail === item.email ? 'Copied' : 'Copy'}
                                </button>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              )}

              {activeTab === 'wayback' && (
                <div className="space-y-4">
                  {result.waybackSkippedReason ? (
                    <div className="rounded-lg border border-amber-200 bg-amber-50 p-4 text-xs text-amber-800">
                      {result.waybackSkippedReason}
                    </div>
                  ) : !result.wayback ? (
                    <p className="py-8 text-center text-sm text-zinc-500">
                      Wayback Archive lookup was disabled or unavailable.
                    </p>
                  ) : result.wayback.error ? (
                    <div className="rounded-lg border border-amber-200 bg-amber-50 p-4 text-xs text-amber-800">
                      {result.wayback.error}
                    </div>
                  ) : result.wayback.snapshots.length === 0 ? (
                    <div className="py-10 text-center">
                      <Archive className="mx-auto h-6 w-6 text-zinc-300" />
                      <p className="mt-2 text-sm font-medium text-zinc-700">
                        No Wayback snapshots found for {result.domain}.
                      </p>
                    </div>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-xs">
                        <thead>
                          <tr className="border-b border-zinc-200 text-zinc-500">
                            <th className="py-2 pr-3 font-medium">Captured</th>
                            <th className="py-2 px-3 font-medium">MIME</th>
                            <th className="py-2 px-3 font-medium">HTTP</th>
                            <th className="py-2 pl-3 text-right font-medium">Actions</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-zinc-100">
                          {result.wayback.snapshots.map((snap) => (
                            <tr key={`${snap.timestamp}-${snap.digest}`} className="hover:bg-zinc-50">
                              <td className="py-2.5 pr-3 font-mono text-zinc-800 whitespace-nowrap">
                                {snap.formattedDate}
                              </td>
                              <td className="py-2.5 px-3 font-mono text-zinc-600">
                                {snap.mimetype}
                              </td>
                              <td className="py-2.5 px-3 font-mono text-zinc-600">
                                {snap.statuscode}
                              </td>
                              <td className="py-2.5 pl-3 text-right whitespace-nowrap space-x-3">
                                <a
                                  href={snap.archiveUrl}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="font-medium text-zinc-700 hover:text-blue-600 hover:underline"
                                >
                                  Open
                                </a>
                                <button
                                  type="button"
                                  onClick={() => onCrawlUrl(snap.archiveUrl)}
                                  className="font-medium text-blue-600 hover:underline"
                                >
                                  Crawl Snapshot
                                </button>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
