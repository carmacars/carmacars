import 'server-only';
import type { ReactNode } from 'react';
import { label } from '@/features/admin/ui';
import type { CarPic, PhonePill } from '@/features/phone/Phone';
import type { WorkRow } from '@/features/phone/Work';
import { bookingCards } from '@/server/bookings-now';
import { carPics } from '@/server/car-pics';
import { money } from '@/lib/format';
import { when } from '@/features/agreement/model';
import { KIND_LABEL, METHOD_LABEL, PURPOSE_LABEL, cardLabel, friendly } from './ledger';

// REQ-1323: the money lists as the app's rows (Admin and staff alike): the car of the booking, what the money is for, the
// amount at the right and its one state. The website keeps its tables.
type R = Record<string, unknown>;
export interface Face { car: string; pic: CarPic | null }
/** The car of each booking a list names, by booking id. The cards are read as the person, so only what they may see. */
export async function faces(userId: string, rows: ReadonlyArray<R>, who?: Parameters<typeof bookingCards>[2]): Promise<Record<string, Face>> {
  const ids = [...new Set(rows.map((r) => r.booking_id).filter((x): x is string => typeof x === 'string'))];
  if (!ids.length) return {};
  const cards = await bookingCards(userId, ids, who).catch(() => ({}) as Awaited<ReturnType<typeof bookingCards>>);
  const pics = await carPics(Object.values(cards).map((c) => c.car), 'id');
  return Object.fromEntries(Object.entries(cards).map(([k, c]) => [k, { car: c.car.name, pic: pics[c.car.id] ?? null }]));
}
const TONE: Record<string, PhonePill['tone']> = { failed: 'red', denied: 'red', overdue: 'red', succeeded: 'ok', paid: 'ok', held: 'ok', released: 'ok', approved: 'ok', accepted: 'ok', settlement_received: 'ok', distributed: 'ok', pending: 'warn', authorized: 'warn', draft: 'warn', sent: 'warn', part_paid: 'warn', partly_paid: 'warn', pending_approval: 'warn', due: 'warn', open: 'warn', submitted: 'warn', in_repair: 'warn', assessing: 'warn' };
/** A state as the app's pill, in the website's words. */
export const statePill = (s: unknown, words?: string): PhonePill => { const w = words ?? label(s); return { label: w.charAt(0).toUpperCase() + w.slice(1), tone: TONE[String(s)] ?? 'grey' }; };
const $ = (c: unknown) => money(Number(c ?? 0), { cents: true });
const day = (x: unknown) => (typeof x === 'string' && x ? when(x.length === 10 ? `${x}T12:00:00Z` : x, false) : '');
const time = (x: unknown) => (typeof x === 'string' && x ? when(x) : '');
const cap = (x: string) => x.charAt(0).toUpperCase() + x.slice(1);
type Of = { face: Record<string, Face>; href: (n: string) => string; act?: (r: R) => ReactNode };
const top = (r: R, o: Of): Pick<WorkRow, 'id' | 'title' | 'pic' | 'href' | 'icon' | 'act'> => {
  const f = o.face[String(r.booking_id)], n = r.booking_number ? String(r.booking_number) : null;
  return { id: String(r.id), title: f?.car ?? n ?? String(r.owner_name ?? 'Payment'), ...(f ? { pic: f.pic } : {}), icon: 'wallet', href: n ? o.href(n) : null, act: o.act?.(r) ?? undefined };
};

export const depositRows = (rows: R[], o: Of): WorkRow[] => rows.map((r) => ({ ...top(r, o), sub: [r.booking_number, cap(friendly(METHOD_LABEL, r.paid_method ?? r.method))].filter(Boolean).join(' \u00b7 '), right: $(r.amount_cents),
  pills: [statePill(r.status), ...(r.hold_expires_at ? [{ label: `Hold expires ${time(r.hold_expires_at)}` }] : []), ...(Number(r.applied_cents) ? [{ label: `${$(r.applied_cents)} applied` }] : []), ...(Number(r.held_back_cents) ? [{ label: `${$(r.held_back_cents)} held back${r.held_back_until ? ` until ${day(r.held_back_until)}` : ''}`, tone: 'warn' as const }] : []),
    ...(r.release_due_on ? [{ label: `Release due ${day(r.release_due_on)}`, tone: 'warn' as const }] : []), ...(Number(r.released_cents) ? [{ label: `${$(r.released_cents)} released` }] : [])] }));

export const paymentRows = (rows: R[], o: Of): WorkRow[] => rows.map((r) => ({ ...top(r, o), sub: [r.booking_number, cap(friendly(PURPOSE_LABEL, r.purpose))].filter(Boolean).join(' \u00b7 '), right: `${r.kind === 'refund' ? '-' : ''}${$(r.amount_cents)}`,
  note: [time(r.created_at), cap(friendly(METHOD_LABEL, r.method)), cardLabel(r.card_brand, r.card_last4)].filter(Boolean).join(', '),
  pills: [statePill(r.status), ...(r.kind && r.kind !== 'charge' ? [{ label: cap(friendly(KIND_LABEL, r.kind)) }] : []), ...(Number(r.decline_count) ? [{ label: `${String(r.decline_count)} declines`, tone: 'red' as const }] : []), ...(r.next_retry_at ? [{ label: `Next try ${time(r.next_retry_at)}` }] : []), ...(r.dispute_status && r.dispute_status !== 'none' ? [{ label: `Dispute ${label(r.dispute_status)}`, tone: 'red' as const }] : [])] }));

export const refundRows = (rows: R[], o: Of & { why: Record<string, string> }): WorkRow[] => rows.map((r) => ({ ...top(r, o), sub: [r.booking_number, friendly(o.why, r.reason)].filter(Boolean).join(' \u00b7 '), right: $(r.amount_cents), rightSub: r.refund_bps !== null && r.refund_bps !== undefined ? `${Number(r.refund_bps) / 100}%` : null,
  note: [`Asked ${day(r.created_at)}`, r.paid_at ? `paid ${day(r.paid_at)}` : r.due_by ? `due by ${day(r.due_by)}` : '', r.note].filter(Boolean).join(', '), pills: [statePill(r.status, r.status === 'pending_approval' ? 'Waiting for approval' : undefined)] }));

export const disputeRows = (rows: R[], o: Of): WorkRow[] => rows.map((r) => ({ ...top(r, o), icon: 'alert', urgent: !r.evidence_submitted_at, sub: [r.booking_number, label(r.reason)].filter(Boolean).join(' \u00b7 '), right: $(r.amount_cents), note: `Opened ${day(r.opened_at)}`,
  pills: [statePill(r.status), r.evidence_submitted_at ? { label: `Evidence sent ${day(r.evidence_submitted_at)}`, tone: 'ok' as const } : { label: `Evidence due ${time(r.evidence_due_at)}`, tone: 'red' as const }] }));
