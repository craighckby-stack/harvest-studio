import React, { useState } from 'react';
import { ArrowUpRight, BookmarkPlus, ExternalLink, Plus, Search, X } from 'lucide-react';
import type { CollectedDatasetItem, MultiSearchResponse, SearchEngineId } from '../types.ts';

interface TopicSearchViewProps {
  onCrawlUrl: (url: string) => void;
  onSaveItems: (items: Omit<CollectedDatasetItem, 'id' | 'collectedAt'>[]) => void;
}

const PRESET_TOPICS = [
  'Machine learning with Python',
  'Natural Language Processing',
  'React.js tutorial',
  'Cybersecurity fundamentals',
  'Data structures and algorithms',
  'Cloud computing architecture',
];

const ENGINES: Array<{
  id: SearchEngineId;
  label: string;
}> = [
  { id: 'duckduckgo', label: 'DuckDuckGo' },
  { id: 'bing', label: 'Bing' },
  { id: 'google-wayback', label: 'Google (Wayback)' },
  { id: 'github', label: 'GitHub' },
  { id: 'hackernews', label: 'Hacker News' },
  { id: 'stackexchange', label: 'Stack Overflow' },
  { id: 'wikipedia', label: 'Wikipedia' },
  { id: 'wayback', label: 'Internet Archive' },
];

export const TopicSearchView: React.FC<TopicSearchViewProps> = ({
  onCrawlUrl,
  onSaveItems,
}) => {
  const [topics, setTopics] = useState<string[]>(['Machine learning with Python']);
  const [topicInput, setTopicInput] = useState<string>('');
  const [selectedEngines, setSelectedEngines] = useState<SearchEngineId[]>([
    'github',
    'hackernews',
    'wikipedia',
    'stackexchange',
    'duckduckgo',
  ]);
  const [perEngineLimit, setPerEngineLimit] = useState<number>(6);
  const [loading, setLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [data, setData] = useState<MultiSearchResponse | null>(null);

  const addTopic = (val: string) => {
    const clean = val.trim();
    if (!clean || topics.includes(clean) || topics.length >= 5) return;
    setTopics((prev) => [...prev, clean]);
    setTopicInput('');
  };

  const removeTopic = (t: string) => {
    setTopics((prev) => prev.filter((item) => item !== t));
  };

  const toggleEngine = (id: SearchEngineId) => {
    setSelectedEngines((prev) =>
      prev.includes(id) ? (prev.length > 1 ? prev.filter((e) => e !== id) : prev) : [...prev, id],
    );
  };

  const executeSearch = async (activeTopics: string[]) => {
    if (activeTopics.length === 0) return;
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/scrape/search', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          topics: activeTopics,
          engines: selectedEngines,
          perEngineLimit,
        }),
      });
      const json = (await res.json()) as MultiSearchResponse & { error?: string };
      if (!res.ok) {
        throw new Error(json.error || `Search failed (${res.status})`);
      }
      setData(json);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Multi-engine search failed');
    } finally {
      setLoading(false);
    }
  };

  const handleRunSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    const activeTopics = topicInput.trim()
      ? [...new Set([...topics, topicInput.trim()])].slice(0, 5)
      : topics;
    if (activeTopics.length === 0) return;
    if (topicInput.trim()) {
      setTopics(activeTopics);
      setTopicInput('');
    }
    await executeSearch(activeTopics);
  };

  const saveAllResults = () => {
    if (!data) return;
    onSaveItems(
      data.results.map((hit) => ({
        url: hit.url,
        urlHash: hit.urlHash,
        sourceModule: 'multi-search',
        title: hit.title,
        summary: hit.snippet,
        meta: `${hit.engine} · ${hit.topic}`,
      })),
    );
  };

  return (
    <div className="space-y-6">
      <div className="max-w-2xl">
        <h1 className="text-2xl font-semibold tracking-tight text-zinc-950">
          Multi-Engine Topic Discovery
        </h1>
        <p className="mt-1.5 text-sm leading-relaxed text-zinc-600">
          Harvest links across DuckDuckGo, Wikipedia, Hacker News, and Internet Archive for queued research topics, deduplicated by URL SHA-256 hash.
        </p>
      </div>

      <form
        onSubmit={handleRunSearch}
        className="rounded-xl border border-zinc-200/90 bg-white p-5 shadow-[0_1px_2px_rgba(0,0,0,0.03)] space-y-4"
      >
        <div className="flex flex-col gap-3 md:flex-row md:items-end">
          <div className="flex-1">
            <label htmlFor="topic-input" className="mb-1.5 block text-xs font-medium text-zinc-700">
              Add Topic (up to 5 queued)
            </label>
            <div className="flex gap-2">
              <div className="relative flex-1">
                <Search className="pointer-events-none absolute top-2.5 left-3 h-4 w-4 text-zinc-400" />
                <input
                  id="topic-input"
                  type="text"
                  value={topicInput}
                  onChange={(e) => setTopicInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && topicInput.trim()) {
                      e.preventDefault();
                      addTopic(topicInput);
                    }
                  }}
                  placeholder="Enter a topic or keyword…"
                  className="w-full rounded-lg border border-zinc-300 bg-white py-2 pr-3 pl-9 text-sm text-zinc-900 placeholder-zinc-400 focus:border-blue-600 focus:outline-none"
                />
              </div>
              <button
                type="button"
                onClick={() => addTopic(topicInput)}
                disabled={!topicInput.trim() || topics.length >= 5}
                className="inline-flex items-center gap-1 rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm font-medium text-zinc-700 hover:bg-zinc-50 disabled:opacity-40 whitespace-nowrap shrink-0"
              >
                <Plus className="h-4 w-4" />
                Queue
              </button>
            </div>
          </div>

          <div>
            <label htmlFor="engine-limit" className="mb-1.5 block text-xs font-medium text-zinc-700">
              Results / Engine
            </label>
            <select
              id="engine-limit"
              value={perEngineLimit}
              onChange={(e) => setPerEngineLimit(Number(e.target.value))}
              className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 focus:border-blue-600 focus:outline-none"
            >
              <option value={5}>5</option>
              <option value={8}>8</option>
              <option value={12}>12</option>
            </select>
          </div>

          <button
            type="submit"
            disabled={loading || (topics.length === 0 && !topicInput.trim())}
            className="inline-flex items-center justify-center gap-2 rounded-lg bg-blue-600 px-5 py-2 text-sm font-medium text-white transition-colors hover:bg-blue-700 disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            <Search className="h-4 w-4" />
            {loading ? 'Harvesting…' : 'Discover Links'}
          </button>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-4 border-t border-zinc-100 pt-4">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-medium text-zinc-500">Queued:</span>
            {topics.length === 0 && <span className="text-xs text-zinc-400">None selected</span>}
            {topics.map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => removeTopic(t)}
                className="inline-flex items-center gap-1.5 rounded-md border border-zinc-200 bg-zinc-100 px-2.5 py-1 text-xs font-medium text-zinc-800 hover:bg-zinc-200 whitespace-nowrap"
              >
                <span>{t}</span>
                <X className="h-3 w-3 text-zinc-500" />
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-3">
            {ENGINES.map((engine) => (
              <label
                key={engine.id}
                className="flex cursor-pointer items-center gap-1.5 text-xs font-medium text-zinc-700"
              >
                <input
                  type="checkbox"
                  checked={selectedEngines.includes(engine.id)}
                  onChange={() => toggleEngine(engine.id)}
                  className="h-4 w-4 rounded border-zinc-300 text-blue-600"
                />
                {engine.label}
              </label>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs text-zinc-500">
          <span>Preset topics:</span>
          {PRESET_TOPICS.map((preset) => (
            <button
              key={preset}
              type="button"
              onClick={() => addTopic(preset)}
              className="text-blue-600 hover:underline whitespace-nowrap"
            >
              + {preset}
            </button>
          ))}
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

      {!loading && !data && !error && (
        <div className="space-y-3">
          <div className="text-xs font-medium text-zinc-500">One-click discovery batches</div>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            {[
              {
                label: 'Web Scraping & Parsers',
                topicsBatch: ['Python web scraping', 'Cheerio HTML parser'],
              },
              {
                label: 'Applied NLP & Embeddings',
                topicsBatch: ['Natural Language Processing', 'Vector embeddings'],
              },
              {
                label: 'App Security & Recon',
                topicsBatch: ['Robots.txt security', 'HTTP security headers'],
              },
            ].map((batch) => (
              <button
                key={batch.label}
                type="button"
                onClick={() => {
                  setTopics(batch.topicsBatch);
                  void executeSearch(batch.topicsBatch);
                }}
                className="group flex flex-col justify-between rounded-xl border border-zinc-200/90 bg-white p-5 text-left transition-colors hover:border-zinc-300 hover:bg-zinc-50/60"
              >
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-semibold text-zinc-900">{batch.label}</span>
                    <ArrowUpRight className="h-4 w-4 text-zinc-400 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-blue-600" />
                  </div>
                  <p className="mt-1.5 text-xs text-zinc-600">
                    {batch.topicsBatch.join(' · ')}
                  </p>
                </div>
                <div className="mt-4 text-[11px] font-medium text-blue-600">Run batch</div>
              </button>
            ))}
          </div>
        </div>
      )}

      {!loading && data && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-4 border-b border-zinc-200 pb-3 text-xs text-zinc-600">
            <div className="flex flex-wrap items-center gap-3 tabular-nums">
              <span>
                Unique URLs <strong className="font-semibold text-zinc-950">{data.totalUniqueUrls}</strong>
              </span>
              {data.engineStatuses.map((st) => (
                <React.Fragment key={st.engine}>
                  <span aria-hidden="true">·</span>
                  <span className={st.ok ? 'text-zinc-700' : 'text-amber-700'}>
                    <span className="capitalize font-medium">{st.engine}</span>: {st.count} ({st.durationMs} ms)
                    {st.note ? ` — ${st.note}` : ''}
                  </span>
                </React.Fragment>
              ))}
            </div>
            <button
              type="button"
              onClick={saveAllResults}
              disabled={data.results.length === 0}
              className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 bg-white px-3 py-1.5 text-xs font-medium text-zinc-700 hover:bg-zinc-50 disabled:opacity-40 whitespace-nowrap"
            >
              <BookmarkPlus className="h-3.5 w-3.5 text-blue-600" />
              Save All to Dataset
            </button>
          </div>

          <div className="overflow-hidden rounded-xl border border-zinc-200/90 bg-white">
            {data.results.length === 0 ? (
              <div className="p-10 text-center text-sm text-zinc-500">
                No organic results returned for the selected query and engines.
              </div>
            ) : (
              <table className="w-full text-left text-xs">
                <thead className="border-b border-zinc-200 bg-zinc-50/70 text-zinc-500">
                  <tr>
                    <th className="py-3 px-4 font-medium">Result</th>
                    <th className="py-3 px-4 font-medium">Source & Topic</th>
                    <th className="py-3 px-4 font-medium">URL SHA-256</th>
                    <th className="py-3 px-4 text-right font-medium">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-100">
                  {data.results.map((hit, idx) => (
                    <tr key={`${hit.urlHash}-${idx}`} className="hover:bg-zinc-50/80">
                      <td className="py-3 px-4 max-w-xl">
                        <div className="text-sm font-medium text-zinc-900">{hit.title}</div>
                        <a
                          href={hit.url}
                          target="_blank"
                          rel="noreferrer"
                          className="mt-0.5 inline-flex items-center gap-1 font-mono text-[11px] text-blue-600 hover:underline max-w-full"
                        >
                          <span className="truncate">{hit.url}</span>
                          <ExternalLink className="h-3 w-3 shrink-0" />
                        </a>
                        {hit.snippet && (
                          <p className="mt-1 line-clamp-2 text-xs text-zinc-600">{hit.snippet}</p>
                        )}
                      </td>
                      <td className="py-3 px-4 text-zinc-600 whitespace-nowrap">
                        <div className="capitalize font-medium text-zinc-800">{hit.engine}</div>
                        <div className="text-[11px] text-zinc-500">{hit.topic}</div>
                      </td>
                      <td className="py-3 px-4 font-mono text-[11px] text-zinc-500 whitespace-nowrap">
                        {hit.urlHash.slice(0, 12)}
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap space-x-3">
                        <button
                          type="button"
                          onClick={() => onCrawlUrl(hit.url)}
                          className="font-medium text-blue-600 hover:underline"
                        >
                          Deep Crawl
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            onSaveItems([
                              {
                                url: hit.url,
                                urlHash: hit.urlHash,
                                sourceModule: 'multi-search',
                                title: hit.title,
                                summary: hit.snippet,
                                meta: `${hit.engine} · ${hit.topic}`,
                              },
                            ])
                          }
                          className="font-medium text-zinc-600 hover:text-zinc-950"
                        >
                          Save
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
