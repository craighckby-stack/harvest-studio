# Contributing

Contributions are welcome!

1. Fork the repository and create a feature branch from `main`.
2. Install dependencies with `npm install` and start the dev server with `npm run dev`.
3. Run `npm run lint` and `npm run build` before opening a pull request to verify TypeScript types and the production bundle.
4. Keep outbound network changes compliant with `assertSafePublicUrl()` in `server/scraperEngine.ts` and avoid adding hardcoded secrets or mock responses.
