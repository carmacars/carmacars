// REQ-085: the checks every post passes before it is published, seeded or generated. Pure. The model's text is never
// published on trust: it must read like a person wrote it, say only what the facts say, and link by the rules.
import type { BlogConfig, Topic } from './types.ts';

/** Words and phrases that read as machine-written (from the CarmaCars copy list, plus the common essay tics). */
export const AI_WORDS: readonly string[] = [
  'look no further', 'elevate', 'seamless', 'whether you are', "whether you're", 'unparalleled', 'best in class', 'unleash', 'nestled', 'boasts', 'delve',
  'testament', 'embark', 'game changer', 'game-changer', 'unforgettable', 'effortless', "in today's", 'top-notch', 'second to none', 'hidden gem',
  'must-have', 'world-class', 'cutting-edge', 'state-of-the-art', 'breathtaking', 'hit the road', 'adventure awaits', 'unlock', 'experience the',
  'the perfect', 'perfect for', 'ultimate', 'amazing', 'stunning', 'incredible', 'unbeatable', 'hassle-free', 'peace of mind', 'tailored', 'curated',
  'bespoke', 'robust', 'leverage', 'furthermore', 'moreover', 'in conclusion', 'rest assured', 'navigate the', 'navigating', 'it is worth noting',
  "it's worth noting", 'dive into', 'deep dive', 'in the realm of', 'landscape', 'ever-evolving', 'ever-changing', "it's important to note", 'crucial',
  'pivotal', 'tapestry', 'journey', 'foster', 'comprehensive', 'streamline', 'empower', 'at the end of the day', 'in summary', 'to sum up', 'overall,',
  'a testament', 'plays a vital role', 'vital role', 'rich history', 'game-changing', 'revolutionize', 'transform your', 'take it to the next level',
  "let's explore", "let's dive", 'buckle up', 'without further ado', 'in this article', 'in this post', 'in this blog'
];

const WORD = (s: string) => (s.trim() ? s.trim().split(/\s+/).length : 0);
export const wordCount = WORD;

/** Splits Markdown into prose sentences (no headings, link targets or list markers). */
export function sentences(md: string): string[] {
  const prose = md.replace(/^#{1,6}\s.*$/gm, ' ').replace(/\[([^\]]+)\]\([^)]*\)/g, '$1').replace(/[*_`>]/g, '').replace(/^\s*[-\d.]+\s+/gm, '');
  return prose.split(/(?<=[.!?])\s+|\n+/).map((s) => s.trim()).filter((s) => s.split(/\s+/).length >= 2);
}

function stdev(a: number[]): number {
  if (a.length < 2) return 0;
  const m = a.reduce((x, y) => x + y, 0) / a.length;
  return Math.sqrt(a.reduce((x, y) => x + (y - m) ** 2, 0) / a.length);
}

const shingles = (s: string, n = 5) => {
  const w = s.toLowerCase().replace(/[^a-z0-9$ ]+/g, ' ').split(/\s+/).filter(Boolean);
  const out = new Set<string>();
  for (let i = 0; i + n <= w.length; i++) out.add(w.slice(i, i + n).join(' '));
  return out;
};
/** The share of the first text's five-word runs that also appear in the second (0 to 1). */
export function similarity(a: string, b: string): number {
  const A = shingles(a); const B = shingles(b);
  if (!A.size || !B.size) return 0;
  let k = 0;
  for (const x of A) if (B.has(x)) k++;
  return k / A.size;
}

const numbersIn = (t: string): string[] => [...t.matchAll(/\d[\d,]*(?:\.\d+)?/g)].map((m) => m[0].replace(/,(?=\d{3}\b)/g, '').replace(/,$/, ''));
// "I used", "we hired", "my cleaner": a person vouching for a sister business is a fake endorsement, so a post never speaks as a customer
const TESTIMONIAL = /\b(i|we)\s+(?:have\s+)?(?:used|tried|hired|booked|rented|ordered|sold|bought|worked with|switched to)\b|\bmy\s+(?:cleaner|renter|crew|driver|designer)\b|\bhighly recommend\b|\bfive stars?\b|\b5 stars?\b/i;
const GENERIC_ANCHOR = /^(click here|here|this|link|read more|more|this link|website|site|visit|check it out)$/i;
const SUMMARY_HEAD = /^(introduction|conclusion|final thoughts|summary|in summary|wrapping up|faq|frequently asked questions|overview|key takeaways)$/i;

export interface PostText { title: string; description: string; bodyMd: string }
export interface LintContext {
  cfg: BlogConfig;
  topic: Topic;
  /** The other published posts of this brand, for repeats. */
  others: ReadonlyArray<{ slug: string; title: string; bodyMd: string }>;
  /** Anchors already used per target key, with how many times, across this brand's posts. */
  anchorUse?: Readonly<Record<string, Readonly<Record<string, number>>>>;
  /** How many links to other businesses this post may carry (the planner's budget). */
  linkBudget: number;
  /** Target keys the planner allowed for this post. */
  allowedTargets: readonly string[];
}

/** Every problem with a post; an empty list means it may be published. */
export function lintPost(p: PostText, c: LintContext): string[] {
  const out: string[] = [];
  const all = `${p.title}\n${p.description}\n${p.bodyMd}`;
  const lower = all.toLowerCase();
  const words = WORD(p.bodyMd);
  if (words < 350 || words > 1500) out.push(`body has ${words} words: write between 350 and 1500`);
  if (p.title.length < 20 || p.title.length > 60) out.push('title must be 20 to 60 characters');
  if (p.description.length < 90 || p.description.length > 160) out.push('description must be 90 to 160 characters');
  if (/[\u2013\u2014]|&mdash;|&ndash;/.test(all)) out.push('no long dashes: use a comma, a colon or a full stop');
  for (const w of AI_WORDS) if (lower.includes(w)) out.push(`machine-sounding phrase: "${w}"`);
  for (const w of c.cfg.bannedTerms ?? []) if (lower.includes(w.toLowerCase())) out.push(`this brand never writes: "${w}"`);
  if (/piggy\s?bank/i.test(all)) out.push('never mention PiggyBank');
  if (TESTIMONIAL.test(p.bodyMd)) out.push('no first-person testimonials or recommendations: describe how things work in the third person');
  if (/\bcarma ?cars\b/i.test(all) && [...all.matchAll(/\bcarma ?cars\b/gi)].some((m) => m[0] !== 'CarmaCars')) out.push('write CarmaCars as one word with both capitals');

  // numbers come from the facts
  const allowed = new Set<string>();
  for (const f of [c.topic.title, c.topic.brief, ...c.topic.facts]) for (const n of numbersIn(f)) allowed.add(n);
  const invented = [...new Set(numbersIn(p.bodyMd).filter((n) => !allowed.has(n) && !/^(19|20)\d\d$/.test(n)))];
  if (invented.length) out.push(`numbers not in the facts: ${invented.join(', ')}`);

  // a person's rhythm: sentences of different lengths, contractions, no tidy formulas
  const s = sentences(p.bodyMd);
  const lens = s.map((x) => WORD(x));
  if (s.length >= 12 && stdev(lens) < 5) out.push('sentences are all about the same length: mix short and long ones');
  if (words >= 350 && (p.bodyMd.match(/\b\w+(?:'|’)(?:s|t|re|ve|ll|d|m)\b/g) ?? []).length < 4) out.push('use contractions the way people talk (it\'s, don\'t, we\'ll)');
  if (/\bnot (?:just|only) [^.]{3,60}, but\b/i.test(p.bodyMd)) out.push('avoid "not just X, but Y"');
  const heads = [...p.bodyMd.matchAll(/^##\s+(.+)$/gm)].map((m) => m[1]!.trim());
  if (heads.length < 2 || heads.length > 5) out.push('use 2 to 5 "##" headings');
  for (const h of heads) if (SUMMARY_HEAD.test(h.replace(/[:?]$/, ''))) out.push(`heading "${h}" is a template heading`);
  const paras = p.bodyMd.split(/\n{2,}/).map((x) => x.trim()).filter((x) => x && !x.startsWith('#'));
  const last = paras[paras.length - 1] ?? '';
  if (/^(in summary|overall|in conclusion|to wrap|so,? whether|ready to)/i.test(last)) out.push('do not end with a summary or a pitch: stop when the point is made');
  const triples = (p.bodyMd.match(/\b\w+(?: \w+)?, \w+(?: \w+)?,? and \w+(?: \w+)?\b/g) ?? []).length;
  if (triples > 3) out.push('too many three-item lists: vary the rhythm');
  const q = s.filter((x) => x.endsWith('?')).length;
  if (q > 2) out.push('at most 2 questions in a post');
  const firstWords = paras.map((x) => x.split(/\s+/)[0]!.toLowerCase());
  for (let i = 2; i < firstWords.length; i++) if (firstWords[i] === firstWords[i - 1] && firstWords[i] === firstWords[i - 2]) out.push('three paragraphs in a row start with the same word');

  // repeats of the brand's own posts
  const opener = (t: string) => t.trim().split(/\s+/).slice(0, 3).join(' ').toLowerCase();
  for (const o of c.others) {
    if (o.title.toLowerCase() === p.title.toLowerCase()) out.push('same title as another post');
    const sim = similarity(p.bodyMd, o.bodyMd);
    if (sim > 0.1) out.push(`too close to the post "${o.slug}" (${Math.round(sim * 100)}% shared phrases)`);
    if (paras[0] && opener(paras[0]) === opener(o.bodyMd.replace(/^#.*$/gm, '').trim())) out.push(`opens like "${o.slug}"`);
  }

  out.push(...lintLinks(p.bodyMd, c));
  return out;
}

export interface FoundLink { text: string; url: string; target: string | null }
/** The links in a body, each matched to the business it goes to (null: another site or a page of this one). */
export function findLinks(md: string, cfg: BlogConfig): FoundLink[] {
  return [...md.matchAll(/\[([^\]]+)\]\(([^)\s]+)\)/g)].map((m) => {
    const url = m[2]!;
    const t = cfg.targets.find((x) => host(url) === host(x.url));
    return { text: m[1]!, url, target: t?.key ?? null };
  });
}
const host = (u: string) => { try { return new URL(u, 'https://x.invalid').hostname.replace(/^www\./, ''); } catch { return ''; } };

/** The link rules: a budget, only planned businesses, descriptive and varied anchors, no repeated anchor, no footer block. */
export function lintLinks(md: string, c: LintContext): string[] {
  const out: string[] = [];
  const max = Math.min(c.cfg.maxLinks ?? 3, 4);
  const links = findLinks(md, c.cfg);
  const foreign = links.filter((l) => !l.target && /^https?:/i.test(l.url) && host(l.url) !== host(c.cfg.origin));
  if (foreign.length) out.push('links to sites that are not one of our businesses');
  const ours = links.filter((l) => l.target);
  if (ours.length > Math.min(c.linkBudget, max)) out.push(`${ours.length} links to other businesses: this post may carry ${Math.min(c.linkBudget, max)}`);
  const seen = new Set<string>();
  for (const l of ours) {
    if (!c.allowedTargets.includes(l.target!)) out.push(`link to ${l.target} is not relevant to this post`);
    if (seen.has(l.target!)) out.push(`links to ${l.target} twice: once per business per post`);
    seen.add(l.target!);
    if (GENERIC_ANCHOR.test(l.text.trim())) out.push(`anchor "${l.text}" says nothing about where it goes`);
    const t = c.cfg.targets.find((x) => x.key === l.target)!;
    const used = c.anchorUse?.[l.target!]?.[l.text.toLowerCase()] ?? 0;
    if (used >= 2) out.push(`anchor "${l.text}" for ${l.target} is already used ${used} times: vary it`);
    if (l.text.length > 60) out.push('anchor text is too long');
    void t;
  }
  // no link block: links sit inside sentences, never in a list of links or in the last paragraph on their own
  const paras = md.split(/\n{2,}/).map((x) => x.trim()).filter(Boolean);
  for (const p of paras) {
    const stripped = p.replace(/\[[^\]]+\]\([^)]*\)/g, '').replace(/[-*\d.\s|,]/g, '');
    if (/\]\(/.test(p) && stripped.length < 12) out.push('a paragraph that is only links: write the link into a sentence');
    if ((p.match(/\]\(/g) ?? []).length >= 3 && /^[-*]\s/m.test(p)) out.push('a list of links: write the links into sentences');
  }
  return out;
}

/** Counts how often each anchor was used per target across posts (for LintContext.anchorUse). */
export function anchorUse(posts: ReadonlyArray<{ bodyMd: string }>, cfg: BlogConfig): Record<string, Record<string, number>> {
  const out: Record<string, Record<string, number>> = {};
  for (const p of posts) for (const l of findLinks(p.bodyMd, cfg)) {
    if (!l.target) continue;
    const m = (out[l.target] ??= {});
    m[l.text.toLowerCase()] = (m[l.text.toLowerCase()] ?? 0) + 1;
  }
  return out;
}
