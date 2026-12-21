// OpenNext for Cloudflare Workers (docs/decisions/0001-zero-fixed-fee-stack.md).
// Cached pages live in R2; time-based revalidation is queued through a Durable Object;
// revalidateTag is tracked in D1. All three are on Cloudflare's free plan.
import { defineCloudflareConfig } from '@opennextjs/cloudflare';
import r2IncrementalCache from '@opennextjs/cloudflare/overrides/incremental-cache/r2-incremental-cache';
import { withRegionalCache } from '@opennextjs/cloudflare/overrides/incremental-cache/regional-cache';
import doQueue from '@opennextjs/cloudflare/overrides/queue/do-queue';
import d1NextTagCache from '@opennextjs/cloudflare/overrides/tag-cache/d1-next-tag-cache';
import { withEdgeGeneration } from './src/lib/edge/tag-cache-gen';

// The Worker is built with Webpack (npm run build:worker): Turbopack writes each route's server-action modules into every
// route's chunks (29 MiB of repeats of 64 MiB, Dec 5 2026); Webpack shares them, 40 MiB with scripts/worker-size.mjs.
const config = {
  ...defineCloudflareConfig({
    incrementalCache: withRegionalCache(r2IncrementalCache, { mode: 'long-lived' }),
    queue: doQueue,
    // a rebuild on demand also retires the Worker entry's edge copies of the public pages (src/lib/edge/page-cache.ts)
    tagCache: withEdgeGeneration(d1NextTagCache),
    enableCacheInterception: true
  }),
  buildCommand: 'npm run build:worker'
};

export default config;
