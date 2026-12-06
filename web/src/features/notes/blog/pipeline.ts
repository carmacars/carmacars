// REQ-085: the pipeline that keeps adding posts. One call writes at most one post: it picks the next topic nobody wrote yet
// (only when the cadence allows), asks the server's own model, lints the answer, retries with the problems named, then
// publishes. A failure is a result, never a throw, and a post that cannot pass is never published.
import type { BlogConfig, BlogStore, Persona, Post } from './types.ts';
import { anchorUse, lintPost } from './lint.ts';
import { planLinks } from './plan.ts';
import { systemPrompt, userPrompt } from './prompt.ts';

/** The model call, supplied by the brand (the kit's Ollama chat): returns the parsed JSON or a failure. */
export type Ask = (system: string, user: string) => Promise<{ ok: true; json: unknown } | { ok: false; message: string }>;

export type WriteResult =
  | { done: 'published'; post: Post; attempts: number }
  | { done: 'waiting'; reason: 'cadence' | 'no-topics' }
  | { done: 'failed'; topicId: string; problems: string[]; message?: string };

export const slugOf = (title: string) => title.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 70);

/** The persona who has written the fewest posts (ties go to the order in the config). */
export function pickPersona(cfg: BlogConfig, posts: readonly Post[]): Persona {
  const n = (p: Persona) => posts.filter((x) => x.personaId === p.id).length;
  return [...cfg.personas].sort((a, b) => n(a) - n(b))[0]!;
}

export async function writeNextPost(d: { cfg: BlogConfig; store: BlogStore; ask: Ask; now?: Date; tries?: number }): Promise<WriteResult> {
  const { cfg, store, ask } = d;
  const now = d.now ?? new Date();
  const all = await store.list();
  const published = all.filter((p) => p.status === 'published');
  const lastAt = Math.max(0, ...published.map((p) => Date.parse(p.publishedAt ?? '') || 0));
  if (now.getTime() - lastAt < (cfg.cadenceDays ?? 3) * 86_400_000) return { done: 'waiting', reason: 'cadence' };
  const used = new Set(all.map((p) => p.topicId));
  const topic = cfg.topics.find((t) => !used.has(t.id));
  if (!topic) return { done: 'waiting', reason: 'no-topics' };

  const persona = pickPersona(cfg, all);
  const plan = planLinks(topic, cfg, published);
  let problems: string[] = [];
  let message: string | undefined;
  const tries = d.tries ?? 3;
  for (let i = 1; i <= tries; i++) {
    const r = await ask(systemPrompt(cfg, persona), userPrompt(cfg, topic, plan, problems));
    if (!r.ok) { message = r.message; break; }
    const j = (r.json ?? {}) as Record<string, unknown>;
    const text = { title: String(j.title ?? '').trim(), description: String(j.description ?? '').trim(), bodyMd: String(j.body_md ?? '').trim() };
    problems = lintPost(text, { cfg, topic, others: published.map((p) => ({ slug: p.slug, title: p.title, bodyMd: p.bodyMd })), anchorUse: anchorUse(published, cfg), linkBudget: plan.budget, allowedTargets: plan.targets.map((t) => t.key) });
    if (!problems.length) {
      const slug = slugOf(text.title);
      if (all.some((p) => p.slug === slug)) { problems = ['the title makes a web address another post already has: change the title']; continue; }
      const post: Post = { slug, title: text.title, description: text.description, bodyMd: text.bodyMd, topicId: topic.id, personaId: persona.id, tags: topic.tags,
        status: 'published', links: plan.targets.map((t) => t.url).filter((u) => text.bodyMd.includes(u)), publishedAt: now.toISOString(), updatedAt: now.toISOString(), source: 'pipeline' };
      await store.save(post);
      return { done: 'published', post, attempts: i };
    }
  }
  return { done: 'failed', topicId: topic.id, problems, message };
}
