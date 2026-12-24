// The weekly townhall (1062). Pure: the deck page and the unit tests share it.
import { plain } from '../admin/words.ts';

export interface Point { label: string; value: string }
/** 1068: a staff member's tile on the people slide: their role's numbers and an Admin's shout-out. */
export interface Person { user_id: string; name: string; role: string; points: Point[] | null; shoutout?: string | null }
export interface Slide { key: string; title: string; admin_only: boolean; points: Point[]; /** 1505: the section's minutes in the 30-minute run */ minutes?: number; board?: Point[]; lines?: string[]; note?: string | null; people?: Person[];
  /** 4600: the top incident's candidates (most serious first) and whether an Admin picked it */ /** 4620: the dev slide's fixed bugs, a line each, and who reported them */ bug_lines?: string[]; reporters?: Array<{ user_id: string; name: string; fixed: number }>; candidates?: Array<{ ref: string; label: string }>; picked?: 'admin' | 'automatic'; pick_ref?: string | null }
export interface Townhall { admin: boolean; next_at: string | null; minutes: number; call_url: string | null; weekday: number; time: string; finance_to_staff: boolean; weeks: string[];
  deck: { id: string; week_of: string; built_at: string; slides: Slide[]; recording_url?: string | null } | null;
  /** 1068: attendance (join through the site or check in); for an Admin, the website's visitor sessions per weekday (8 weeks) */
  checked_in?: boolean; can_check_in?: boolean; visitors?: Record<string, number> | null; attendance?: { meetings: number; last_absent: number | null } | null;
  /** 1505: a join waiting for Confirm; the run's minutes; the recordings; stories; social figures and attendance marks (Admin) */
  joined_unconfirmed?: boolean; run_minutes?: number; recordings?: Array<{ week_of: string; url: string }>;
  my_stories?: Array<{ id: string; body: string; picked: boolean; week_of: string }>; stories?: Array<{ id: string; name: string; body: string; picked: boolean; week_of: string }> | null;
  social?: Array<{ week_of: string; platform: string; followers: number | null; posts: number | null; views: number | null }> | null;
  /** 5263 (REQ-156): the share of the call that counts as attended */ attend_share_bps?: number;
  /** 5263 (REQ-156): filled by the in-site call: minutes each person was in it, attended at the share (Program settings) */
  mark?: { meeting_at: string | null; call_minutes?: number; share_bps?: number; from_call?: boolean;
    people: Array<{ user_id: string; name: string; present: boolean; locked: boolean; minutes?: number; corrected?: boolean }> } | null;
  /** r45 (2863): the next one cancelled; for an Admin the last 8 meetings (held or not) and the next 4 (cancelled or not) */
  next_cancelled?: boolean; meetings?: { past: PastMeeting[]; upcoming: UpcomingMeeting[] } | null;
  /** r50 (5010): the call is in the site (else the outside link, the fallback an Admin switches to) */ in_site?: boolean; calls_mode?: 'in_site' | 'link' }
export interface PastMeeting { meeting_at: string; held: boolean; reason: string | null; missed: number; attended: number }
export interface UpcomingMeeting { meeting_at: string; cancelled: boolean; reason: string | null }

/** r45 (2863): a past meeting in words: "held: 6 there, 1 missed" or "not held (the reason)". */
export function meetingWords(m: PastMeeting): string {
  return m.held ? `held: ${m.attended} there, ${m.missed} missed` : `not held${m.reason ? ` (${plain(m.reason)})` : ''}: nobody counts as absent`;
}

/** 1505: the run's clock: each section's start minute (0 for the first), for the presenter */
export function runClock(slides: Slide[]): number[] {
  let t = 0;
  return slides.map((s) => { const at = t; t += s.minutes ?? 0; return at; });
}

export const WEEKDAY = ['', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'] as const;
/** 1068: the visitor sessions per weekday (Monday first), for the Admin's table beside the fixed day; the quietest marked. */
export function visitorDays(v: Record<string, number> | null | undefined): Array<{ day: number; name: string; sessions: number; quietest: boolean }> {
  if (!v) return [];
  const rows = [1, 2, 3, 4, 5, 6, 7].map((d) => ({ day: d, name: WEEKDAY[d]!, sessions: Number(v[String(d)] ?? 0), quietest: false }));
  const min = Math.min(...rows.map((r) => r.sessions));
  return rows.map((r) => ({ ...r, quietest: rows.some((x) => x.sessions > 0) && r.sessions === min }));
}
export interface Release { release: string; title: string; date: string; summary: string }

/** The releases shipped in the week that starts on weekOf (a Monday, YYYY-MM-DD): the development updates slide. */
export function releasesOfWeek(list: Release[], weekOf: string): Release[] {
  const a = Date.parse(`${weekOf}T00:00:00Z`);
  const z = a + 7 * 86_400_000;
  return list.filter((r) => /^\d{4}-\d{2}-\d{2}$/.test(r.date) && Date.parse(`${r.date}T12:00:00Z`) >= a && Date.parse(`${r.date}T12:00:00Z`) < z);
}

/** The deck's slides with the platform updates filled in. */
export function withReleases(slides: Slide[], releases: Release[]): Slide[] {
  return slides.map((s) => {
    if (s.key !== 'dev') return s;
    const tech = releases.length ? releases.map((r) => `${r.title}: ${r.summary}`) : ['No release shipped this week.'];
    const fixed = s.points.find((p) => p.label === 'Bugs fixed this week')?.value;
    const open = s.points.find((p) => p.label === 'Bugs still open')?.value;
    if (fixed === undefined) return { ...s, lines: tech };
    const bugs = s.bug_lines?.length ? s.bug_lines : ['No staff bug reports were fixed this week.'];
    return { ...s, lines: [...tech, `Bugs fixed this week: ${fixed}. Still open: ${open ?? 0}.`, ...bugs] };
  });
}

// The weekly calendar invite (.ics) is built by the database (migration 5000, app.ics_build): the emailed invites and
// the Add to calendar download (/api/townhall-ics) are the same event.

// ---------------------------------------------------------------- 2590: the townhall card of every portal home
export interface TownhallLinkRead { has_link: boolean; next_at: string | null; minutes: number; live: boolean; card?: boolean; ends_at?: string | null;
  checked_in?: boolean; missed_last?: boolean; /** r50 (5010) */ in_site?: boolean }
export interface TownhallCardModel { headline: string; when: string; countdown: string; joinOpen: boolean; live: boolean; checkedIn: boolean; warn: string | null }
const torontoWhen = (iso: string) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Toronto', weekday: 'long', month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit' }).format(new Date(iso));
const torontoDay = (ms: number) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Toronto' }).format(new Date(ms));
/** "in 2 h 5 min", "in 12 min", "now" */
export function countdown(ms: number): string {
  if (ms <= 0) return 'now';
  const m = Math.ceil(ms / 60_000);
  if (m < 60) return `in ${m} min`;
  const h = Math.floor(m / 60);
  const r = m % 60;
  return h >= 24 ? `in ${Math.floor(h / 24)} d ${h % 24} h` : `in ${h} h${r ? ` ${r} min` : ''}`;
}
/** The card: from the day before (the read says) until the call ends; Join from 15 minutes before; the warning after a miss. */
export function townhallCard(v: TownhallLinkRead | null | undefined, now: number): TownhallCardModel | null {
  if (!v?.next_at || !v.card) return null;
  const at = Date.parse(v.next_at);
  const end = v.ends_at ? Date.parse(v.ends_at) : at + (v.minutes || 30) * 60_000;
  if (!Number.isFinite(at) || now >= end) return null;
  const live = now >= at;
  const today = torontoDay(now) === torontoDay(at);
  return {
    headline: live ? 'The townhall is on now' : today ? 'Townhall today' : 'Townhall tomorrow',
    when: `${torontoWhen(v.next_at)}, Toronto time`,
    countdown: live ? 'on now' : countdown(at - now),
    joinOpen: now >= at - 15 * 60_000,
    live,
    checkedIn: Boolean(v.checked_in),
    warn: v.missed_last ? 'You missed the last townhall: one more miss locks your account.' : null
  };
}

/** 5263 (REQ-156): one person on the Admin's attendance list, as the call filled it. */
export function attendWords(p: { present: boolean; minutes?: number; corrected?: boolean; locked: boolean }, fromCall: boolean): string {
  return `${p.present ? 'there' : 'not there'}${fromCall ? `, ${p.minutes ?? 0} min` : ''}${p.corrected ? ' (corrected)' : ''}${p.locked ? ' (locked: three missed)' : ''}`;
}
