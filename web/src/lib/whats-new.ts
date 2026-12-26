// The "What's new" pop-up (release 43; migration 2730): which release a person is shown, and the words for their portal.
// The text is src/generated/whats-new.json (scripts/whats-new.mjs, from docs/releases/rNN.md); who has seen what is the
// database's user_release_seen. Pure: the layouts, the server action and the unit tests share it.

/** The portals a pop-up is kept per (user_release_seen.portal) */
export type WnPortal = 'renter' | 'owner' | 'partner' | 'investor' | 'staff' | 'admin';
export const WN_PORTALS: WnPortal[] = ['renter', 'owner', 'partner', 'investor', 'staff', 'admin'];
export const isWnPortal = (p: unknown): p is WnPortal => typeof p === 'string' && (WN_PORTALS as string[]).includes(p);

/** The section of a release note that is written for each portal ("## For owners" is `owners`) */
export const SECTION_OF: Record<WnPortal, string> = { renter: 'renters', owner: 'owners', partner: 'partners', investor: 'investors', staff: 'staff', admin: 'admins' };
/** A partner without a partner section reads the owner section */
const FALLBACK: Partial<Record<WnPortal, string>> = { partner: 'owners' };

export interface WnRelease { date: string; seq: number; summary: string; sections: Record<string, string[]> }
export interface WnData { releases: Record<string, WnRelease> }
export interface WnShow { release: string; date: string; summary: string; items: string[] }

const num = (id: string) => Number(/\d+/.exec(id)?.[0] ?? 0);
/** Newest first: by date, then the note's seq, then the release number, then the id */
export function releaseOrder(data: WnData): string[] {
  return Object.keys(data.releases).sort((a, b) => {
    const x = data.releases[a]!, y = data.releases[b]!;
    if (x.date !== y.date) return x.date < y.date ? 1 : -1;
    return (y.seq - x.seq) || (num(b) - num(a)) || (a < b ? 1 : -1);
  });
}

/** A per-day update grows while the day's deploys go on, so what was seen is kept with its number of lines: u20261224-5
 *  (REQ-1042). A day seen before that rule has no number and counts as seen whole. */
const dayOf = (release: string) => release.replace(/^(u\d{8})-\d+$/, '$1');
const linesSeen = (seen: readonly string[], id: string) => Math.max(0, ...seen.filter((x) => dayOf(x) === id).map((x) => Number(/^u\d{8}-(\d+)$/.exec(x)?.[1] ?? Infinity)));

/** What a release says for a portal, or null when it says nothing there (and for a release that is not dated) */
export function showFor(data: WnData, release: string, portal: WnPortal): WnShow | null {
  const id = dayOf(release), r = data.releases[id];
  if (!r || !/^\d{4}-\d{2}-\d{2}$/.test(r.date)) return null;
  const fb = FALLBACK[portal];
  const items = r.sections[SECTION_OF[portal]] ?? (fb ? r.sections[fb] : undefined);
  return items?.length ? { release: /^u\d{8}$/.test(id) ? `${id}-${items.length}` : id, date: r.date, summary: r.summary, items } : null;
}

/** The newest release with words for this portal: what the menu link opens */
export function latestFor(data: WnData, portal: WnPortal): WnShow | null {
  for (const id of releaseOrder(data)) { const s = showFor(data, id, portal); if (s) return s; }
  return null;
}

/** The release to show now: every release with words for this portal that the person has not seen, newest first. Seeing a
 *  release counts as seeing every older one (the pop-up marks only the newest). One unseen release shows as itself; several
 *  show together (REQ-1042: a person who missed some days sees them all, at most MAX_POPUP_ITEMS lines). REQ-1303: staff who
 *  looked before get every line they missed; on a first day (nothing seen yet) the newest ones only, as for everyone. */
export const MAX_POPUP_ITEMS = 8;
export function pickPopup(data: WnData, portal: WnPortal, seen: readonly string[]): WnShow | null {
  const unseen: WnShow[] = [];
  for (const id of releaseOrder(data)) {
    const s = showFor(data, id, portal), had = linesSeen(seen, id);
    if (had >= (s?.items.length ?? 1)) break;
    if (s) unseen.push(s);
    if (had) break; // that day was seen, then grew: everything older was seen with it
  }
  if (!unseen.length) return null;
  const [newest] = unseen as [WnShow];
  if (unseen.length === 1) return newest;
  return { release: newest.release, date: newest.date, summary: `${unseen.length} updates since you last looked.`, items: unseen.flatMap((u) => u.items).slice(0, portal === 'staff' && seen.length ? undefined : MAX_POPUP_ITEMS) };
}

/** "November 12, 2026" for 2026-11-12 (no time zone involved) */
export function prettyDate(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!m) return iso;
  const months = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  return `${months[Number(m[2]) - 1] ?? ''} ${Number(m[3])}, ${m[1]}`;
}

/** One release in a portal's "What's new" feed: its own section's items, or, for a release that has none, its summary */
export interface WnFeedItem { release: string; date: string; summary: string; items: string[] }

/** The feed of a portal (r50, the investor dashboard and Updates): every dated release, newest first, at most `limit`.
 *  A release with a "## For <portal>" section shows those items; one without shows its plain-language summary alone. */
export function feedFor(data: WnData, portal: WnPortal, limit = Infinity): WnFeedItem[] {
  const out: WnFeedItem[] = [];
  for (const id of releaseOrder(data)) {
    if (out.length >= limit) break;
    const r = data.releases[id]!;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(r.date)) continue;
    const items = showFor(data, id, portal)?.items ?? [];
    if (!items.length && /^u\d{8}$/.test(id)) continue; // a per-day update with nothing for this portal has no summary worth a line
    out.push({ release: id, date: r.date, summary: r.summary, items });
  }
  return out;
}
