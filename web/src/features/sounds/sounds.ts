// REQ-724: a short sound in an open Admin or staff tab for a new lead, a new website visitor, a new chat message from a
// customer and a new in-app notification. The server hands out one mark per kind (migration 5540, /api/alerts/sounds);
// a mark that changed since the last read is something new. The first read is the start, so opening a tab is silent.
// At most one sound per read, the most important kind first. No imports: unit tested in Node (sounds.test.ts).

export type SoundKind = 'chat' | 'lead' | 'alert' | 'visitor';
export const KINDS: readonly SoundKind[] = ['chat', 'lead', 'alert', 'visitor'];
export const KIND_LABEL: Record<SoundKind, string> = {
  chat: 'A new live chat message', lead: 'A new lead', alert: 'A new notification', visitor: 'A new website visitor'
};

export interface Marks { lead?: string | null; visitor?: string | null; chat?: string | null; alert?: { id: string; kind: SoundKind } | null }
export interface Prefs { on: boolean; off: SoundKind[] }
export const DEFAULT_PREFS: Prefs = { on: true, off: [] };

/** The kind to play for what changed between two reads (null: nothing new, muted, or the first read).
 *  A notification about a lead, a chat or a visitor plays that kind's sound. */
export function pick(before: Marks | null, now: Marks, prefs: Prefs): SoundKind | null {
  if (!before || !prefs.on) return null;
  const fresh = new Set<SoundKind>();
  if (now.lead && now.lead !== before.lead) fresh.add('lead');
  if (now.visitor && now.visitor !== before.visitor) fresh.add('visitor');
  if (now.chat && now.chat !== before.chat) fresh.add('chat');
  if (now.alert && now.alert.id !== before.alert?.id) fresh.add(KINDS.includes(now.alert.kind) ? now.alert.kind : 'alert');
  return KINDS.find((k) => fresh.has(k) && !prefs.off.includes(k)) ?? null;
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
export const playedId = (kind: SoundKind, m: Marks) => `${kind}:${m.lead ?? ''}:${m.visitor ?? ''}:${m.chat ?? ''}:${m.alert?.id ?? ''}`;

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
