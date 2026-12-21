// REQ-085: the starting posts are written by hand and kept in the repo (content/blog/*.md), so GitHub holds them. This reads one
// file: a front matter block (title, description, topic, persona, tags, date) then the Markdown body.
import type { Post } from './types.ts';

export function parseSeed(slug: string, file: string): Post {
  const m = /^---\n([\s\S]*?)\n---\n([\s\S]*)$/.exec(file.replace(/\r\n/g, '\n'));
  if (!m) throw new Error(`${slug}: no front matter`);
  const f: Record<string, string> = {};
  for (const line of m[1]!.split('\n')) { const i = line.indexOf(':'); if (i > 0) f[line.slice(0, i).trim()] = line.slice(i + 1).trim().replace(/^"(.*)"$/, '$1'); }
  for (const k of ['title', 'description', 'topic', 'persona', 'tags', 'date']) if (!f[k]) throw new Error(`${slug}: front matter lacks ${k}`);
  const body = m[2]!.trim();
  const links = [...new Set([...body.matchAll(/\]\((https?:\/\/[^)\s]+)\)/g)].map((x) => x[1]!))];
  return { slug, title: f.title!, description: f.description!, bodyMd: body, topicId: f.topic!, personaId: f.persona!, tags: f.tags!.split(',').map((x) => x.trim()),
    status: 'published', links, publishedAt: new Date(f.date!).toISOString(), updatedAt: new Date(f.date!).toISOString(), source: 'seed' };
}

import type { BlogStore } from './types.ts';

/** Makes sure each seed text (slug to file text) is in the store: new ones are added, an edited one replaces its row. A post an
 *  Admin unpublished stays unpublished. Pure: a brand hands in its files however its build bundles them. */
export async function syncSeedTexts(store: BlogStore, files: Readonly<Record<string, string>>): Promise<number> {
  let n = 0;
  for (const slug of Object.keys(files).sort()) {
    const post = parseSeed(slug, files[slug]!);
    const have = await store.get(slug);
    if (have && have.source === 'seed' && have.bodyMd === post.bodyMd && have.title === post.title && have.description === post.description) continue;
    await store.save(have ? { ...post, status: have.status } : post);
    n++;
  }
  return n;
}
