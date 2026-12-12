import type { AlertItem } from './types';

// REQ-865 (Abbas Dec 11): a notice that went to many people is ONE entry named by its group ("Sent to All owners"), never one line per
// person. The mirror of what goes out to owners and investors writes "Sent to <name>: <what>" for each of them; this folds the copies of
// the same notice (same words, within 30 minutes) into one entry. The names stay behind a tap (names), and ids lets Mark read cover every copy.
const SENT = /^Sent to (.+?): (.+)$/s;
const WITHIN_MS = 30 * 60 * 1000;

/** The group a copy went to, from the words that follow the name: owner and investor notices, else everyone. */
export function groupLabel(what: string): string {
  const w = what.toLowerCase();
  if (/investor|investment|return paid|payment sent/.test(w)) return 'All investors';
  if (/owner|statement|payout|debit|invoice|car is|your car/.test(w)) return 'All owners';
  if (/your (rental|booking|offer|agreement)|renter/.test(w)) return 'All renters';
  return 'All staff';
}

export function groupFanout(items: AlertItem[]): AlertItem[] {
  const out: AlertItem[] = [];
  const open = new Map<string, AlertItem & { names: string[]; ids: string[] }>();
  for (const x of items) {
    const m = SENT.exec(x.title);
    if (!m) { out.push(x); continue; }
    const [, who, what] = m as unknown as [string, string, string];
    const key = what.replace(/\s+/g, ' ').trim();
    const g = open.get(key);
    if (g && Math.abs(new Date(g.created_at).getTime() - new Date(x.created_at).getTime()) <= WITHIN_MS) {
      if (!who.startsWith('All ')) g.names.push(who); g.ids.push(x.id);
      if (!x.read_at) g.read_at = null;
      continue;
    }
    const e = { ...x, names: who.startsWith('All ') ? [] : [who], ids: [x.id] };
    open.set(key, e);
    out.push(e);
  }
  return out.map((x) => {
    if (!x.names || x.ids!.length < 2) return x;
    const what = SENT.exec(x.title)![2]!;
    return { ...x, title: `Sent to ${groupLabel(what)}: ${what}` };
  });
}
