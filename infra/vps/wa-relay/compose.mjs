// REQ-1042: the text of a release update for the Team WhatsApp group, and which updates still have to be posted.
// Pure (no network, no files): wa-relay.sh announce and compose.test.mjs use it.
// The words are the "## For staff" lines of the release, from web/src/generated/whats-new.json (built from docs/changes).

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
export const MAX_LINES = 10;
export const MAX_CHARS = 1500;

/** One post for a per-day release (id u<YYYYMMDD>), or null when it has nothing for staff. `lines` keeps every line the post
 *  stands for, so a later deploy of the same day posts only what is new. */
export function messageFor(id, release, items = release?.sections?.staff ?? []) {
  if (!items.length) return null;
  const [y, m, d] = release.date.split('-').map(Number);
  const lines = items.slice(0, MAX_LINES).map((t) => `• ${t}`);
  const more = items.length - lines.length;
  let text = `CarmaCars update, ${MONTHS[m - 1]} ${d}\n\n${lines.join('\n')}`;
  if (more > 0) text += `\n• and ${more} more`;
  text += `\n\nOpen What's new in your portal for the full list.`;
  if (text.length > MAX_CHARS) text = text.slice(0, MAX_CHARS - 1).replace(/\s+\S*$/, '') + '…';
  return { id, date: release.date, text, lines: items };
}

/** The posts still owed: releases dated `since` or later with staff lines no post holds yet. Oldest first.
 *  `posts`: the ones on the server, { dir: 'outbox' | 'sent' | 'failed', id, lines? }. A day has one id until it is sent; lines
 *  that ship later the same day join the post while it waits, and go as a second post (u<YYYYMMDD>-2) once it was sent. */
export function owed(data, since, posts) {
  return Object.entries(data.releases)
    .filter(([id, r]) => /^u\d{8}$/.test(id) && r.date >= since)
    .sort(([, a], [, b]) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0))
    .map(([id, r]) => {
      const mine = posts.filter((p) => p.id === id || p.id.startsWith(`${id}-`));
      const gone = mine.filter((p) => p.dir !== 'outbox'), waiting = mine.find((p) => p.dir === 'outbox');
      if (gone.some((p) => !p.lines)) return null; // sent before posts kept their lines
      const had = new Set(gone.flatMap((p) => p.lines));
      const items = (r.sections.staff ?? []).filter((t) => !had.has(t));
      if (waiting && items.every((t) => waiting.lines?.includes(t))) return null;
      return messageFor(waiting?.id ?? (gone.length ? `${id}-${gone.length + 1}` : id), r, items);
    })
    .filter(Boolean);
}

/** The server's posts from `grep -H "" outbox/u*.json sent/u*.json failed/u*.json`: one "dir/id.json:{...}" a line. */
export const postsFrom = (text) => text.split('\n').flatMap((l) => {
  const m = /^(outbox|sent|failed)\/(u\d{8}(?:-\d+)?)\.json:(.*)$/.exec(l);
  if (!m) return [];
  let lines; try { lines = JSON.parse(m[3]).lines; } catch { /* a post without its lines */ }
  return [{ dir: m[1], id: m[2], lines: Array.isArray(lines) ? lines : undefined }];
});

/** One `wa-relay.sh pair` run waits 10 minutes. A request older than that is dropped: left in place, every reconnect asked WhatsApp
 *  for another code until it refused all of them (rate-overlimit, Dec 18 to 23), so the number could never be linked. */
export const PAIR_TTL_MS = 10 * 60_000;
/** REQ-1532: WhatsApp makes a pairing code only for a system it knows. A name of our own was answered with bad-request (Jan 1 2027). */
export const BROWSER = ['Ubuntu', 'Chrome', '22.04.4'];

/** REQ-1532: a sign-in that asked for a code nobody typed. WhatsApp answers it with "logged out" (Jan 1 2027), so the next code starts clean. */
export const halfMade = (creds) => Boolean(creds?.me && !creds.registered && !creds.account);

/** What the pair file asks for: "1289..." a typed code, "qr 1289..." a picture to scan (WhatsApp limits typed codes, Jan 1 2027). */
export const pairAsk = (text) => ({ phone: String(text ?? '').replace(/\D/g, ''), byQr: /^\s*qr\b/.test(text ?? '') });

export const pairExpired = (writtenMs, nowMs) => nowMs - writtenMs > PAIR_TTL_MS;

/** REQ-1532: the question a message in a partner's chat answers. `open`: our questions in that chat, [{ id, message }]. A reply to one of
 * them, or a short message while only one is open; anything else is not read. */
export function answerFor(msg, open) {
  const ext = msg?.extendedTextMessage;
  const text = (msg?.conversation ?? ext?.text ?? '').trim();
  if (!text) return null;
  const quotedId = ext?.contextInfo?.stanzaId;
  if (quotedId) { const q = open.find((x) => x.message === quotedId); return q ? { id: q.id, text: text.slice(0, 300), quoted: true } : null; }
  const wait = open.filter((x) => !x.answered); // an answered one only takes a reply to it, for example "sorry, taken"
  return wait.length === 1 && text.length <= 60 ? { id: wait[0].id, text, quoted: false } : null;
}

/** What the site still has to hear: what became of each message, then the answers, in that order. Kept until it took them, so a message that
 *  went out is never sent twice because the site did not answer. `send(body)` gives true (taken, or refused for good) or false (try later). */
export function siteReports(send) {
  const reports = [], answers = [];
  let running = null; // one at a time: two at once would drop an entry that was never sent
  const run = async () => {
    for (const list of [reports, answers]) while (list.length) { if (!(await send(list[0]).catch(() => false))) return false; list.shift(); }
    return true;
  };
  return {
    report: (b) => { reports.push(b); },
    answer: (b) => { answers.push(b); },
    unheard: (id) => reports.some((r) => r.id === id && r.ok),
    flush: () => (running ??= run().finally(() => { running = null; })),
  };
}
