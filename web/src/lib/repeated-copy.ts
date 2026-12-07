// REQ-840: one message once per screen. Finds a sentence of 6 or more words that appears two or more times in the
// visible text of one page (a notice repeated in a banner, an option and a footnote). Used by the e2e checks.
const MIN_WORDS = 6;
const norm = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}\s$%.]/gu, '').replace(/\s+/g, ' ').trim();

export function repeatedSentences(text: string, allow: readonly string[] = []): string[] {
  const seen = new Map<string, number>();
  const allowed = allow.map(norm);
  for (const part of text.split(/(?<=[.!?])\s+|\n+/)) {
    const s = norm(part).replace(/\.$/, '');
    if (s.split(' ').length < MIN_WORDS || allowed.some((a) => s.includes(a))) continue;
    seen.set(s, (seen.get(s) ?? 0) + 1);
  }
  return [...seen].filter(([, n]) => n > 1).map(([s]) => s);
}
