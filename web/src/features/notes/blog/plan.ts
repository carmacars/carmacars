// REQ-085: which businesses a post may link to. Google reads many templated links between commonly owned sites as a link
// scheme, so the plan keeps links rare, relevant and varied: a budget per post (many posts get none), only businesses that
// share a subject with the post, the least-linked business first so no one site collects everything.
import type { BlogConfig, LinkTarget, Post, Topic } from './types.ts';
import { findLinks } from './lint.ts';

/** A stable number from text, 0 to 99. */
export function bucket(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
  return h % 100;
}

/** Links a post may carry: 30% of posts none, 30% one, 25% two, 15% three, never above the brand's cap. */
export function linkBudget(slugSeed: string, cfg: BlogConfig): number {
  const b = bucket(slugSeed);
  const n = b < 30 ? 0 : b < 60 ? 1 : b < 85 ? 2 : 3;
  return Math.min(n, cfg.maxLinks ?? 3, 4);
}

export interface LinkPlan { budget: number; targets: LinkTarget[] }

/** The businesses this topic may link to, at most the budget, the ones linked least so far first. */
export function planLinks(topic: Topic, cfg: BlogConfig, published: readonly Pick<Post, 'bodyMd'>[]): LinkPlan {
  const budget = linkBudget(`${cfg.brandSlug}:${topic.id}`, cfg);
  if (budget === 0) return { budget, targets: [] };
  const count: Record<string, number> = {};
  for (const p of published) for (const l of findLinks(p.bodyMd, cfg)) if (l.target) count[l.target] = (count[l.target] ?? 0) + 1;
  const relevant = cfg.targets.filter((t) => t.topics.some((x) => topic.tags.includes(x)));
  relevant.sort((a, b) => (count[a.key] ?? 0) - (count[b.key] ?? 0) || bucket(topic.id + a.key) - bucket(topic.id + b.key));
  return { budget: Math.min(budget, relevant.length), targets: relevant.slice(0, budget) };
}
