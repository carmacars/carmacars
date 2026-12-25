// REQ-724: a short sound in an open Admin or staff tab for a new lead, a new website visitor, a new chat message from a
// customer and a new in-app notification. The server hands out one mark per kind (migration 5540, /api/alerts/sounds);
// a mark above the highest seen is something new. The first read is the start, so opening a tab is silent.
// At most one sound per read, the most important kind first. No imports: unit tested in Node (sounds.test.ts).

export type SoundKind = 'chat' | 'lead' | 'alert' | 'visitor';
export const KINDS: readonly SoundKind[] = ['chat', 'lead', 'alert', 'visitor'];
export const KIND_LABEL: Record<SoundKind, string> = {
  chat: 'A new live chat message', lead: 'A new lead', alert: 'A new notification', visitor: 'A new website visitor'
};

export interface Marks { lead?: number | null; visitor?: number | null; chat?: number | null; alert?: { at: number; kind: SoundKind } | null }
/** The highest mark seen of each kind (the server's marks only grow with newer rows, but fall back when the newest
 *  row leaves the person's view: a notification read, a lead closed or assigned away). */
export interface Seen { lead: number; visitor: number; chat: number; alert: number }
export interface Prefs { on: boolean; off: SoundKind[] }
export const DEFAULT_PREFS: Prefs = { on: true, off: [] };

const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0);

/** The highest marks after a read. */
export function merge(seen: Seen | null, m: Marks): Seen {
  return {
    lead: Math.max(seen?.lead ?? 0, num(m.lead)), visitor: Math.max(seen?.visitor ?? 0, num(m.visitor)),
    chat: Math.max(seen?.chat ?? 0, num(m.chat)), alert: Math.max(seen?.alert ?? 0, num(m.alert?.at))
  };
}

/** The kind to play for a read (null: nothing newer than what was seen, muted, or the first read). Only a mark above
 *  the highest seen is new. A notification about a lead, a chat or a visitor plays that kind's sound. */
export function pick(seen: Seen | null, now: Marks, prefs: Prefs): SoundKind | null {
  if (!seen || !prefs.on) return null;
  const fresh = new Set<SoundKind>();
  if (num(now.lead) > seen.lead) fresh.add('lead');
  if (num(now.visitor) > seen.visitor) fresh.add('visitor');
  if (num(now.chat) > seen.chat) fresh.add('chat');
  if (now.alert && num(now.alert.at) > seen.alert) fresh.add(KINDS.includes(now.alert.kind) ? now.alert.kind : 'alert');
  return KINDS.find((k) => fresh.has(k) && !prefs.off.includes(k)) ?? null;
}

/** REQ-1192 (owner Dec 15: "I hear alerts and I don't see an alert pop up"): a new thing always shows a line on screen,
 *  the sound is the extra and only plays in a tab that was clicked. Nothing new: neither. */
export function cue(kind: SoundKind | null, canSound: boolean): { pill: string | null; sound: boolean } {
  return kind ? { pill: KIND_LABEL[kind], sound: canSound } : { pill: null, sound: false };
}

/** What the line on screen says: a notification by its own title with a link to it, else the kind's words. `latest` is the
 *  person's newest unread alert (/api/alerts/latest); one older than the mark is not the thing that just arrived. */
export function pillWords(kind: SoundKind, seen: Seen | null, now: Marks, latest: { title: string; url: string | null; created_at: string } | null): { message: string; href: string | null } {
  const at = num(now.alert?.at);
  const fresh = at > (seen?.alert ?? 0) && latest && Date.parse(latest.created_at) >= at - 1000;
  return fresh ? { message: latest.title, href: latest.url } : { message: KIND_LABEL[kind], href: null };
}
/** The kinds that show a line: sounds off silences the sound, not the line; only visitors follow the sound switch. */
export function pillPrefs(p: Prefs): Prefs {
  return { on: true, off: !p.on || p.off.includes('visitor') ? ['visitor'] : [] };
}

/** The person's choices as kept in the browser; anything unreadable is the default (all sounds on). */
export function readPrefs(raw: string | null | undefined): Prefs {
  try {
    const j = JSON.parse(raw ?? '') as Partial<Prefs>;
    return { on: j.on !== false, off: Array.isArray(j.off) ? KINDS.filter((k) => j.off!.includes(k)) : [] };
  } catch { return { ...DEFAULT_PREFS, off: [] }; }
}
export const prefsKey = (userId: string) => `cc-sounds:${userId}`;
/** The key several open tabs share, so one new thing plays once, not once per tab. */
export const PLAYED_KEY = 'cc-sound-played';
export const playedId = (kind: SoundKind, m: Marks) => `${kind}:${num(m.lead)}:${num(m.visitor)}:${num(m.chat)}:${num(m.alert?.at)}`;
/** Reads closer together than this (a burst of live changes) run once. */
export const MIN_GAP_MS = 3000;

/** How often a tab reads: visitors have no live topic, so staff read every 15 seconds while the tab is shown. Browsers
 *  slow timers in hidden tabs (about once a minute), which still plays a sound for a tab in the background. */
export const READ_MS = 15_000;

/** The notes of each sound (Hz, start in seconds, length in seconds): short, soft, and each its own shape.
 *  chat: two quick equal notes; lead: three notes up; alert: two notes down; visitor: one soft low note. */
export const TONES: Record<SoundKind, Array<[number, number, number]>> = {
  chat: [[880, 0, 0.09], [880, 0.14, 0.09]],
  lead: [[659, 0, 0.12], [784, 0.12, 0.12], [1047, 0.24, 0.2]],
  alert: [[988, 0, 0.14], [740, 0.16, 0.22]],
  visitor: [[523, 0, 0.18]]
};
