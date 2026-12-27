import React, { useEffect, useState } from 'react';
import { Check, Copy, Download, ExternalLink, Trash2, X } from 'lucide-react';
import type { CollectedDatasetItem } from '../types.ts';

interface DatasetDrawerProps {
  items: CollectedDatasetItem[];
  onClose: () => void;
  onRemove: (id: string) => void;
  onClear: () => void;
  onCrawlUrl: (url: string) => void;
}

export const DatasetDrawer: React.FC<DatasetDrawerProps> = ({
  items,
  onClose,
  onRemove,
  onClear,
  onCrawlUrl,
}) => {
  const [copiedUrls, setCopiedUrls] = useState(false);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const exportJson = () => {
    const blob = new Blob([JSON.stringify(items, null, 2)], {
      type: 'application/json;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `harvest-dataset-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const exportCsv = () => {
    const escape = (v: string) => `"${v.replace(/"/g, '""')}"`;
    const header = ['url', 'url_sha256', 'source_module', 'title', 'summary', 'collected_at', 'meta'].join(',');
    const rows = items.map((item) =>
      [
        escape(item.url),
        escape(item.urlHash),
        escape(item.sourceModule),
        escape(item.title),
        escape(item.summary),
        escape(item.collectedAt),
        escape(item.meta),
      ].join(','),
    );
    const csv = [header, ...rows].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `harvest-dataset-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const copyAllUrls = async () => {
    const text = items.map((i) => i.url).join('\n');
    await navigator.clipboard.writeText(text);
    setCopiedUrls(true);
    setTimeout(() => setCopiedUrls(false), 1600);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-zinc-950/25 backdrop-blur-[1px]"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="flex h-full w-full max-w-xl flex-col border-l border-zinc-200 bg-white shadow-xl">
        <div className="flex items-center justify-between border-b border-zinc-200 px-6 py-4">
          <div>
            <h2 className="text-base font-semibold text-zinc-950">Collected Dataset</h2>
            <p className="mt-0.5 text-xs text-zinc-500 tabular-nums">
              {items.length} SHA-256 deduplicated records saved locally
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-2 text-zinc-400 transition-colors hover:bg-zinc-100 hover:text-zinc-700"
            aria-label="Close dataset drawer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-200 bg-zinc-50 px-6 py-3">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={exportJson}
              disabled={items.length === 0}
              className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 bg-white px-3 py-1.5 text-xs font-medium text-zinc-700 transition-colors hover:bg-zinc-100 disabled:opacity-40 whitespace-nowrap shrink-0"
            >
              <Download className="h-3.5 w-3.5" />
              Export JSON
            </button>
            <button
              type="button"
              onClick={exportCsv}
              disabled={items.length === 0}
              className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 bg-white px-3 py-1.5 text-xs font-medium text-zinc-700 transition-colors hover:bg-zinc-100 disabled:opacity-40 whitespace-nowrap shrink-0"
            >
              <Download className="h-3.5 w-3.5" />
              Export CSV
            </button>
            <button
              type="button"
              onClick={copyAllUrls}
              disabled={items.length === 0}
              className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 bg-white px-3 py-1.5 text-xs font-medium text-zinc-700 transition-colors hover:bg-zinc-100 disabled:opacity-40 whitespace-nowrap shrink-0"
            >
              {copiedUrls ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
              {copiedUrls ? 'Copied URLs' : 'Copy URLs'}
            </button>
          </div>
          <button
            type="button"
            onClick={onClear}
            disabled={items.length === 0}
            className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-medium text-red-600 transition-colors hover:bg-red-50 disabled:opacity-40 whitespace-nowrap shrink-0"
          >
            <Trash2 className="h-3.5 w-3.5" />
            Clear All
          </button>
        </div>

        <div className="flex-1 overflow-y-auto divide-y divide-zinc-100">
          {items.length === 0 ? (
            <div className="flex h-64 flex-col items-center justify-center px-8 text-center">
              <p className="text-sm font-medium text-zinc-700">No scraped items saved yet</p>
              <p className="mt-1 text-xs text-zinc-500">
                Save results from URL Crawler, Topic Discovery, Robots &amp; Sitemaps, or Wayback Archive to build an exportable dataset.
              </p>
            </div>
          ) : (
            items.map((item) => (
              <div key={item.id} className="px-6 py-4 hover:bg-zinc-50/80">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-medium text-zinc-900 truncate">
                      {item.title || item.url}
                    </div>
                    <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-zinc-500">
                      <span className="capitalize">{item.sourceModule.replace('-', ' ')}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono">{item.urlHash.slice(0, 12)}</span>
                      {item.meta && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>{item.meta}</span>
                        </>
                      )}
                    </div>
                    <a
                      href={item.url}
                      target="_blank"
                      rel="noreferrer"
                      className="mt-1 inline-flex items-center gap-1 font-mono text-xs text-blue-600 hover:underline truncate max-w-full"
                    >
                      <span className="truncate">{item.url}</span>
                      <ExternalLink className="h-3 w-3 shrink-0" />
                    </a>
                    {item.summary && (
                      <p className="mt-1.5 line-clamp-2 text-xs text-zinc-600">{item.summary}</p>
                    )}
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    <button
                      type="button"
                      onClick={() => {
                        onCrawlUrl(item.url);
                        onClose();
                      }}
                      className="rounded-md border border-zinc-200 bg-white px-2.5 py-1 text-xs font-medium text-zinc-700 hover:bg-zinc-100 whitespace-nowrap"
                    >
                      Crawl
                    </button>
                    <button
                      type="button"
                      onClick={() => onRemove(item.id)}
                      className="rounded-md p-1.5 text-zinc-400 hover:bg-zinc-100 hover:text-red-600"
                      aria-label="Remove item"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
};
