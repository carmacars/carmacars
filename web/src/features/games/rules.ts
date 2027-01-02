// Discount games (migrations 0069, 0081, 0094, 0100, 0171, 0172 and 0176): the rules that decide when a game may show (first, again after
// a close, in the request-to-book form), the rotation, and the layouts the games draw. Pure functions (no browser, no imports) so they are
// unit tested and shared by the trigger and the games. The prize itself is drawn by the database; nothing here can
// change it.

export type GameKind = 'wheel' | 'scratch' | 'blackjack' | 'cups' | 'plinko' | 'pack' | 'coin' | 'dice' | 'slots' | 'drop' | 'mystery' | 'pump' | 'jar';
/** The games, in the database's order (app.game_kinds; 0100 adds five, 5600 the gas pump, 7358 the cookie jar). */
export const GAMES: GameKind[] = ['wheel', 'scratch', 'blackjack', 'cups', 'plinko', 'pack', 'coin', 'dice', 'slots', 'drop', 'mystery', 'pump', 'jar'];
/** The browser's settings (app.game_cfg): the first show (page views, any page, since 0100: the key keeps its old name
 *  car_pages; or seconds on the site; exit intent), the re-show after a close (page views since the close or seconds
 *  since the close, whichever first), the most shows in one day in this browser
 *  (0094; REQ-102: no limit per visit), and the offer in the request-to-book form. */
export interface GameCfg { on: boolean; car_pages: number; seconds: number; exit: boolean; reshow_pages: number; reshow_seconds: number; per_day?: number | null; booking: boolean;
  /** 0353: minutes away after which the next page starts a new visit (30) */
  visit_gap?: number }
/** A prize this browser already won and has not claimed (0100): shown as "Your 5% off is saved", never as a new win. */
export interface SavedPrize { label: string; short: string; at: number }
/** What this browser remembers (localStorage, the visitor's own device only): a claim (0172: when, and until when the
 *  games wait), a refusal from the server, the games shown in the current round, the code, the last game shown (0100), a
 *  prize won and not claimed yet (0100), and when a booking request was started or sent here (0100). dismissedAt is
 *  from 0069 and no longer read; claimed and never 'claimed' are from before 0172 and no longer stop a game. */
export interface GameMemory { claimed?: boolean; claimedAt?: number; againAt?: number; never?: string; /** when the server said never (2026-11-06: it is asked again a day later) */ neverAt?: number; seen?: GameKind[]; last?: GameKind; dismissedAt?: number; code?: string; codeUntil?: string; day?: string; dayShows?: number;
  won?: SavedPrize; requested?: number;
  /** 0176: the day (Toronto) this browser last pressed Play again on a saved prize (the server keeps the real limit) */
  againDay?: string }
/** This visit (sessionStorage): when it started, pages and car pages seen, how it began, the games shown, when the
 *  last one was closed (with the car pages seen by then), and (0172) whether a code was claimed in it. */
export interface Visit { start: number; pages: number; cars: string[]; fromSearch: boolean; shows?: number; closedAt?: number; carsAtClose?: number; pagesAtClose?: number; claimed?: boolean;
  /** 0176: Play again on the saved prize was used in this visit (once a visit) */
  again?: boolean;
  /** 0353: the last page or check of this visit; 30 minutes (the setting) away and the next page starts a new visit */
  lastAt?: number;
  /** 0353: the saved prize's badge was hidden in this visit */
  badgeClosed?: boolean }

/** 0353: the visit still going, or null when the visitor has been away longer than the gap (a new visit starts). */
export function liveVisit(v: Visit | null, now: number, gapMinutes = 30): Visit | null {
  if (!v) return null;
  return now - (v.lastAt ?? v.start) > Math.max(5, gapMinutes) * 60_000 ? null : v;
}

/** 0172: after a claim the games wait until the server's again_after (a day after the claim by default, the Admin
 *  setting game_replay_after_claim_days); then they come back on a later visit. A claim remembered from before 0172
 *  (claimed: true, no time) counts as long ago, so the games may come back (the server still decides). */
export const claimWait = (m: GameMemory, now: number): number | null => (typeof m.againAt === 'number' && m.againAt > now ? m.againAt : null);
/** With no day to come back (the setting at 0: one code ever) the browser asks the server again after this many days. */
export const CLAIM_RECHECK_DAYS = 30;
/** The memory after a claim here, or after the server answered "claimed" (with again_after, or none for one code ever). */
export function claimMemory(againAfter: string | null | undefined, now: number): Partial<GameMemory> {
  const t = againAfter ? Date.parse(againAfter) : Number.NaN;
  return { claimed: undefined, never: undefined, claimedAt: now, againAt: Number.isFinite(t) ? t : now + CLAIM_RECHECK_DAYS * 86_400_000 };
}

/** The browser's day (Toronto), for the most games in one day (0094). */
export const gameDay = (now: number) => new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Toronto', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(now));
/** How many games this browser showed today (0094). */
export const shownToday = (m: GameMemory, now: number) => (m.day === gameDay(now) ? m.dayShows ?? 0 : 0);
/** The memory after one more game shown today. */
export const countShown = (m: GameMemory, now: number): Partial<GameMemory> => ({ day: gameDay(now), dayShows: shownToday(m, now) + 1 });
/** How long a won prize stays saved in this browser: the days the database keeps the prize drawn for a visitor
 *  (game_dismiss_days, 14 by default). */
export const SAVED_DAYS = 14;
/** The prize won in this browser and not claimed yet, while it lasts (0100). */
export const savedPrize = (m: GameMemory, now: number): SavedPrize | null =>
  (m.won && !(typeof m.claimedAt === 'number' && m.claimedAt >= m.won.at) && now - m.won.at < SAVED_DAYS * 86_400_000 ? m.won : null);
/** The words of the saved badge: "Your 5% off is saved". */
export const savedWords = (p: { label: string }) => `Your ${p.label} is saved`;
/** 0171: the card of a prize won and not claimed, popping up again by itself: "Your 5% off is still waiting". */
export const waitingWords = (p: { label: string }) => `Your ${p.label} is still waiting`;
/** 0176: after Play again on a saved prize the visitor keeps the better of the two prizes (the server decides):
 *  "You keep your 10% off" when the saved one was better (or as good), "You won 15% off" when the new one is. */
export const keptWords = (p: { label: string }) => `You keep your ${p.label}`;
/** 0176: Play again on a saved prize: once a visit, and at most once a day in this browser (the server's own limit,
 *  game_saved_again_days, is the one that counts; this only hides the button it would refuse). */
export const mayPlayAgain = (m: GameMemory, v: Visit | null | undefined, now: number) => !v?.again && m.againDay !== gameDay(now);
/** 0171: the replay prize ("another go"): a second game, never a code, never saved as a discount. */
export const isReplay = (p: { replay?: boolean } | null | undefined) => p?.replay === true;
/** 0171: the card's heading when the game is over: "You won 5% off", "You won another go!", or for a prize won in an
 *  earlier game "Your 5% off is saved" (opened from the badge or the request-to-book form), "Your 5% off is still
 *  waiting" (popped up again by itself) and "You still have another go". Never "You won" twice for one prize. */
export function wonWords(p: { label: string; replay?: boolean }, how: 'new' | 'saved' | 'waiting'): string {
  if (isReplay(p)) return how === 'new' ? 'You won another go!' : 'You still have another go';
  return how === 'new' ? `You won ${p.label}` : how === 'saved' ? savedWords(p) : waitingWords(p);
}
/** How long a booking request in progress keeps the games away (0100). */
export const REQUEST_DAYS = 30;
/** A booking request in progress in this browser (0100): the request form's draft (localStorage cc.request.v2, with a
 *  step past the first or a saved draft), or a request sent here. Then no game shows on the site. */
export function requestInProgress(a: { mem: GameMemory; draft: { step?: number; token?: string | null; draftId?: string | null; at?: number } | null; now: number }): boolean {
  const recent = (t: number | undefined) => typeof t === 'number' && a.now - t < REQUEST_DAYS * 86_400_000;
  if (recent(a.mem.requested)) return true;
  const d = a.draft;
  return Boolean(d && recent(d.at) && ((d.step ?? 1) > 1 || d.token || d.draftId));
}
export type Trigger = 'pages' | 'time' | 'exit';
/** Why a game shows, and whether as the small slide-in (the first page of a phone visit from a search engine). 0176:
 *  repop: the card of a prize won and not claimed, popping up again by itself (always the small slide-in). */
export interface Fire { why: Trigger | 'saved'; slim: boolean; repop?: boolean }

/** How much later the small slide-in comes on the first page of a phone visit from a search engine. */
export const SEARCH_LANDING_DELAY = 15_000;

/** Pages where a game never shows: booking, checkout and paying, signing, sign-in, portals, documents, a request's own
 *  pages (0100: my-request, continue). The request-to-book form has its own game (bookingPath). */
const NEVER = /^\/(book|account|owner|admin|va|field|staff|staff-restore|suspended-pay|investor|sign|sign-in|sign-document|create-account|reset-password|update-password|two-step|choose-portal|read-only|link-expired|unsubscribe|guide-pdf|files|d|r|list-your-car\/apply|auth|my-request|continue|checkout|pay|payment)(\/|$)/;
const PAYSIGN = /\/(pay|payment|sign|checkout)(\/|$)/;
export const excludedPath = (path: string) => NEVER.test(path) || PAYSIGN.test(path);
/** The request-to-book form (/book and /book/<car>), where the inline card is offered; never its sent page. */
export const bookingPath = (path: string) => /^\/book(\/[a-z0-9-]+)?\/?$/.test(path) && !/^\/book\/sent(\/|$)/.test(path) && !PAYSIGN.test(path);

/** A car page: /cars/<slug>. */
export function carSlug(path: string): string | null {
  const m = /^\/cars\/([a-z0-9-]+)\/?$/.exec(path);
  return m ? m[1]! : null;
}

export function isSearchReferrer(ref: string | null | undefined): boolean {
  if (!ref) return false;
  try { return /(^|\.)(google|bing|duckduckgo|yahoo|ecosia|baidu|yandex|brave|startpage|qwant)\.[a-z.]+$/i.test(new URL(ref).hostname); } catch { return false; }
}

/** Why the site's game may not show to this visitor now (null: it may). Signed-in people see it too (r50, 5040), but never inside the portals (excludedPath).
 *  0100: never once a booking request is in progress. 0171: a prize won here and not claimed no longer stops it: the
 *  card pops up again with that prize ("Your 5% off is still waiting"; the server returns the saved play), 0176: once a
 *  visit, as the small slide-in with Get my code and Play again, with the small badge between. 0172: a claim stops it for the rest of the visit and until the
 *  wait after it ends, then it comes back on a later visit. */
/** How long the server's "known" or "signed in" answer is kept in this browser before it is asked again. */
export const NEVER_RECHECK_MS = 86_400_000;

export function ineligible(a: { cfg: GameCfg | null; mem: GameMemory; path: string; visit?: Visit | null; now?: number; busy?: boolean; saved?: boolean }): string | null {
  if (a.visit?.claimed || claimWait(a.mem, a.now ?? Date.now()) !== null) return 'claimed';
  // 2026-11-06: the server's "known" or "signed in" holds for a day, then the server is asked again (it used to hold for
  // good: a browser that once played while signed in, or before a sign-out, never saw a game again)
  // r50 (5040): signed-in people get the game too: an old "signed_in" kept by this browser is ignored
  if (a.mem.never && a.mem.never !== 'claimed' && a.mem.never !== 'signed_in' && (a.now ?? Date.now()) - (a.mem.neverAt ?? 0) < NEVER_RECHECK_MS) return a.mem.never;
  if (excludedPath(a.path)) return 'page';
  if (a.busy) return 'in_progress';
  if (!a.cfg) return 'no_settings';
  if (!a.cfg.on) return 'off';
  return null;
}

/** Why the request-to-book form may not offer the game (null: it may). Anyone who has not claimed, signed-in renters
 *  included; never staff (the server says so). A visitor the site leaves alone because they are known or signed in
 *  is welcome here; only a claim stops it (0172: until the wait after it ends). */
export function bookingIneligible(a: { cfg: GameCfg | null; mem: GameMemory; path: string; staff?: boolean; promoApplied?: boolean; now?: number }): string | null {
  if (claimWait(a.mem, a.now ?? Date.now()) !== null) return 'claimed';
  if (a.staff) return 'staff';
  if (!bookingPath(a.path)) return 'page';
  if (!a.cfg) return 'no_settings';
  if (!a.cfg.on || !a.cfg.booking) return 'off';
  if (a.promoApplied) return 'has_code';
  return null;
}

/** After a close: the page views since the close (any page) or the time since the close, whichever comes first
 *  (0094, the owner's 0100 defaults: the 3rd page view or 2 minutes); a rule set to 0 is left out; both at 0: no game
 *  again in this visit. */
export function reshowDue(cfg: GameCfg, v: Visit, now: number): Trigger | null {
  if (v.closedAt === undefined) return null;
  if (cfg.reshow_pages > 0 && v.pages - (v.pagesAtClose ?? v.pages) >= cfg.reshow_pages) return 'pages';
  if (cfg.reshow_seconds > 0 && now - v.closedAt >= cfg.reshow_seconds * 1000) return 'time';
  return null;
}

/** Which rule fires now. The first game of a visit: enough page views (any page, 0100), enough time, or exit intent
 *  (computers only, when on), whichever first. After a close: enough page views or enough time since the close,
 *  whichever first. On the first page of a phone visit from a search engine there is no interstitial: the
 *  game waits for the second page, or comes SEARCH_LANDING_DELAY after its rule as the small slide-in. */
export function trigger(a: { cfg: GameCfg; visit: Visit; now: number; exit?: boolean; phone: boolean; today?: number; saved?: boolean }): Fire | null {
  const { cfg, visit: v, now } = a;
  const shows = v.shows ?? 0;
  if (cfg.per_day && (a.today ?? 0) >= cfg.per_day) return null;
  // 0176: a prize won and not claimed pops up again once a visit, on the first-show rules, as the small slide-in
  if (a.saved && shows === 0) { const f = firstShow(a); return f ? { ...f, slim: true, repop: true } : null; }
  if (shows > 0) {
    if (v.closedAt === undefined) return null; // one is open
    const why = reshowDue(cfg, v, now);
    // a prize won and not claimed comes back as the small card each time (never the full card)
    return why ? (a.saved ? { why, slim: true, repop: true } : { why, slim: false }) : null;
  }
  return firstShow(a);
}

/** The first card of a visit: enough page views, enough time or exit intent (the phone search landing waits). */
function firstShow(a: { cfg: GameCfg; visit: Visit; now: number; exit?: boolean; phone: boolean }): Fire | null {
  const { cfg, visit: v, now } = a;
  // 0100: page views on any page (the 2nd by default)
  const byPages = cfg.car_pages > 0 && v.pages >= cfg.car_pages;
  if (a.phone && v.fromSearch && v.pages <= 1) {
    // when the rule would have fired: at once by pages (the landing page is a car page), or after the seconds
    const at = byPages ? v.start : cfg.seconds > 0 ? v.start + cfg.seconds * 1000 : null;
    if (at === null || now < at + SEARCH_LANDING_DELAY) return null;
    return { why: byPages ? 'pages' : 'time', slim: true };
  }
  if (byPages) return { why: 'pages', slim: false };
  if (cfg.seconds > 0 && now - v.start >= cfg.seconds * 1000) return { why: 'time', slim: false };
  if (a.exit && cfg.exit && !a.phone) return { why: 'exit', slim: false };
  return null;
}

/** When to look again (ms from now), so a timer can fire the time rule on time; null when no time rule is pending. */
export function nextCheck(a: { cfg: GameCfg; visit: Visit; now: number; phone: boolean; today?: number; saved?: boolean }): number | null {
  const { cfg, visit: v, now } = a;
  const shows = v.shows ?? 0;
  if (cfg.per_day && (a.today ?? 0) >= cfg.per_day) return null;
  let at: number | null = null;
  if (shows > 0) {
    // the time rule is the one a timer can wait for; the page rule is checked on each page
    if (v.closedAt !== undefined && cfg.reshow_seconds > 0) at = v.closedAt + cfg.reshow_seconds * 1000;
  } else {
    const byPages = cfg.car_pages > 0 && v.pages >= cfg.car_pages;
    const timeAt = cfg.seconds > 0 ? v.start + cfg.seconds * 1000 : null;
    if (a.phone && v.fromSearch && v.pages <= 1) at = byPages ? v.start + SEARCH_LANDING_DELAY : timeAt === null ? null : timeAt + SEARCH_LANDING_DELAY;
    else at = timeAt;
  }
  return at === null ? null : Math.max(0, at - now);
}

/** The visit after a game is shown, and after it is closed. */
export const shown = (v: Visit): Visit => ({ ...v, shows: (v.shows ?? 0) + 1, closedAt: undefined, carsAtClose: undefined, pagesAtClose: undefined });
export const closed = (v: Visit, now: number): Visit => ({ ...v, closedAt: now, carsAtClose: v.cars.length, pagesAtClose: v.pages });

/** The games this browser has shown in the current round, with one more: once every game on was shown, a new round
 *  starts with the one just shown (so the next is never the same twice in a row). */
export function addSeen(seen: GameKind[] | undefined, g: GameKind, on: GameKind[] = GAMES): GameKind[] {
  const s = (seen ?? []).filter((x) => on.includes(x));
  const next = s.includes(g) ? s : [...s, g];
  return on.every((x) => next.includes(x)) ? [g] : next;
}

/** The games that may come next (the server's own rule, app.game_next_kind): the ones still to come in this round
 *  (all of them again once the round is complete), never the game shown last while another is on (0100), so one
 *  visitor never gets the same game twice in a row. */
export function unseen(seen: GameKind[] | undefined, on: GameKind[] = GAMES, last?: GameKind): GameKind[] {
  const s = (seen ?? []).filter((x) => on.includes(x));
  let left = on.filter((x) => !s.includes(x));
  if (!left.length) left = on;
  const fresh = left.filter((x) => x !== last);
  return fresh.length ? fresh : left;
}
/** One pick by weight among the games that may come next. */
export function nextGame(a: { seen?: GameKind[]; last?: GameKind; on?: GameKind[]; weights?: Partial<Record<GameKind, number>>; r: () => number }): GameKind | null {
  const on = (a.on ?? GAMES).filter((g) => (a.weights ? (a.weights[g] ?? 0) > 0 : true));
  if (!on.length) return null;
  const pool = unseen(a.seen, on, a.last);
  const w = pool.map((g) => (a.weights ? a.weights[g] ?? 0 : 1));
  const total = w.reduce((x, y) => x + y, 0);
  let x = a.r() * total;
  for (let i = 0; i < pool.length; i++) { x -= w[i]!; if (x < 0) return pool[i]!; }
  return pool[pool.length - 1]!;
}

/** The visit with one more page. */
export function addPage(v: Visit, path: string): Visit {
  const slug = carSlug(path);
  return { ...v, pages: v.pages + 1, cars: slug && !v.cars.includes(slug) ? [...v.cars, slug] : v.cars };
}

/** A prize's words; replay (0171): "another go", a second game. */
export interface PrizeWord { key: string; short: string; label: string; replay?: boolean; /** r50 hotfix 2: the line under the prize (the game in Rewards: Rewards points) */ note?: string }

/** The wheel's 12 slices: the most common prize on every other slice, the rest in turn between them (the rarest once
 *  or twice), so the wheel looks lively; the terms say the chances differ. Every prize is on the wheel: with more
 *  prizes than the slices between, some of the common prize's slices give way to them. */
export function wheelSlices(prizes: PrizeWord[], n = 12): PrizeWord[] {
  if (!prizes.length) return [];
  if (prizes.length === 1) return Array.from({ length: n }, () => prizes[0]!);
  const [top, ...rest] = prizes;
  // rest in the order of the table (most to least likely); the rarer ones appear less often
  const cycle: PrizeWord[] = [];
  rest.forEach((p, i) => { for (let k = 0; k < Math.max(1, rest.length - i); k++) cycle.push(p); });
  const spread: PrizeWord[] = [];
  const pool = [...cycle];
  // interleave so equal prizes are apart
  while (pool.length) { for (const p of rest) { const j = pool.indexOf(p); if (j >= 0) { spread.push(p); pool.splice(j, 1); } } }
  const out = Array.from({ length: n }, (_, i) => (i % 2 === 0 ? top! : spread[((i - 1) / 2) % spread.length]!));
  // a prize that found no slice takes one of the common prize's, from the far side
  const missing = rest.filter((p) => !out.includes(p));
  missing.forEach((p, k) => { out[n - 2 - 2 * k] = p; });
  return out;
}

/** Where the wheel stops: total degrees to turn so the pointer (at the top) rests inside a slice showing the prize.
 *  near: stop close to the edge next to another prize, for a near miss. */
export function wheelStop(slices: PrizeWord[], key: string, r: () => number, turns = 5, near = true): { index: number; degrees: number } {
  const matches = slices.map((s, i) => (s.key === key ? i : -1)).filter((i) => i >= 0);
  const index = matches.length ? matches[Math.floor(r() * matches.length)]! : 0;
  const size = 360 / slices.length;
  // inside the slice: 15% to 85% of its width, or 8% to 18% from an edge for a near miss
  const within = near ? (r() < 0.5 ? 0.08 + r() * 0.1 : 0.82 + r() * 0.1) : 0.15 + r() * 0.7;
  const at = index * size + within * size; // the angle of the slice point that must come to the top
  return { index, degrees: turns * 360 + (360 - at) };
}

/** Plinko's slots (rows + 1): the rarest prize in the middle, then the next rarest beside it, left and right in turn,
 *  the most common at the sides. Every prize has a slot while there are slots enough. */
export function plinkoSlots(prizes: PrizeWord[], rows = 8): PrizeWord[] {
  const n = rows + 1;
  if (!prizes.length) return [];
  const rarest = [...prizes].reverse(); // least likely first
  const mid = Math.floor(n / 2);
  const out: PrizeWord[] = Array.from({ length: n }, () => prizes[0]!);
  // the order outwards from the middle: mid, mid-1, mid+1, mid-2, mid+2, ...
  const order = [mid];
  for (let d = 1; order.length < n; d++) { if (mid - d >= 0) order.push(mid - d); if (mid + d < n) order.push(mid + d); }
  rarest.slice(0, n).forEach((p, i) => { out[order[i]!] = p; });
  return out;
}

/** A path down the pegs (true: right) that ends in a slot showing the prize. It stays near the middle as long as it
 *  can and turns off late, so the disc passes the big prizes (a near miss) and still lands where the draw says. */
export function plinkoPath(slots: PrizeWord[], key: string, r: () => number): { slot: number; moves: boolean[] } {
  const rows = slots.length - 1;
  const matches = slots.map((s, i) => (s.key === key ? i : -1)).filter((i) => i >= 0);
  const slot = matches.length ? matches[Math.floor(r() * matches.length)]! : Math.floor(rows / 2);
  let right = slot, left = rows - slot;
  const moves: boolean[] = [];
  for (let i = 0; i < rows; i++) {
    const remaining = rows - i;
    let go: boolean;
    if (right === remaining) go = true; // only rights left to reach the slot
    else if (left === remaining) go = false;
    else {
      const pos = moves.filter(Boolean).length - i / 2; // left of the middle when negative
      go = pos < 0 ? true : pos > 0 ? false : r() < 0.5;
    }
    moves.push(go);
    if (go) right--; else left--;
  }
  return { slot, moves };
}

/** Blackjack: the value of a hand (aces 1 or 11). */
export function handValue(cards: number[]): number {
  let total = 0, aces = 0;
  for (const c of cards) { if (c === 1) { aces++; total += 11; } else total += Math.min(c, 10); }
  while (total > 21 && aces) { total -= 10; aces--; }
  return total;
}

/** A shuffled deck of ranks 1 (ace) to 13 (king), four of each. */
export function deck(r: () => number): number[] {
  const d = Array.from({ length: 52 }, (_, i) => (i % 13) + 1);
  for (let i = d.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [d[i], d[j]] = [d[j]!, d[i]!]; }
  return d;
}

export type HandResult = 'blackjack' | 'win' | 'push' | 'lose' | 'bust';
/** The dealer draws to 17; the result of the hand (the prize is the same whatever happens). */
export function settle(player: number[], dealer: number[], draw: () => number): { dealer: number[]; result: HandResult } {
  const p = handValue(player);
  const d = [...dealer];
  if (p > 21) return { dealer: d, result: 'bust' };
  if (p === 21 && player.length === 2) return { dealer: d, result: 'blackjack' };
  while (handValue(d) < 17) d.push(draw());
  const dv = handValue(d);
  return { dealer: d, result: dv > 21 || p > dv ? 'win' : p === dv ? 'push' : 'lose' };
}

/** The cups' shuffle: a list of swaps (pairs of positions) for about three seconds of motion. */
export function cupSwaps(r: () => number, count = 7): Array<[number, number]> {
  const pairs: Array<[number, number]> = [[0, 1], [1, 2], [0, 2]];
  const out: Array<[number, number]> = [];
  for (let i = 0; i < count; i++) {
    let p = pairs[Math.floor(r() * 3)]!;
    if (out.length && out[out.length - 1]![0] === p[0] && out[out.length - 1]![1] === p[1]) p = pairs[(pairs.indexOf(p) + 1) % 3]!;
    out.push(p);
  }
  return out;
}

/** A first name, an email and an optional phone, checked before the server checks them again. */
export function claimProblems(v: { first: string; email: string; phone: string }): Record<string, string> {
  const e: Record<string, string> = {};
  if (!v.first.trim() || v.first.trim().length > 60) e.first = 'Enter your first name.';
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]{2,}$/.test(v.email.trim())) e.email = v.email.trim() ? 'Enter an email address like name@example.com.' : 'Enter your email so we can send the code.';
  const d = v.phone.replace(/\D/g, '');
  if (v.phone.trim() && !(d.length === 10 || (d.length === 11 && d.startsWith('1')) || (v.phone.trim().startsWith('+') && d.length >= 8 && d.length <= 15))) e.phone = 'Enter a mobile number with area code, or leave it empty.';
  return e;
}

/** A prize of the table (Settings, Discount games): a percentage, an amount or free days, its own minimum length and
 *  cap; or (0171) replay: another go, a second game drawn from the other prizes. */
export interface PrizeRow { key: string; percent_bps?: number; amount_cents?: number; free_days?: number; min_days?: number; max_cents?: number; replay?: boolean; weight: number }
/** What one prize takes off the average booking (net rental charge, billable days), as the database applies it: never
 *  on a shorter booking than its minimum, never above its cap (or the games' cap for a percentage or free days). */
export function prizeCost(p: PrizeRow, basis: { charge_cents: number; days: number }, defaultCap: number | null): number {
  const { charge_cents: c, days } = basis;
  if (p.replay || c <= 0 || days <= 0) return 0;
  if (p.min_days && days < p.min_days) return 0;
  const cap = p.amount_cents ? null : (p.max_cents ?? defaultCap);
  const raw = p.percent_bps ? Math.round((c * p.percent_bps) / 10000) : p.free_days ? Math.round((c * Math.min(p.free_days, days)) / days) : (p.amount_cents ?? 0);
  return Math.min(raw, c, cap ?? c);
}
/** The expected discount of one claimed code: each prize's cost on the average booking, by its chance. A code is never
 *  the replay prize (0171: its second game draws from the others), so the chances are those of the other prizes. */
export function expectedCost(prizes: PrizeRow[], basis: { charge_cents: number; days: number }, defaultCap: number | null): number {
  const real = prizes.filter((p) => !p.replay);
  const total = real.reduce((a, p) => a + (p.weight > 0 ? p.weight : 0), 0);
  if (total <= 0) return 0;
  return real.reduce((a, p) => a + (p.weight > 0 ? (p.weight / total) * prizeCost(p, basis, defaultCap) : 0), 0);
}
/** 0171: a prize's words on a small surface (a wheel slice, a reel, a Plinko slot): the font scale for its short word,
 *  1 up to four letters ("$100", "FREE"), smaller for a longer one ("REPLAY"). */
export const shortScale = (short: string) => (short.length <= 4 ? 1 : 4 / short.length);

/** The card pack: five cards, four CarmaCars picture cards (never a real trading card design) and the prize last. */
export type PackCard = { kind: 'art'; title: string; hue: number } | { kind: 'prize' };
const ART = ['City run', 'Highway', 'Airport pickup', 'Road trip', 'Weekend away', 'Night drive', 'Lake drive', 'Downtown'];
export function packCards(r: () => number, count = 5): PackCard[] {
  const pool = [...ART];
  const art: PackCard[] = [];
  for (let i = 0; i < count - 1; i++) {
    const j = Math.floor(r() * pool.length);
    art.push({ kind: 'art', title: pool.splice(j, 1)[0]!, hue: Math.floor(r() * 360) });
  }
  return [...art, { kind: 'prize' }];
}
/** How far the top strip is torn (0 to 1) after a drag from x0 to x across a pack w wide; open at 0.6. */
export const tearProgress = (x0: number, x: number, w: number) => (w <= 0 ? 0 : Math.max(0, Math.min(1, Math.abs(x - x0) / w)));
export const TORN = 0.6;

/** The slot machine (0100): three reels of the prize table's words (each prize at least once, the common ones more
 *  often, the rare ones once), and where each reel stops so the middle row shows the drawn prize three times. The
 *  first two reels often pass a bigger prize just before they stop. */
export function slotStrip(prizes: PrizeWord[], n = 12): PrizeWord[] { return wheelSlices(prizes, n); }
export function slotStops(strip: PrizeWord[], key: string, r: () => number, reels = 3): number[] {
  const at = strip.map((s, i) => (s.key === key ? i : -1)).filter((i) => i >= 0);
  const pick = () => (at.length ? at[Math.floor(r() * at.length)]! : 0);
  return Array.from({ length: reels }, pick);
}
/** A die's face (1 to 6). The dice and the coin are for show: whatever they land on, the prize is the one drawn. */
export const dieFace = (r: () => number) => 1 + Math.min(5, Math.floor(r() * 6));
export type CoinSide = 'heads' | 'tails';
export const coinFlip = (r: () => number): CoinSide => (r() < 0.5 ? 'heads' : 'tails');
/** The mystery boxes (0100): three closed boxes; whichever is picked opens on the drawn prize, the other two stay shut. */
export const MYSTERY_BOXES = 3;

/** 7358 (REQ-1250): the cookie jar. A jar holds JAR_MIN to JAR_MAX cookies; the player picks one of three guesses, one of
 *  them right. Like the coin and the dice it is for show: whatever the guess, the prize is the one the database drew. */
export const JAR_MIN = 24, JAR_MAX = 96;
export interface JarRound { count: number; choices: number[] }
/** One round: the cookies in the jar and three different guesses (one under, the right count, one over). The wrong
 *  guesses are 12 to 40 percent off the count. */
export function jarRound(r: () => number): JarRound {
  const count = JAR_MIN + Math.min(JAR_MAX - JAR_MIN, Math.floor(r() * (JAR_MAX - JAR_MIN + 1)));
  const off = () => Math.max(6, Math.round(count * (0.12 + r() * 0.28)));
  const lo = Math.max(JAR_MIN - 8, count - off()), hi = count + off();
  return { count, choices: [lo, count, hi] };
}
/** The words after the guess: spot on, within 10 percent, or not quite (every guess still wins the prize). */
export function jarVerdict(guess: number, count: number): 'spot' | 'close' | 'off' {
  if (guess === count) return 'spot';
  return Math.abs(guess - count) <= Math.max(2, count * 0.1) ? 'close' : 'off';
}
/** Where each cookie lies in the jar (x and y in percent of the jar's inside, y 0 at the bottom, a little rotation). The
 *  cookies fill from the bottom in rows, so the pile's height tells the count. */
export function jarCookies(count: number, r: () => number): Array<{ x: number; y: number; turn: number }> {
  const perRow = 9;
  return Array.from({ length: count }, (_, i) => {
    const row = Math.floor(i / perRow), col = i % perRow;
    const shift = row % 2 ? 0.5 : 0;
    return { x: Math.min(94, Math.max(6, ((col + shift + 0.5) / (perRow + 0.5)) * 100 + (r() - 0.5) * 3)), y: row * 8.5 + 3 + (r() - 0.5) * 2, turn: Math.round(r() * 360) };
  });
}

/** 5600 (REQ-730): the gas pump. A run's meter is [ms, cents] points drawn by the database at Start (app.game_pump_curve);
 *  the meter between two points is the straight line, rounded down, and after the last point it stays there. The same
 *  rule as app.game_pump_cents, which decides the result: only exactly 10000 cents ($100.00) wins. */
export type PumpKnots = Array<[number, number]>;
export const PUMP_TARGET = 10000;
export function pumpCents(knots: PumpKnots, ms: number): number {
  const t = Math.floor(ms);
  if (t < 0 || !knots.length) return 0;
  for (let i = 0; i + 1 < knots.length; i++) {
    const [t0, c0] = knots[i]!, [t1, c1] = knots[i + 1]!;
    if (t >= t0 && t < t1) return c0 + Math.floor(((c1 - c0) * (t - t0)) / (t1 - t0));
  }
  return knots[knots.length - 1]![1];
}
/** The run's end: the last point's time (the browser stops the pump there by itself). */
export const pumpEnd = (knots: PumpKnots) => (knots.length ? knots[knots.length - 1]![0] : 0);
/** The meter as the pump shows it: "$99.87". */
export const pumpMoney = (cents: number) => `$${(Math.max(0, cents) / 100).toFixed(2)}`;
/** The preview's run (no server): one sample meter, $100.00 at 4,800 ms for 15 ms. */
export const PUMP_SAMPLE: PumpKnots = [[0, 0], [1400, 3400], [2800, 6800], [3770, 9800], [4270, 9890], [4320, 9968], [4800, 10000], [5400, 10040]];
