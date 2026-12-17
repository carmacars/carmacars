import 'server-only';
import { cache } from 'react';
import { blogTick, type BlogStore, type Post, type PostStatus, type Ask } from '@/features/notes/blog/index.ts';
import { rpc } from '@/lib/db/repo';
import { NOTES } from '@/features/notes/config';
import { NOTE_SEEDS } from '@/features/notes/seeds';

// REQ-824: the quiet blog's reads and writes. The database functions are for the server only (migration 6180).
const SR = { role: 'service_role' as const };
type Row = Record<string, unknown>;
const toPost = (r: Row): Post => ({
  slug: String(r.slug), title: String(r.title), description: String(r.description), bodyMd: String(r.body_md), topicId: String(r.topic_id), personaId: String(r.persona_id),
  tags: (r.tags as string[]) ?? [], status: r.status as PostStatus, links: (r.links as string[]) ?? [], publishedAt: r.published_at ? new Date(r.published_at as string).toISOString() : null,
  updatedAt: new Date(r.updated_at as string).toISOString(), source: r.source as Post['source']
});

export const notesStore: BlogStore = {
  async list(o) { return ((await rpc('blog_posts_all', {}, SR)) as unknown as Row[]).map(toPost).filter((p) => !o?.status || p.status === o.status); },
  async get(slug) { const r = (await rpc('blog_post', { p_slug: slug }, SR)) as unknown as Row | null; return r ? toPost(r) : null; },
  async save(p) {
    await rpc('blog_post_save', { p: { slug: p.slug, title: p.title, description: p.description, body_md: p.bodyMd, topic_id: p.topicId, persona_id: p.personaId, tags: [...p.tags], status: p.status,
      links: [...p.links], published_at: p.publishedAt, source: p.source } }, SR);
  }
};

/** The published posts, newest first (one read per request). */
export const publishedNotes = cache(() => notesStore.list({ status: 'published' }));
export const publishedNote = cache(async (slug: string) => { const p = await notesStore.get(slug); return p?.status === 'published' ? p : null; });

/** The posts' sitemap rows. */
export async function noteSitemapRows(): Promise<Array<{ path: string; kind: string; lastmod: string | null; images: null }>> {
  const posts = await notesStore.list({ status: 'published' });
  return posts.length ? [{ path: NOTES.basePath, kind: 'note', lastmod: posts[0]!.updatedAt, images: null }, ...posts.map((p) => ({ path: `${NOTES.basePath}/${p.slug}`, kind: 'note', lastmod: p.updatedAt, images: null }))] : [];
}

let running = false;
let lastRun = 0;
/** The daily part of the search job: new seed posts, then one post when the cadence allows. Never overlaps itself; the model is slow. */
export async function runNotesJob(): Promise<{ ran: boolean; seeded?: number; result?: string }> {
  if (running || Date.now() - lastRun < 3_600_000) return { ran: false };
  running = true;
  lastRun = Date.now();
  try {
    const { textGenerator } = await import('@/integrations/llm');
    const gen = await textGenerator(undefined, 900_000);
    const ask: Ask = async (system, prompt) => {
      const r = await gen.generate<Record<string, unknown>>({ task: 'article', system, prompt, maxOutputTokens: 2200, temperature: 0.8,
        schema: { type: 'object', properties: { title: { type: 'string' }, description: { type: 'string' }, body_md: { type: 'string' } }, required: ['title', 'description', 'body_md'] } });
      return r.ok ? { ok: true, json: r.data } : { ok: false, message: r.message };
    };
    const r = await blogTick({ cfg: NOTES, store: notesStore, seeds: NOTE_SEEDS, ask });
    return { ran: true, seeded: r.seeded, result: r.write.done };
  } finally { running = false; }
}
