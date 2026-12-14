// REQ-675 (owner, Nov 30: "make sure that all of the text across the entire website passes AI detection tools").
// An offline heuristic report, NOT a detector service: it scores the signs that make text read as machine-written (stock
// phrases, sentences of one length, one opener repeated, a template reused across pages, dashes) and lists what to
// rewrite. A trained detector or the server's own model can be added as a second pass (the server's model only,
// REQ-732); this file needs neither. No imports: scripts/seo/ai-text-report.mjs and the unit test run it in Node.
// It runs as the detector: the search job refuses copy that fails it (copy.ts styleProblems, the model writes again) and
// scripts/check-seo-copy.mjs fails CI on a public text or SEO write-up that fails it, with a pass report.
export const STOCK = ['in today\'s fast-paced', 'delve', 'tapestry', 'seamless', 'elevate your', 'unlock', 'whether you\'re', 'look no further', 'in conclusion', 'it\'s important to note',
  'it is important to note', 'game-changer', 'embark', 'navigate the', 'bustling', 'testament to', 'in the realm of', 'ever-evolving', 'stands out as', 'a wide range of', 'rest assured', 'peace of mind', 'hassle-free'];

const sentences = (t: string) => t.split(/(?<=[.!?])\s+/).map((s) => s.trim()).filter((s) => s.split(/\s+/).length >= 3);
const words = (s: string) => s.toLowerCase().replace(/[^a-z0-9' ]+/g, ' ').split(/\s+/).filter(Boolean);

export interface TextScore { stock: string[]; dashes: number; uniform: boolean; openers: number; score: number }

/** The score from which a text fails the check (CI, the search job's copy checks, the report). */
export const AI_FAIL = 35;

/** One text's signs. score 0 (reads human) to 100; AI_FAIL or more fails. */
export function scoreText(t: string): TextScore {
  const low = t.toLowerCase();
  const stock = STOCK.filter((p) => low.includes(p));
  const dashes = (t.match(/[–—]/g) ?? []).length;
  const ss = sentences(t);
  const lens = ss.map((s) => words(s).length);
  const mean = lens.reduce((a, b) => a + b, 0) / (lens.length || 1);
  const sd = Math.sqrt(lens.reduce((a, b) => a + (b - mean) ** 2, 0) / (lens.length || 1));
  const uniform = ss.length >= 4 && sd / (mean || 1) < 0.25;
  const op = new Map<string, number>();
  for (const s of ss) { const k = words(s).slice(0, 2).join(' '); op.set(k, (op.get(k) ?? 0) + 1); }
  const openers = Math.max(0, ...op.values());
  const score = Math.min(100, stock.length * 20 + dashes * 10 + (uniform ? 25 : 0) + (ss.length >= 4 && openers / ss.length > 0.4 ? 20 : 0));
  return { stock, dashes, uniform, openers, score };
}

/** Sentences (6 or more words) that appear in 3 or more texts: a template reused, which reads as machine-written at scale. */
export function reusedSentences(texts: readonly string[], min = 3): Array<{ sentence: string; count: number }> {
  const c = new Map<string, number>();
  for (const t of texts) for (const s of new Set(sentences(t).filter((x) => words(x).length >= 6).map((x) => words(x).join(' ')))) c.set(s, (c.get(s) ?? 0) + 1);
  return [...c].filter(([, n]) => n >= min).map(([sentence, count]) => ({ sentence, count })).sort((a, b) => b.count - a.count);
}

/** Normalised form of a sentence, the key reusedSentences counts by. */
export const sentenceKey = (s: string) => words(s).join(' ');
export const splitSentences = (t: string) => t.split(/(?<=[.!?])\s+/).map((s) => s.trim()).filter(Boolean);

/** The prompt that asks the server's own model to reword ONE reused sentence (REQ-675, REQ-732: local model only). */
export function rewritePrompt(sentence: string, context: string): { system: string; user: string } {
  return {
    system: 'You edit short sentences on a car rental website. Reword the sentence so it reads like a person wrote it. Keep every fact, number, name and unit exactly. Do not add facts. Use plain words and one sentence. Do not use dashes, the words seamless, unlock, elevate, hassle-free or peace of mind. Answer with the new sentence only.',
    user: `Text around it (for tone, do not copy): ${context.slice(0, 400)}\n\nSentence to reword: ${sentence}`
  };
}

const digits = (s: string) => (s.match(/\d+(?:\.\d+)?/g) ?? []).sort().join(',');

/** Accept a rewrite only if it keeps every number, differs from the old text, is not itself a reused sentence, is one sentence of
 *  similar length and scores clean. Returns the cleaned sentence or null. */
export function acceptRewrite(old: string, raw: string, taken: ReadonlySet<string>): string | null {
  const s = raw.trim().replace(/^["'`]+|["'`]+$/g, '').replace(/\s+/g, ' ');
  if (!s || s.includes('\n') || splitSentences(s).length !== 1) return null;
  if (digits(s) !== digits(old)) return null;
  const n = words(s).length, o = words(old).length;
  if (n < Math.max(3, o * 0.6) || n > o * 1.8 + 3) return null;
  const k = sentenceKey(s);
  if (k === sentenceKey(old) || taken.has(k)) return null;
  if (scoreText(s).score > 0) return null;
  return s;
}
