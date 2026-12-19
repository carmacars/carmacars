// REQ-1190: the words of the Speak button (pure, so a unit test can read it).
/** The old words and the spoken ones joined with a space, cut at the box's own limit. */
export function joinSpoken(old: string, heard: string, max = 4000): string {
  const h = heard.trim();
  if (!h) return old;
  const j = old.trim() ? `${old.replace(/\s+$/, '')} ${h}` : h;
  return j.slice(0, max);
}
