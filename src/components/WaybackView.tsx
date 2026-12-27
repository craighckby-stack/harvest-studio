import React, { useState } from 'react';
import { Archive, ArrowUpRight, BookmarkPlus, ExternalLink } from 'lucide-react';
import type { CollectedDatasetItem, WaybackSearchResponse } from '../types.ts';

interface WaybackViewProps {
  onCrawlUrl: (url: string) => void;
  onSaveItems: (items: Omit<CollectedDatasetItem, 'id' | 'collectedAt'>[]) => void;
}

const WAYBACK_PRESETS = [
  { label: 'Example.com History', url: 'https://example.com', note: 'Earliest 2002–2003 IANA snapshots' },
  { label: 'Python.org Archive', url: 'https://www.python.org', note: 'Historical releases and docs snapshots' },
  { label: 'W3C Specification Home', url: 'https://www.w3.org', note: 'Web standards archival timeline' },
];

export const WaybackView: React.FC<WaybackViewProps> = ({ onCrawlUrl, onSaveItems }) => {
  const [urlInput, setUrlInput] = useState<string>('https://example.com');
  const [limit, setLimit] = useState<number>(20);
  const [loading, setLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [data, setData] = useState<WaybackSearchResponse | null>(null);

  const executeLookup = async (target: string) => {
    const clean = target.trim();
    if (!clean) return;
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/scrape/wayback', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: clean, limit }),
      });
      const json = (await res.json()) as WaybackSearchResponse & { error?: string };
      if (!res.ok) {
        throw new Error(json.error || `Wayback lookup failed (${res.status})`);
      }
      setData(json);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Wayback lookup failed');
    } finally {
      setLoading(false);
    }
  };

  const runLookup = async (e: React.FormEvent) => {
    e.preventDefault();
    await executeLookup(urlInput);
  };

  return (
    <div className="space-y-6">
      <div className="max-w-2xl">
        <h1 className="text-2xl font-semibold tracking-tight text-zinc-950">
          Wayback Machine CDX & Snapshot Extractor
        </h1>
        <p className="mt-1.5 text-sm leading-relaxed text-zinc-600">
          Query the Internet Archive CDX index for historical snapshots, inspect content digests, and extract archived pages directly through the crawler.
        </p>
      </div>

      <form
        onSubmit={runLookup}
        className="rounded-xl border border-zinc-200/90 bg-white p-5 shadow-[0_1px_2px_rgba(0,0,0,0.03)]"
      >
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
          <div className="flex-1">
            <label htmlFor="wb-url" className="mb-1.5 block text-xs font-medium text-zinc-700">
              Archived Target URL
            </label>
            <input
              id="wb-url"
              type="text"
              value={urlInput}
              onChange={(e) => setUrlInput(e.target.value)}
              placeholder="https://example.com"
              className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 font-mono text-sm text-zinc-900 placeholder-zinc-400 focus:border-blue-600 focus:outline-none"
            />
          </div>
          <div>
            <label htmlFor="wb-limit" className="mb-1.5 block text-xs font-medium text-zinc-700">
              Snapshots
            </label>
            <select
              id="wb-limit"
              value={limit}
              onChange={(e) => setLimit(Number(e.target.value))}
              className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 focus:border-blue-600 focus:outline-none"
            >
              <option value={10}>10</option>
              <option value={20}>20</option>
              <option value={40}>40</option>
            </select>
          </div>
          <button
            type="submit"
            disabled={loading}
            className="inline-flex items-center justify-center gap-2 rounded-lg bg-blue-600 px-5 py-2 text-sm font-medium text-white transition-colors hover:bg-blue-700 disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            <Archive className="h-4 w-4" />
            {loading ? 'Querying CDX…' : 'Fetch Snapshots'}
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
            <div className="h-3 w-5/6 rounded bg-zinc-100" />
          </div>
        </div>
      )}

      {!loading && !data && !error && (
        <div className="space-y-3">
          <div className="text-xs font-medium text-zinc-500">Quick-start archive lookups</div>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            {WAYBACK_PRESETS.map((preset) => (
              <button
                key={preset.url}
                type="button"
                onClick={() => {
                  setUrlInput(preset.url);
                  void executeLookup(preset.url);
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

      {!loading && data && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-200 pb-3 text-xs text-zinc-600">
            <div className="flex flex-wrap items-center gap-3 tabular-nums">
              <span>
                Snapshots found <strong className="font-semibold text-zinc-950">{data.snapshots.length}</strong>
              </span>
              {data.closestAvailable.available && data.closestAvailable.url && (
                <>
                  <span aria-hidden="true">·</span>
                  <a
                    href={data.closestAvailable.url}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 font-medium text-blue-600 hover:underline"
                  >
                    Latest Archive Snapshot
                    <ExternalLink className="h-3 w-3" />
                  </a>
                </>
              )}
            </div>
            {data.snapshots.length > 0 && (
              <button
                type="button"
                onClick={() =>
                  onSaveItems(
                    data.snapshots.map((s) => ({
                      url: s.archiveUrl,
                      urlHash: s.digest || s.timestamp,
                      sourceModule: 'wayback',
                      title: `${s.original} (${s.formattedDate})`,
                      summary: `Wayback CDX snapshot · HTTP ${s.statuscode} · ${s.mimetype}`,
                      meta: `${s.length.toLocaleString()} bytes`,
                    })),
                  )
                }
                className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 bg-white px-3 py-1.5 text-xs font-medium text-zinc-700 hover:bg-zinc-50 whitespace-nowrap"
              >
                <BookmarkPlus className="h-3.5 w-3.5 text-blue-600" />
                Save Snapshots
              </button>
            )}
          </div>

          {data.error && (
            <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-800">
              {data.error}
            </div>
          )}

          <div className="overflow-hidden rounded-xl border border-zinc-200/90 bg-white">
            {data.snapshots.length === 0 ? (
              <div className="p-10 text-center text-sm text-zinc-500">
                No Wayback Machine snapshots returned for this URL.
              </div>
            ) : (
              <table className="w-full text-left text-xs">
                <thead className="border-b border-zinc-200 bg-zinc-50/70 text-zinc-500">
                  <tr>
                    <th className="py-3 px-4 font-medium">Captured</th>
                    <th className="py-3 px-4 font-medium">Status</th>
                    <th className="py-3 px-4 font-medium">MIME Type</th>
                    <th className="py-3 px-4 text-right font-medium">Bytes</th>
                    <th className="py-3 px-4 font-medium">Digest</th>
                    <th className="py-3 px-4 text-right font-medium">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-100">
                  {data.snapshots.map((snap) => (
                    <tr key={`${snap.timestamp}-${snap.digest}`} className="hover:bg-zinc-50">
                      <td className="py-3 px-4 font-mono text-zinc-900 tabular-nums whitespace-nowrap">
                        <a
                          href={snap.archiveUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 text-blue-600 hover:underline"
                        >
                          {snap.formattedDate}
                          <ExternalLink className="h-3 w-3" />
                        </a>
                      </td>
                      <td className="py-3 px-4 font-mono text-zinc-700 tabular-nums">
                        {snap.statuscode}
                      </td>
                      <td className="py-3 px-4 text-zinc-600">{snap.mimetype}</td>
                      <td className="py-3 px-4 text-right font-mono text-zinc-600 tabular-nums">
                        {snap.length.toLocaleString()}
                      </td>
                      <td className="py-3 px-4 font-mono text-[11px] text-zinc-500">
                        {snap.digest.slice(0, 12)}
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => onCrawlUrl(snap.archiveUrl)}
                          className="font-medium text-blue-600 hover:underline"
                        >
                          Extract Snapshot
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
