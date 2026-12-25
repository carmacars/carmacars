import type { AlertItem, AlertLine, AlertReason } from './types';

// REQ-1247 and REQ-1248 (Abbas Dec 16): alerts about one person that come back to back are one card with a line for each
// (time, what), not separate blobs; a hot visitor alert shows the score out of 100 with a colour band and the reasons.
// Pure functions with no imports, so the unit tests run them as they are.
const WITHIN_MS = 30 * 60 * 1000;
/** Who an alert is about: the record itself and the person's marks (7429). Alerts with neither (counts, digests) are never joined. */
const keysOf = (x: AlertItem) => [...(x.entity && x.entity_id ? [`${x.entity}:${x.entity_id}`] : []), ...(x.who ?? [])];

const CODE_WORDS: Record<string, string> = {
  staff_hot_visitor: 'Hot visitor', staff_lead_new: 'New lead', staff_request_unfinished: 'Unfinished request', staff_owner_lead_new: 'New owner lead',
  staff_chat_message: 'Chat message', staff_chat_waiting: 'Chat waiting', staff_booking_request_new: 'New request', staff_alert_urgent: 'Urgent'
};
/** The kind of alert in words: the channel of a line (chat, lead, visitor...). */
export function kindWords(code: string): string { return CODE_WORDS[code] ?? 'Alert'; }

/** What a line says: the words of a message, a visit or a lead; any other alert says what it is about first (its title). */
export function lineText(l: Pick<AlertLine, 'code' | 'title' | 'body'>): string {
  return !l.body ? l.title : CODE_WORDS[l.code] && l.code !== 'staff_alert_urgent' ? l.body : `${l.title}: ${l.body}`;
}
/** The unread urgent alerts of a card: what Snooze must hold back. */
export function urgentIds(x: AlertItem): string[] {
  return x.lines ? x.lines.filter((l) => l.tier === 'urgent' && !l.read_at).map((l) => l.id) : [x.id];
}

const line = (x: AlertItem): AlertLine => ({ id: x.id, code: x.code, tier: x.tier, title: x.title, body: x.body, created_at: x.created_at, read_at: x.read_at, url: x.url });

/** The person of each alert, or null: alerts that share a key are one person, also through a third alert (a visit and a lead
 *  are one person because the chat has the browser of the one and the email of the other). */
function personOf(items: AlertItem[]): (string | null)[] {
  const up = new Map<string, string>();
  const root = (k: string): string => { let r = k; while (up.has(r)) r = up.get(r)!; return r; };
  const keys = items.map(keysOf);
  for (const ks of keys) for (const k of ks.slice(1)) { const a = root(ks[0]!), b = root(k); if (a !== b) up.set(b, a); }
  return keys.map((ks) => (ks.length ? root(ks[0]!) : null));
}

/** Alerts of one person (the same record or a shared mark, no gap over 30 minutes between two) become one card with a line each, oldest first; the
 *  newest alert gives the card its title and address. Newest first in, newest first out. */
export function groupPerson(items: AlertItem[]): AlertItem[] {
  const out: AlertItem[] = [];
  const open = new Map<string, AlertItem>();
  const people = personOf(items);
  for (const [i, x] of items.entries()) {
    const k = people[i];
    if (!k || (x.ids && x.ids.length > 1)) { out.push(x); continue; }
    const g = open.get(k);
    if (g && Math.abs(new Date(g.lines![g.lines!.length - 1]!.created_at).getTime() - new Date(x.created_at).getTime()) <= WITHIN_MS) {
      g.lines!.push(line(x));
      g.ids!.push(x.id);
      if (!x.read_at) g.read_at = null;
      if (x.tier === 'urgent') g.tier = 'urgent';
      g.data ??= x.data ?? null;
      continue;
    }
    const e: AlertItem = { ...x, lines: [line(x)], ids: [x.id] };
    open.set(k, e);
    out.push(e);
  }
  for (const g of out) if (g.lines && g.lines.length > 1) g.lines.reverse();
  // the marks were only for joining: they never leave the server
  for (const g of out) delete g.who;
  return out;
}

export type HotTone = 'blazing' | 'hot' | 'warm' | 'cold';
export const TONE_WORDS: Record<HotTone, string> = { blazing: 'Very hot', hot: 'Hot', warm: 'Warm', cold: 'Cold' };
/** The colour band of a score out of 100: the hot and warm lines are Live visitors' own settings (60 and 30); 80 and over is very hot. */
export function hotTone(score: number, hot = 60, warm = 30): HotTone {
  return score >= Math.max(80, hot) ? 'blazing' : score >= hot ? 'hot' : score >= warm ? 'warm' : 'cold';
}

/** The reasons a visitor is hot: the stored list, else the words of an older alert's body ("Pickup tomorrow; Tapped to call (Toronto)"). */
export function reasonsOf(x: Pick<AlertItem, 'code' | 'body' | 'data'>): AlertReason[] {
  if (x.data?.reasons?.length) return x.data.reasons;
  if (x.code !== 'staff_hot_visitor' || !x.body) return [];
  const text = x.body.replace(/\s*Sent to [^.]*\.$/, '').replace(/^Score \d+:?\s*/, '').replace(/\s*\([^()]*\)\s*$/, '');
  return text.split(';').map((t) => t.trim()).filter(Boolean).map((label) => ({ label }));
}
/** The score of a hot visitor alert: stored, else from "Score 82" in an older body; null when the alert has none. */
export function scoreOf(x: Pick<AlertItem, 'code' | 'body' | 'data'>): number | null {
  if (typeof x.data?.score === 'number') return x.data.score;
  const m = x.code === 'staff_hot_visitor' ? /^Score (\d{1,3})/.exec(x.body ?? '') : null;
  return m ? Number(m[1]) : null;
}
