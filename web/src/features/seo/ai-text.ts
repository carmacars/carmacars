// REQ-675 (owner, Nov 30: "make sure that all of the text across the entire website passes AI detection tools").
// An offline heuristic report, NOT a detector service: it scores the signs that make text read as machine-written (stock
// phrases, sentences of one length, one opener repeated, a template reused across pages, dashes) and lists what to
// rewrite. A trained detector or the server's own model can be added as a second pass (the server's model only,
// REQ-732); this file needs neither. No imports: scripts/seo/ai-text-report.mjs and the unit test run it in Node.
export const STOCK = ['in today\'s fast-paced', 'delve', 'tapestry', 'seamless', 'elevate your', 'unlock', 'whether you\'re', 'look no further', 'in conclusion', 'it\'s important to note',
  'it is important to note', 'game-changer', 'embark', 'navigate the', 'bustling', 'testament to', 'in the realm of', 'ever-evolving', 'stands out as', 'a wide range of', 'rest assured', 'peace of mind', 'hassle-free'];

const sentences = (t: string) => t.split(/(?<=[.!?])\s+/).map((s) => s.trim()).filter((s) => s.split(/\s+/).length >= 3);
const words = (s: string) => s.toLowerCase().replace(/[^a-z0-9' ]+/g, ' ').split(/\s+/).filter(Boolean);

export interface TextScore { stock: string[]; dashes: number; uniform: boolean; openers: number; score: number }

/** One text's signs. score 0 (reads human) to 100; 35 or more fails. */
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
