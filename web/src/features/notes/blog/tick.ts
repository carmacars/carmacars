// REQ-085: what a brand's tick calls, once a day or more: add any new seed posts, then write one post when the cadence allows.
// Never throws: a failure is the result.
import { writeNextPost, type Ask, type WriteResult } from './pipeline.ts';
import { syncSeedTexts } from './seed.ts';
import type { BlogConfig, BlogStore } from './types.ts';

export interface TickResult { seeded: number; write: WriteResult | { done: 'error'; message: string } }

export async function blogTick(d: { cfg: BlogConfig; store: BlogStore; seeds: Readonly<Record<string, string>>; ask: Ask; now?: Date }): Promise<TickResult> {
  try {
    const seeded = await syncSeedTexts(d.store, d.seeds);
    return { seeded, write: await writeNextPost({ cfg: d.cfg, store: d.store, ask: d.ask, now: d.now }) };
  } catch (e) {
    return { seeded: 0, write: { done: 'error', message: e instanceof Error ? e.message.slice(0, 200) : 'failed' } };
  }
}
