// REQ-1042: the text of a release update for the Team WhatsApp group, and which updates still have to be posted.
// Pure (no network, no files): wa-relay.sh announce and compose.test.mjs use it.
// The words are the "## For staff" lines of the release, from web/src/generated/whats-new.json (built from docs/changes).

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
export const MAX_LINES = 10;
export const MAX_CHARS = 1500;

/** One post for a per-day release (id u<YYYYMMDD>), or null when it has nothing for staff. */
export function messageFor(id, release) {
  const items = release?.sections?.staff ?? [];
  if (!items.length) return null;
  const [y, m, d] = release.date.split('-').map(Number);
  const lines = items.slice(0, MAX_LINES).map((t) => `• ${t}`);
  const more = items.length - lines.length;
  let text = `CarmaCars update, ${MONTHS[m - 1]} ${d}\n\n${lines.join('\n')}`;
  if (more > 0) text += `\n• and ${more} more`;
  text += `\n\nOpen What's new in your portal for the full list.`;
  if (text.length > MAX_CHARS) text = text.slice(0, MAX_CHARS - 1).replace(/\s+\S*$/, '') + '…';
  return { id, date: release.date, text };
}

/** The posts still owed: releases dated `since` or later, with words for staff, whose id is not in `done` (the ids already
 *  waiting, sent or failed on the server). Oldest first. */
export function owed(data, since, done) {
  const have = new Set(done);
  return Object.entries(data.releases)
    .filter(([id, r]) => /^u\d{8}$/.test(id) && r.date >= since && !have.has(id))
    .sort(([, a], [, b]) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0))
    .map(([id, r]) => messageFor(id, r))
    .filter(Boolean);
}

/** One `wa-relay.sh pair` run waits 10 minutes. A request older than that is dropped: left in place, every reconnect asked WhatsApp
 *  for another code until it refused all of them (rate-overlimit, Dec 18 to 23), so the number could never be linked. */
export const PAIR_TTL_MS = 10 * 60_000;
export const pairExpired = (writtenMs, nowMs) => nowMs - writtenMs > PAIR_TTL_MS;
