# Harvest Studio

https://ai.studio/apps/f75cd46e-3553-44be-97e9-94d5669b6e04



A unified web scraping, multi-engine topic discovery, `robots.txt` & XML sitemap auditing, and Wayback Machine snapshot extraction workspace built with Node.js, Express, React, TypeScript, and Tailwind CSS.

## Features

- **URL Crawler & Content Extractor**
  - Configurable recursive crawl depth (`0–2`) and page cap (`1–15`), with optional same-domain restriction.
  - Rotating User-Agent pool (`rotate`, `desktop`, `mobile`) and automatic retry with backoff.
  - Normalized body text extraction, stopword-filtered keyword frequencies, and preprocessed token streams.
  - Custom CSS selector matching (`cheerio`), built-in pattern extractors (emails, financial amounts, `.gov`/`.edu` URLs, Bitcoin addresses), and custom regex extraction.
  - SHA-256 hashing for both URLs and extracted page content, plus HTTP response/security header inspection.

- **Multi-Engine Topic Discovery**
  - Queue up to 5 research topics (with built-in presets or custom entries) and query **DuckDuckGo**, **Wikipedia**, **Hacker News**, **Internet Archive**, and **Bing** concurrently.
  - Deduplicates discovered URLs by SHA-256 hash and supports one-click handoff into the URL Crawler.

- **Robots.txt & XML Sitemap Auditor**
  - Fetches and parses `/robots.txt` directives (`Allow`, `Disallow`, `Crawl-delay`, `Sitemap:`).
  - Flags common sensitive disallow patterns, wildcard extension rules, and oversized `robots.txt` files.
  - Recursively expands `sitemap.xml` and `sitemapindex` trees with live URL filtering and SHA-256 link hashes.

- **Wayback Machine CDX & Snapshot Extractor**
  - Checks Internet Archive availability and queries CDX snapshot history (`timestamp`, `statuscode`, `mimetype`, `digest`, byte size).
  - Extracts any historical snapshot directly through the crawler's HTML cleaner and link parser.

- **Collected Dataset Drawer**
  - Browser-persisted, SHA-256 deduplicated collection across all four modules with one-click **JSON**, **CSV**, and **URL list** export.

## Tech Stack

- **Backend**: Node.js 22, Express, `cheerio` (HTML/XML parsing), built-in `fetch`, `node:crypto`, and `node:dns`
- **Frontend**: React 19, TypeScript, Vite, Tailwind CSS v4, `lucide-react`

## Security & SSRF Safeguards

All outbound scraping requests (including every HTTP redirect hop) pass through `assertSafePublicUrl()` in `server/scraperEngine.ts`:
- Restricts protocols strictly to `http:` and `https:`.
- Resolves hostnames via DNS and blocks loopback (`127.0.0.0/8`, `::1`), link-local / cloud metadata (`169.254.0.0/16`), and private RFC1918/ULA network ranges (`10.0.0.0/8`, `172.16.0.0/12`, `192.168.0.0/16`, `fc00::/7`).

## Getting Started

### Prerequisites

- Node.js 22+
- npm

### Installation & Development

```bash
npm install
npm run dev
```

The server listens on `http://0.0.0.0:3000` (serving both the `/api/scrape/*` backend routes and the Vite frontend).

### Type Checking & Production Build

```bash
npm run lint
npm run build
NODE_ENV=production npm start
```

## API Endpoints

| Method | Endpoint | Description |
| :--- | :--- | :--- |
| `GET` | `/api/health` | Health check (`{ ok: true }`) |
| `POST` | `/api/scrape/crawl` | Recursive URL crawl & DOM/text/pattern extraction |
| `POST` | `/api/scrape/search` | Multi-engine topic discovery (`duckduckgo`, `wikipedia`, `hackernews`, `wayback`, `bing`) |
| `POST` | `/api/scrape/audit` | `robots.txt` directive audit and recursive XML sitemap expansion |
| `POST` | `/api/scrape/wayback` | Internet Archive availability and CDX snapshot history |

## Project Structure

```text
├── server.ts                  # Express server & Vite middleware / static hosting
├── server/
│   └── scraperEngine.ts       # SSRF guard, crawlers, search adapters, sitemap & Wayback engines
├── src/
│   ├── App.tsx                # Top-level workspace layout & dataset state
│   ├── types.ts               # Shared TypeScript interfaces
│   ├── index.css              # Tailwind CSS v4 configuration & typography variables
│   └── components/
│       ├── CrawlerView.tsx    # URL Crawler & Content Extractor
│       ├── TopicSearchView.tsx# Multi-Engine Topic Discovery
│       ├── SiteAuditView.tsx  # Robots.txt & XML Sitemap Auditor
│       ├── WaybackView.tsx    # Wayback Machine CDX & Snapshot Extractor
│       └── DatasetDrawer.tsx  # Saved dataset drawer & JSON/CSV exporters
├── CONTRIBUTING.md
├── LICENSE
├── package.json
└── vite.config.ts
```

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md) for development setup and pull request guidelines.

## License

Licensed under the [MIT License](LICENSE).

