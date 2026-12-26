// REQ-181 (Nov 29): the owners' names never appear anywhere public. One list for every check: the anonymous crawl,
// the SEO audit (pages, JSON-LD, sitemaps, llms files) and the unit check of the emails and texts sent to non-staff.
// The repository is public, so the names are held as SHA-256 hashes of their lower-case words (the owners' first
// names and family name), never as text. A first name next to a role is private too, so every word is checked.
import { createHash } from 'node:crypto';

const PRIVATE = new Set([
  '66cc6f6a245ee3a70ff54c9e96319aa85e6d57debaf6a67929d5977dc30a0e12',
  '48e28eba09bc389f068626a16eaa6381bb867671e3c401125daf3fba6cf3341f',
  'ca91ad19e9e881097d3a1d6cae34396453116429479b37ace96eceb028b8a725',
  'a7600f2ea2c6d05176d8374a2174a9f0ab9b31385c99507fd052d9d3085715ac'
]);
const hash = (w) => createHash('sha256').update(w).digest('hex');

/** The first word of text that is an owner's name (with a little context), or null. */
export function privateName(text, words = PRIVATE) {
  const s = String(text ?? '');
  const seen = new Set();
  for (const m of s.matchAll(/\p{L}+/gu)) {
    const w = m[0].toLowerCase();
    if (seen.has(w)) continue;
    seen.add(w);
    if (words.has(hash(w))) return s.slice(Math.max(0, m.index - 30), m.index + w.length + 30).replace(/\s+/g, ' ');
  }
  return null;
}
