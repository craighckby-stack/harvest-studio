import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  runCrawlJob,
  runEmailCrawl,
  runEmailLookup,
  runMultiEngineSearch,
  runSiteAudit,
  runWaybackSearch,
} from './server/scraperEngine.ts';
import type { SearchEngineId } from './src/types.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '1mb' }));

  const port = Number(process.env.PORT) || 3000;

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  app.post('/api/scrape/crawl', async (req, res) => {
    try {
      const body = req.body as {
        seedUrl?: string;
        maxDepth?: number;
        maxPages?: number;
        sameDomainOnly?: boolean;
        cssSelector?: string;
        customRegex?: string;
        userAgentMode?: 'rotate' | 'desktop' | 'mobile';
        timeoutMs?: number;
      };
      if (!body.seedUrl || typeof body.seedUrl !== 'string') {
        res.status(400).json({ error: 'seedUrl is required' });
        return;
      }
      const result = await runCrawlJob({
        seedUrl: body.seedUrl,
        maxDepth: body.maxDepth,
        maxPages: body.maxPages,
        sameDomainOnly: body.sameDomainOnly,
        cssSelector: body.cssSelector,
        customRegex: body.customRegex,
        userAgentMode: body.userAgentMode,
        timeoutMs: body.timeoutMs,
      });
      res.json(result);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Crawl job failed' });
    }
  });

  app.post('/api/scrape/emails', async (req, res) => {
    try {
      const body = req.body as {
        seedUrl?: string;
        maxDepth?: number;
        maxPages?: number;
        prioritizeContactPages?: boolean;
        includeObfuscated?: boolean;
      };
      if (!body.seedUrl || typeof body.seedUrl !== 'string') {
        res.status(400).json({ error: 'seedUrl is required' });
        return;
      }
      const result = await runEmailCrawl({
        seedUrl: body.seedUrl,
        maxDepth: body.maxDepth,
        maxPages: body.maxPages,
        prioritizeContactPages: body.prioritizeContactPages,
        includeObfuscated: body.includeObfuscated,
      });
      res.json(result);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Email crawl failed' });
    }
  });

  app.post('/api/scrape/email-lookup', async (req, res) => {
    try {
      const body = req.body as {
        query?: string;
        sources?: {
          dns?: boolean;
          site?: boolean;
          search?: boolean;
          wayback?: boolean;
        };
        engines?: SearchEngineId[];
      };
      if (!body.query || typeof body.query !== 'string') {
        res.status(400).json({ error: 'query (email or domain) is required' });
        return;
      }
      const result = await runEmailLookup({
        query: body.query,
        sources: body.sources,
        engines: body.engines,
      });
      res.json(result);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Email lookup failed' });
    }
  });

  app.post('/api/scrape/search', async (req, res) => {
    try {
      const body = req.body as {
        topics?: string[];
        engines?: SearchEngineId[];
        perEngineLimit?: number;
      };
      if (!Array.isArray(body.topics) || body.topics.length === 0) {
        res.status(400).json({ error: 'At least one search topic is required' });
        return;
      }
      const result = await runMultiEngineSearch({
        topics: body.topics,
        engines: Array.isArray(body.engines) ? body.engines : ['duckduckgo', 'wikipedia', 'hackernews'],
        perEngineLimit: body.perEngineLimit,
      });
      res.json(result);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Search failed' });
    }
  });

  app.post('/api/scrape/audit', async (req, res) => {
    try {
      const body = req.body as { url?: string };
      if (!body.url || typeof body.url !== 'string') {
        res.status(400).json({ error: 'url is required' });
        return;
      }
      const result = await runSiteAudit(body.url);
      res.json(result);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Site audit failed' });
    }
  });

  app.post('/api/scrape/wayback', async (req, res) => {
    try {
      const body = req.body as { url?: string; limit?: number };
      if (!body.url || typeof body.url !== 'string') {
        res.status(400).json({ error: 'url is required' });
        return;
      }
      const result = await runWaybackSearch(body.url, body.limit);
      res.json(result);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Wayback lookup failed' });
    }
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.join(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('/{*splat}', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(port, '0.0.0.0', () => {
    console.log(`Harvest Studio listening on http://0.0.0.0:${port}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
