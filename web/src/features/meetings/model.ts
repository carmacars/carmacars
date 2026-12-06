// Meetings (REQ-787, migration 6040): what the database gives the pages, and the free times grouped by day for the
// pickers (the staff booking form and the owner lead's page). Toronto time throughout.
export interface MeetingPerson { user_id: string; name: string }
export interface Meeting {
  id: string; title: string; mode: 'video' | 'phone'; starts_at: string; ends_at: string; status: 'booked' | 'cancelled'; minutes: number;
  note: string; booked_by: 'staff' | 'lead'; cancel_reason: string | null; cancelled_at: string | null;
  organizer: MeetingPerson; people: MeetingPerson[]; lead: { id: string; name: string } | null; mine: boolean; can_change: boolean; join_open: boolean;
}
export interface Hours { weekday: number; from: string; to: string }
export interface MeetingsPage {
  me: string; admin: boolean; scope: 'mine' | 'all'; upcoming: Meeting[]; past: Meeting[]; people: Array<MeetingPerson & { admin: boolean }>;
  hours: Hours[]; minutes: number; days_ahead: number; in_site: boolean;
}
export const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'] as const;
export const LENGTHS = [15, 30, 45, 60, 90] as const;

const TZ = 'America/Toronto';
const dayKey = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' });
const dayLabel = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, weekday: 'long', month: 'long', day: 'numeric' });
const timeLabel = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, hour: 'numeric', minute: '2-digit' });

/** "2:30 p.m." style is the browser's; the site writes "2:30 pm" (style guide: no periods). */
export const clock = (iso: string): string => timeLabel.format(new Date(iso)).replace(/\s?a\.m\./i, ' am').replace(/\s?p\.m\./i, ' pm');
export const dayOf = (iso: string): string => dayLabel.format(new Date(iso));
/** "Tuesday, December 8, 2:00 pm to 2:30 pm" */
export const span = (from: string, to: string): string => `${dayOf(from)}, ${clock(from)} to ${clock(to)}`;

/** Free start times (ISO, sorted) grouped by their Toronto day, in order. */
export function groupSlots(slots: string[]): Array<{ key: string; label: string; times: Array<{ iso: string; label: string }> }> {
  const out: Array<{ key: string; label: string; times: Array<{ iso: string; label: string }> }> = [];
  for (const iso of [...slots].sort()) {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) continue;
    const key = dayKey.format(d);
    let g = out[out.length - 1];
    if (!g || g.key !== key) { g = { key, label: dayLabel.format(d), times: [] }; out.push(g); }
    g.times.push({ iso: d.toISOString(), label: clock(iso) });
  }
  return out;
}

/** The weekly hours as a person types them: one optional block a day. Empty days have no hours. */
export function hoursRows(h: Hours[]): Array<{ weekday: number; on: boolean; from: string; to: string }> {
  return WEEKDAYS.map((_, i) => {
    const b = h.find((x) => x.weekday === i + 1);
    return { weekday: i + 1, on: !!b, from: b?.from ?? '09:00', to: b?.to ?? '17:00' };
  });
}

// A second or later block on the same day (set before this form showed one block a day) is kept as it is on save.
export function extraBlocks(h: Hours[]): Hours[] {
  return h.filter((b, i) => h.findIndex((x) => x.weekday === b.weekday) !== i);
}
