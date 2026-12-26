// What a request or booking still needs from the renter (migration 1203): the database's list (app.renter_still_needed,
// read with the booking as still_needed) put in order for the checklist at the top of /account and of each booking.
// No imports, so the unit test runs it in Node. The database decides each item's status; this orders them (what to do
// first), works out the progress and where each action goes.

export type NeedStatus = 'missing' | 'review' | 'rejected' | 'done';
export interface NeedItem { /** sent by the renter, not yet looked at */ sent?: boolean; key: string; label: string; status: NeedStatus; reason: string | null; action: { label: string; path: string } | null }
export interface StillNeeded { items: NeedItem[]; done: number; total: number; complete: boolean }

/** What the renter sees for each status. */
export const NEED_STATUS: Record<NeedStatus, { word: string; tone: 'todo' | 'wait' | 'bad' | 'ok' }> = {
  missing: { word: 'Needed', tone: 'todo' },
  rejected: { word: 'Not accepted', tone: 'bad' },
  review: { word: 'Under review', tone: 'wait' },
  done: { word: 'Done', tone: 'ok' }
};
const SENT = /^(licence|selfie):/;

/** The line under an item: its status and reason. The deposit on a saved card is not being reviewed: it waits for its day. */
export const needWord = (i: NeedItem) => (i.key === 'deposit' && i.status === 'review' ? 'Nothing to do' : i.sent ? 'Received' : NEED_STATUS[i.status].word);
const ORDER: Record<NeedStatus, number> = { rejected: 0, missing: 1, review: 2, done: 3 };

/** The list as the database sent it, or null when there is none (an old read, or a booking with nothing to do). */
export function stillNeededOf(b: { still_needed?: Partial<StillNeeded> | null; status?: string; sign_pay?: { pay_after?: boolean } | null } | null | undefined): StillNeeded | null {
  const s = b?.still_needed;
  // REQ-1314: a rental already on the road whose price is still paid after the signature: the list called that payment done
  const payAfter = b?.status === 'on_rent' && b.sign_pay?.pay_after === true;
  if (!s || !Array.isArray(s.items) || s.items.length === 0) return null;
  const items = s.items.filter((i): i is NeedItem => !!i && typeof i.key === 'string' && typeof i.label === 'string' && i.status in NEED_STATUS)
    // REQ-1436: a licence or selfie the renter sent is their step done, not one still open
    .map((i) => (i.status === 'review' && SENT.test(i.key) ? { ...i, status: 'done' as const, sent: true, reason: null, action: null } : i))
    .map((i) => (payAfter && i.key === 'payment' && i.status === 'done' ? { ...i, status: 'missing' as const, action: { label: 'Pay', path: 'checkout' } } : i))
    // "Needed: Still needed: X" under the label "X": the label says it. What is with us needs no button.
    .map((i) => ({ ...i, reason: i.reason?.replace(/\s*Still needed: .*$/, '') || null, action: i.status !== 'review' && i.action && typeof i.action.path === 'string' ? i.action : null }));
  const done = items.filter((i) => i.status === 'done').length;
  return { items, done, total: items.length, complete: done === items.length };
}

/** The renter sent every licence photo and selfie, and our team is checking them. */
export const licenceInReview = (s: StillNeeded | null): boolean => {
  const l = (s?.items ?? []).filter((i) => /^(licence|selfie):/.test(i.key));
  return l.some((i) => i.sent) && l.every((i) => i.status === 'done');
};

/** REQ-1421: every licence and selfie is done (a passed licence counts its selfie: the face is matched at the car). */
export const licenceCleared = (s: StillNeeded | null): boolean => {
  const l = (s?.items ?? []).filter((i) => /^(licence|selfie):/.test(i.key));
  return l.length > 0 && l.every((i) => i.status === 'done' && !i.sent);
};

/** Rejected first (it needs sending again), then needed, then under review, then done; the database's order within each. */
export function orderNeeds(items: NeedItem[]): NeedItem[] {
  return items.map((i, n) => ({ i, n })).sort((a, b) => ORDER[a.i.status] - ORDER[b.i.status] || a.n - b.n).map((x) => x.i);
}

/** Percent done, for the bar: an item under review counts half (sent, not yet accepted). */
export function needProgress(s: StillNeeded): number {
  if (!s.total) return 100;
  const pts = s.items.reduce((sum, i) => sum + (i.status === 'done' ? 1 : i.status === 'review' ? 0.5 : 0), 0);
  return Math.round((100 * pts) / s.total);
}

/** What is left for the renter to do (not done and not waiting on us). */
export const needsAction = (s: StillNeeded) => s.items.filter((i) => i.status === 'missing' || i.status === 'rejected').length;

/** An action's link: an /account path as it is, "#part" on the booking page, else a page under the booking. */
export function needHref(number: string, path: string): string {
  if (path.startsWith('/')) return path;
  const base = `/account/bookings/${encodeURIComponent(number)}`;
  return path.startsWith('#') ? `${base}${path}` : `${base}/${path}`;
}

/** The checklist shows while anything is not done. */
export const showNeeds = (s: StillNeeded | null): s is StillNeeded => !!s && !s.complete;
