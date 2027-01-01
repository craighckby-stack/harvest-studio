import React, { useEffect, useState } from 'react';
import { CheckCircle2 } from 'lucide-react';
import { CrawlerView } from './components/CrawlerView.tsx';
import { DatasetDrawer } from './components/DatasetDrawer.tsx';
import { EmailCrawlerView } from './components/EmailCrawlerView.tsx';
import { EmailLookupView } from './components/EmailLookupView.tsx';
import { SiteAuditView } from './components/SiteAuditView.tsx';
import { TopicSearchView } from './components/TopicSearchView.tsx';
import { WaybackView } from './components/WaybackView.tsx';
import type { CollectedDatasetItem } from './types.ts';

type WorkspaceModule = 'crawler' | 'emails' | 'email-lookup' | 'search' | 'audit' | 'wayback';

const DATASET_STORAGE_KEY = 'harvest_studio_dataset_v1';

const NAV_ITEMS: Array<{ id: WorkspaceModule; label: string }> = [
  { id: 'crawler', label: 'URL Crawler' },
  { id: 'emails', label: 'Email Crawler' },
  { id: 'email-lookup', label: 'Email Lookup' },
  { id: 'search', label: 'Topic Discovery' },
  { id: 'audit', label: 'Robots & Sitemaps' },
  { id: 'wayback', label: 'Wayback Archive' },
];

export function App() {
  const [activeModule, setActiveModule] = useState<WorkspaceModule>('crawler');
  const [crawlRequest, setCrawlRequest] = useState<{ url: string; seq: number } | null>(null);
  const [drawerOpen, setDrawerOpen] = useState<boolean>(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [dataset, setDataset] = useState<CollectedDatasetItem[]>(() => {
    try {
      const saved = localStorage.getItem(DATASET_STORAGE_KEY);
      return saved ? (JSON.parse(saved) as CollectedDatasetItem[]) : [];
    } catch {
      return [];
    }
  });

  useEffect(() => {
    try {
      localStorage.setItem(DATASET_STORAGE_KEY, JSON.stringify(dataset));
    } catch {
      // ignore quota errors
    }
  }, [dataset]);

  useEffect(() => {
    if (!toastMessage) return;
    const timer = setTimeout(() => setToastMessage(null), 2600);
    return () => clearTimeout(timer);
  }, [toastMessage]);

  const handleSaveItems = (
    incoming: Omit<CollectedDatasetItem, 'id' | 'collectedAt'>[],
  ) => {
    if (incoming.length === 0) return;
    const seenUrls = new Set(dataset.map((item) => item.url));
    const now = new Date().toISOString();
    const additions: CollectedDatasetItem[] = [];
    for (const item of incoming) {
      if (seenUrls.has(item.url)) continue;
      seenUrls.add(item.url);
      additions.push({
        ...item,
        id: `${item.urlHash}-${Math.random().toString(36).slice(2, 7)}`,
        collectedAt: now,
      });
    }
    if (additions.length > 0) {
      setDataset((prev) => [...additions, ...prev]);
      setToastMessage(
        `Saved ${additions.length} unique ${additions.length === 1 ? 'record' : 'records'} to Dataset`,
      );
    } else {
      setToastMessage('All selected URLs are already in Dataset');
    }
  };

  const handleCrawlUrl = (url: string) => {
    setCrawlRequest((prev) => ({ url, seq: (prev?.seq ?? 0) + 1 }));
    setActiveModule('crawler');
  };

  const handleRemoveItem = (id: string) => {
    setDataset((prev) => prev.filter((item) => item.id !== id));
  };

  const handleClearDataset = () => {
    setDataset([]);
  };

  return (
    <div className="min-h-screen bg-zinc-50 text-zinc-900 flex flex-col">
      {/* 3-Zone Top Bar Contract */}
      <header className="sticky top-0 z-30 border-b border-zinc-200/90 bg-white/95 backdrop-blur-sm">
        <div className="mx-auto flex max-w-[1360px] items-center justify-between gap-8 px-6 py-3.5">
          <button
            type="button"
            onClick={() => setActiveModule('crawler')}
            className="font-display text-lg font-semibold tracking-tight text-zinc-950 whitespace-nowrap shrink-0"
          >
            Harvest Studio
          </button>

          <nav className="hidden md:flex items-center gap-7 overflow-x-auto">
            {NAV_ITEMS.map((item) => {
              const isActive = activeModule === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveModule(item.id)}
                  className={`border-b-2 py-1 text-sm font-medium transition-colors whitespace-nowrap shrink-0 ${
                    isActive
                      ? 'border-blue-600 text-zinc-950'
                      : 'border-transparent text-zinc-500 hover:text-zinc-900'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </nav>

          <div className="flex items-center shrink-0">
            <button
              type="button"
              onClick={() => setDrawerOpen(true)}
              className="rounded-lg bg-zinc-950 px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-zinc-800 whitespace-nowrap shrink-0 tabular-nums"
            >
              Dataset ({dataset.length})
            </button>
          </div>
        </div>

        <div className="flex md:hidden items-center gap-4 overflow-x-auto border-t border-zinc-100 px-4 py-2">
          {NAV_ITEMS.map((item) => {
            const isActive = activeModule === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveModule(item.id)}
                className={`text-xs font-medium whitespace-nowrap shrink-0 ${
                  isActive ? 'text-blue-600 font-semibold' : 'text-zinc-600'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </div>
      </header>

      <main className="mx-auto w-full max-w-[1360px] flex-1 px-6 py-8">
        {activeModule === 'crawler' && (
          <CrawlerView crawlRequest={crawlRequest} onSaveItems={handleSaveItems} />
        )}
        {activeModule === 'emails' && (
          <EmailCrawlerView onCrawlUrl={handleCrawlUrl} onSaveItems={handleSaveItems} />
        )}
        {activeModule === 'email-lookup' && (
          <EmailLookupView onCrawlUrl={handleCrawlUrl} onSaveItems={handleSaveItems} />
        )}
        {activeModule === 'search' && (
          <TopicSearchView onCrawlUrl={handleCrawlUrl} onSaveItems={handleSaveItems} />
        )}
        {activeModule === 'audit' && (
          <SiteAuditView onCrawlUrl={handleCrawlUrl} onSaveItems={handleSaveItems} />
        )}
        {activeModule === 'wayback' && (
          <WaybackView onCrawlUrl={handleCrawlUrl} onSaveItems={handleSaveItems} />
        )}
      </main>

      <footer className="border-t border-zinc-200/80 bg-white">
        <div className="mx-auto flex max-w-[1360px] flex-wrap items-center justify-between gap-4 px-6 py-4 text-xs text-zinc-500">
          <span>Harvest Studio</span>
          <span>Live server-side extraction · Browser-local dataset export</span>
        </div>
      </footer>

      {toastMessage && (
        <div
          role="status"
          className="fixed right-6 bottom-6 z-40 flex items-center gap-2 rounded-lg border border-zinc-200 bg-zinc-950 px-4 py-2.5 text-xs font-medium text-white shadow-lg"
        >
          <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0" />
          <span>{toastMessage}</span>
        </div>
      )}

      {drawerOpen && (
        <DatasetDrawer
          items={dataset}
          onClose={() => setDrawerOpen(false)}
          onRemove={handleRemoveItem}
          onClear={handleClearDataset}
          onCrawlUrl={handleCrawlUrl}
        />
      )}
    </div>
  );
}

export default App;
