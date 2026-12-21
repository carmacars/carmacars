// A Range header ("bytes=0-16383", "bytes=100-", "bytes=-500") against a file's size: the byte span to send, null when there
// is no range, 'bad' when it cannot be met (the answer is 416). One range only (PMTiles asks for one at a time). No imports.
export type Span = { start: number; end: number } | null | 'bad';
export function parseRange(header: string | null | undefined, size: number): Span {
  if (!header) return null;
  const m = /^bytes=(\d*)-(\d*)$/.exec(header.trim());
  if (!m || (m[1] === '' && m[2] === '')) return 'bad';
  let start: number, end: number;
  if (m[1] === '') { const n = Number(m[2]); if (n === 0) return 'bad'; start = Math.max(0, size - n); end = size - 1; }
  else { start = Number(m[1]); end = m[2] === '' ? size - 1 : Math.min(Number(m[2]), size - 1); }
  if (!Number.isFinite(start) || !Number.isFinite(end) || start >= size || start > end) return 'bad';
  return { start, end };
}
