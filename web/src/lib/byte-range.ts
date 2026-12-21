// r50 hotfix 2 (REQ-154): byte ranges for files the site serves itself (the academy lesson videos), so a video player can
// seek and Safari on iPhone can play them.
/** One "bytes=a-b", "bytes=a-" or "bytes=-n" range of a file of `size` bytes: [first, last], null for none, 'bad' when unsatisfiable. */
export function byteRange(h: string | null, size: number): [number, number] | null | 'bad' {
  const m = /^bytes=(\d*)-(\d*)$/.exec((h ?? '').trim());
  if (!m || (m[1] === '' && m[2] === '')) return null;
  let a: number, b: number;
  if (m[1] === '') { const n = Number(m[2]); a = Math.max(0, size - n); b = size - 1; }
  else { a = Number(m[1]); b = m[2] === '' ? size - 1 : Math.min(Number(m[2]), size - 1); }
  return a > b || a >= size ? 'bad' : [a, b];
}
