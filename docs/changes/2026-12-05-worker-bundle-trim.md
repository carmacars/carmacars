# Worker bundle trimmed to 40 MiB (Dec 5)

The Worker bundle (the standby build, `npm run cf:build`) was 64.4 MiB. It is 40.1 MiB now and the size budget is back to 58 MiB.

- **Cause.** Turbopack writes the server modules each route reaches through its server actions into every route's chunks: 29 MiB of the 64 MiB were copies (the agreement, amendment, e-sign and card modules each sit in 150 to 800 chunks). No Next.js chunking option changes this on the server; `turbopackServerSideNestedAsyncChunking` panics Turbopack in 16.3.8.
- **Fix 1.** The Worker is built with Webpack (`npm run build:worker`, set as `buildCommand` in `open-next.config.ts`). Webpack shares the modules: 60.4 MiB.
- **Fix 2.** `scripts/worker-size.mjs patch` also writes each module-map entry of the page manifests once (the same entries repeat on every page): 40.1 MiB. On the Turbopack build this patch alone gives 63.1.
- Production (the Node build, `build:node`) and the tests (`next start`) are unchanged: still Turbopack. Only the Worker build changed.
- If the Worker is ever deployed again, run its workerd smoke first: the Worker build is now Webpack, which the site's tests do not run.

## Guides
No guide change: build configuration only, no screen changes.
