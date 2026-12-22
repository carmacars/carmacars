import type { AlertItem, AlertLine, AlertReason } from './types';

// REQ-1247 and REQ-1248 (Abbas Dec 16): alerts about one person that come back to back are one card with a line for each
// (time, what), not separate blobs; a hot visitor alert shows the score out of 100 with a colour band and the reasons.
// Pure functions with no imports, so the unit tests run them as they are.
const WITHIN_MS = 30 * 60 * 1000;
/** What an alert is about: the same entity and id make "the same person". Alerts with no id (counts, digests) are never joined. */
const keyOf = (x: AlertItem) => (x.entity && x.entity_id ? `${x.entity}:${x.entity_id}` : null);

const CODE_WORDS: Record<string, string> = {
  staff_hot_visitor: 'Hot visitor', staff_lead_new: 'New lead', staff_request_unfinished: 'Unfinished request', staff_owner_lead_new: 'New owner lead',
  staff_chat_message: 'Chat message', staff_alert_urgent: 'Urgent'
};
/** The kind of alert in words: the channel of a line (chat, lead, visitor...). */
export function kindWords(code: string): string { return CODE_WORDS[code] ?? 'Alert'; }

const line = (x: AlertItem): AlertLine => ({ id: x.id, code: x.code, title: x.title, body: x.body, created_at: x.created_at, read_at: x.read_at, url: x.url });

/** Alerts of one person (same entity, no gap over 30 minutes between two) become one card with a line each, oldest first; the
 *  newest alert gives the card its title and address. Newest first in, newest first out. */
export function groupPerson(items: AlertItem[]): AlertItem[] {
  const out: AlertItem[] = [];
  const open = new Map<string, AlertItem>();
  for (const x of items) {
    const k = keyOf(x);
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
