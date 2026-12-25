import { needWords } from '../handover/due.ts';
import { money, type Car, type Pay, type Renter } from './model.ts';

// Bookings > Going out today (REQ-1361, app.going_out_today of 7559): the shape, the groups and the words. Pure: the page,
// the app and the unit test share it.
export interface TodayRow {
  booking_id: string; number: string; status: string; gone: boolean; late: boolean; at: string; gone_at: string | null; return_at: string;
  car: Car; renter: Renter | null; pickup_kind: string; place: string | null; job_id: string | null; assigned: string | null; needs: string[]; pay?: Omit<Pay, 'schedule'> | null;
}
export interface Today { at: string; today: string; scope: 'full' | 'field' | 'sales'; rows: TodayRow[] }
export type TodayGroup = 'Late' | 'Not ready' | 'Ready' | 'Gone';

/** Late first, then what is not ready, then ready, then gone; the database's order (by time) inside each. Empty groups are left out. */
export function todayGroups(rows: readonly TodayRow[]): Array<[TodayGroup, TodayRow[]]> {
  const of = (r: TodayRow): TodayGroup => (r.gone ? 'Gone' : r.late ? 'Late' : r.needs.length ? 'Not ready' : 'Ready');
  return (['Late', 'Not ready', 'Ready', 'Gone'] as const).map((g): [TodayGroup, TodayRow[]] => [g, rows.filter((r) => of(r) === g)]).filter(([, x]) => x.length > 0);
}

const WORDS: Record<string, string> = { request: 'Request: no offer sent', offer: 'Offer not accepted yet', payment: 'Not paid', id_review: 'ID waiting for review', office: 'Waiting on the office' };
const WAITS = new Set(['request', 'offer', 'id_review', 'office']);
/** What the car still needs, in words. "Nobody assigned" is said beside the time, so it is not said twice. */
export const todayNeeds = (r: Pick<TodayRow, 'needs' | 'pay'>): Array<{ word: string; tone: 'amber' | 'red' }> => r.needs.filter((n) => n !== 'nobody').map((n) => ({
  word: n === 'payment' && r.pay?.next ? `${money(r.pay.next.cents)} not paid` : WORDS[n] ?? needWords({ needs: [n] })[0]!, tone: WAITS.has(n) ? 'amber' : 'red' }));

/** Overdue payments (REQ-1362, app.overdue_payments). */
export interface OverdueRow { booking_id: string; number: string; status: string; return_at: string; car: Car; renter: Renter | null; pay: Omit<Pay, 'schedule'>; later_cents: number; due_cents: number }
/** The day the money was due: the oldest payment missed, or the return for charges added after it. */
export const overdueSince = (r: OverdueRow): string => (r.pay.state === 'overdue' && r.pay.next ? r.pay.next.due_at : r.return_at);
