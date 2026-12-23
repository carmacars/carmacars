// Next.js's own page cache on the company's server (next.config.ts cacheHandler, HOSTING_TARGET=node only), which also says when a
// rebuild (revalidatePath, revalidateTag) reaches a public page: REQ-318 (Dec 23: an Admin saved a new tagline and the home page kept
// answering from its ready copy). On Cloudflare tag-cache-gen.ts does this. The decision and the message: src/instrumentation.ts.
import fileSystemCache from 'next/dist/server/lib/incremental-cache/file-system-cache.js';

const FileSystemCache = fileSystemCache.default ?? fileSystemCache;
export default class PageCache extends FileSystemCache {
  async revalidateTag(tags, durations) {
    await super.revalidateTag(tags, durations);
    globalThis.__ccRebuilt?.(typeof tags === 'string' ? [tags] : tags);
  }
}
