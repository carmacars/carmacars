// REQ-1314: the money after the pickup, in plain words: where the deposit is, what a later charge is, the refund, the
// payments of a long rental. The facts are the database's (server_renter_after_trip, 7612); this only picks the words.
// Pure: trip-model.test.ts covers it.

export interface AfterTrip {
  deposit: {
    required_cents: number; waived: boolean; pay_method: string | null; days: number | null; car_checked: boolean | null; tolls_checked: boolean | null;
    taken: null | {
      status: 'held' | 'captured' | 'settled' | 'carried_forward'; amount_cents: number; method: 'card_hold' | 'charged' | 'offline' | 'carried_over'; paid_method: string | null; card: string | null;
      kept_cents: number; released_cents: number; released_at: string | null; held_back_cents: number; held_back_until: string | null;
      sending: boolean; lapsed: boolean; due_on: string | null;
    };
  };
  charges: Array<{ id: string; type: string; label: string; cents: number; on: string; from_deposit_cents: number; paid: boolean }>;
  refunds: Array<{ id: string; cents: number; status: string; due_by: string | null; paid_at: string | null; method: string | null }>;
  plan: null | { every: 'weekly' | 'biweekly' | 'monthly'; /** of the rental itself: extensions, add-ons and later charges are not in it */ paid_cents: number; open_cents: number; /** due by now, not the whole balance */ due_cents: number; rows: Array<{ seq: number; due_at: string; cents: number; paid: boolean }> };
}

const TZ = 'America/Toronto';
const dollars = (c: number) => `$${(c / 100).toLocaleString('en-CA', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
/** "Tue, Jan 5": a calendar date stays that date; an instant is read in Toronto. */
export function dayWords(v: string): string {
  const only = /^\d{4}-\d{2}-\d{2}$/.test(v);
  return new Intl.DateTimeFormat('en-CA', { timeZone: only ? 'UTC' : TZ, weekday: 'short', month: 'short', day: 'numeric' }).format(new Date(only ? `${v}T12:00:00Z` : v)).replace(/\./g, '');
}
const today = (now: number) => new Intl.DateTimeFormat('sv-SE', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(now));

export type DepositState = 'waived' | 'to_come' | 'held' | 'checking' | 'late' | 'held_back' | 'sending' | 'returned' | 'kept' | 'moved';
export interface DepositStep { label: string; done: boolean }
export interface DepositView {
  state: DepositState; amount_cents: number;
  /** the card's heading, its sentence, and the short words of the trip's tile */
  title: string; text: string; tile: string;
  /** what was kept and why it is still held, one line each */
  notes: string[]; steps: DepositStep[];
  /** the renter may have to tell us where an e-Transfer goes */
  askEmail: boolean;
}

/** Where the renter's deposit is now; null when the booking has none to speak of. */
export function depositView(d: AfterTrip['deposit'] | null | undefined, status: string, now = Date.now()): DepositView | null {
  if (!d) return null;
  const t = d.taken;
  const over = ['returned', 'closed', 'cancelled'].includes(status);
  const none = { notes: [] as string[], steps: [] as DepositStep[], askEmail: false };
  const within = d.days ? ` within ${d.days} business days after the return` : ' after the return';
  if (!t) {
    if (over) return null;
    if (d.waived) return { state: 'waived', amount_cents: 0, title: 'No deposit', text: 'We waived the deposit on this booking.', tile: 'waived', ...none };
    if (!(d.required_cents > 0)) return null;
    const how = d.pay_method === 'cash' ? 'cash at pickup' : d.pay_method === 'e_transfer' ? 'e-Transfer before pickup' : 'a hold on your card on the day of pickup';
    // the car is out: the pickup day is behind us
    if (status === 'on_rent') return { state: 'to_come', amount_cents: d.required_cents, title: `${dollars(d.required_cents)} not taken yet`, tile: 'not taken yet',
      text: `${d.pay_method === 'cash' ? 'Still to be paid in cash' : d.pay_method === 'e_transfer' ? 'Still to be sent by e-Transfer' : 'Still to be placed as a hold on your card'}. You get it back${within}, less anything owed.`, ...none };
    return { state: 'to_come', amount_cents: d.required_cents, title: `${dollars(d.required_cents)} to come`, tile: how,
      text: `Not taken yet: ${how}. You get it back${within}, less anything owed.`, ...none };
  }
  const how = t.method === 'offline' ? (t.paid_method === 'cash' ? 'paid in cash' : 'paid by e-Transfer')
    : t.method === 'carried_over' ? 'moved from your last rental' : `${t.method === 'card_hold' ? 'held' : 'charged'} on ${t.card ? `your ${t.card}` : 'your card'}`;
  const back = t.method === 'offline' ? (t.paid_method === 'cash' ? 'in cash or by e-Transfer' : 'by e-Transfer') : t.card ? `to your ${t.card}` : 'to your card';
  const left = Math.max(0, t.amount_cents - t.kept_cents - t.released_cents);
  const kept = t.kept_cents > 0 ? [`${dollars(t.kept_cents)} paid charges on this rental, listed under Charges after your trip.`] : [];
  // part of it is back already and the rest is still with us
  if (t.released_cents > 0 && left > 0) kept.unshift(`${dollars(t.released_cents)} was sent back ${back}${t.released_at ? ` on ${dayWords(t.released_at)}` : ''}.`);
  const askEmail = t.method === 'offline' && left > 0 && over;
  const base = { amount_cents: t.amount_cents, notes: kept, steps: [] as DepositStep[], askEmail };
  const bankNote = t.method === 'offline' ? '' : ' Your bank can take a few business days to show it.';

  if (t.status === 'carried_forward') return { ...base, state: 'moved', title: `${dollars(left)} moved to your next rental`, text: 'Your deposit went to your next booking with us. Nothing to do.', tile: 'moved to your next rental', askEmail: false };
  if (t.sending) return { ...base, state: 'sending', title: 'On its way back', text: `We are sending your deposit back ${back}.${bankNote}`, tile: 'on its way back', askEmail: false };
  if (t.released_cents > 0 && left === 0) return { ...base, state: 'returned', title: `${dollars(t.released_cents)} given back`, tile: 'given back', askEmail: false,
    text: `Sent ${back}${t.released_at ? ` on ${dayWords(t.released_at)}` : ''}.${bankNote}` };
  if (left === 0) return { ...base, state: 'kept', title: 'Used for your charges', text: 'The whole deposit paid charges on this rental.', tile: 'used for your charges', askEmail: false };
  if (t.held_back_cents > 0) return { ...base, state: 'held_back', title: `${dollars(t.held_back_cents)} still held`, tile: 'part still held',
    text: `We are waiting for a toll, ticket or damage bill from your trip${t.held_back_until ? `. What is left comes back by ${dayWords(t.held_back_until)}` : ''}.` };
  if (!over) return { ...base, state: 'held', title: `${dollars(left)} held`, text: `It is ${how}. You get it back${within}, less anything owed.`, tile: how };

  const steps: DepositStep[] = status === 'cancelled' ? [] : [{ label: 'Car is back', done: true }, { label: 'Car checked', done: !!d.car_checked },
    { label: 'Tolls and tickets checked', done: !!d.tolls_checked }, { label: 'Deposit sent back', done: false }];
  if (t.lapsed && t.method === 'card_hold') return { ...base, steps: [], state: 'returned', title: 'No longer held on your card', text: `The hold ended at your bank.${bankNote}`, tile: 'hold ended' };
  if (t.due_on && today(now) > t.due_on) return { ...base, steps, state: 'late', title: 'Later than we said', tile: 'being checked',
    text: `Your ${dollars(left)} was due back by ${dayWords(t.due_on)}. Ask us here and we will tell you what it is waiting for.` };
  return { ...base, steps, state: 'checking', tile: 'being checked', title: t.due_on ? `${dollars(left)} back by ${dayWords(t.due_on)}` : `${dollars(left)} to give back`,
    text: `We send it back ${back}, less anything owed.${steps.length ? ' We check the car, then tolls and tickets.' : ''}` };
}

/** The price details' sentence about the deposit; null keeps nothing under the price. */
export function depositPriceNote(v: DepositView | null): string | null {
  if (!v || v.state === 'waived') return null;
  // REQ-1430: the deposit card is hidden before pickup, so this line also says when the money comes back
  const back = v.text.includes('You get it back') ? ` ${v.text.slice(v.text.indexOf('You get it back'))}` : '';
  return v.state === 'to_come' ? `The refundable deposit is separate: ${dollars(v.amount_cents)}, ${v.tile}.${back}` : `The refundable deposit of ${dollars(v.amount_cents)} is separate: ${v.tile}.`;
}

/** Why a charge was added, for the ones renters ask about most; null when its own name says it. */
export function chargeWhy(type: string): string | null {
  switch (type) {
    case 'toll_amount': return 'A toll road used during your trip';
    case 'toll_admin_fee': return 'For handling the toll bill';
    case 'ticket_amount': return 'A ticket, fine or tow from your trip';
    case 'ticket_admin_fee': return 'For handling the ticket';
    case 'mileage_overage': return 'Kilometres over what your booking includes';
    case 'late_return_fee': case 'late_return_extra_days': return 'The car came back after the return time';
    case 'fuel': case 'recharging': case 'fuel_service_fee': return 'The car came back with less than at pickup';
    case 'cleaning': case 'cleaning_heavy': case 'pet_cleaning': case 'smoking': return 'Cleaning after the return';
    case 'damage_at_cost': case 'deductible': return 'Damage found after the return';
    case 'invoice': return 'The invoice we sent you for this rental';
    default: return null;
  }
}
/** How a charge was paid, or that it is open. */
export function chargePaid(c: AfterTrip['charges'][number]): string {
  if (c.from_deposit_cents >= c.cents) return 'Paid from your deposit';
  if (c.from_deposit_cents > 0) return `${dollars(c.from_deposit_cents)} from your deposit, ${c.paid ? 'the rest paid' : `${dollars(c.cents - c.from_deposit_cents)} open`}`;
  return c.paid ? 'Paid' : 'Open';
}

/** How an open charge is collected (settle_deposit, then server_balance_next): the deposit only while we still hold some of it. */
export function openChargesNote(d: DepositView | null | undefined): string {
  return d && ['held', 'checking', 'late', 'held_back'].includes(d.state)
    ? 'Open charges come off your deposit first. We charge the rest to your card on file, or send you a secure link to pay it.'
    : 'We charge open charges to your card on file, or send you a secure link to pay them.';
}

/** One refund in words: "On its way, by Tue, Jan 5", "Sent Mon, Jan 4". */
export function refundWords(r: AfterTrip['refunds'][number]): string {
  const how = r.method === 'e_transfer' ? ' by e-Transfer' : r.method === 'cash' ? '' : r.method === 'card' ? ' to your card' : '';
  if (r.status === 'paid') return `Sent${how}${r.paid_at ? ` on ${dayWords(r.paid_at)}` : ''}`;
  // the bank refused it, or an Admin has not approved it yet: neither is on its way
  if (r.status === 'failed') return `Delayed: the refund${how} did not go through and we are fixing it`;
  if (r.status === 'pending_approval') return `Being approved${r.due_by ? `, due by ${dayWords(r.due_by)}` : ''}`;
  return `On its way${how}${r.due_by ? `, by ${dayWords(r.due_by)}` : ''}`;
}

/** What the renter is asked for now: on a payment plan the part due by now, never the whole rental. */
export const askNow = (openCents: number, plan: AfterTrip['plan']) => (plan ? Math.min(openCents, plan.due_cents) : openCents);
/** A rental added with a payment link (link_due) asks for its whole price; on a payment plan the part due (askNow) is asked
 *  for instead, once, by the balance. What is left of Sign and pay is the signature, with no amount, and the to-do list has no
 *  payment of its own (its button went to Sign and pay). */
export function onPlan<T extends { link_due?: boolean; sign_pay?: unknown; still_needed?: unknown }>(b: T, plan: AfterTrip['plan']): T {
  if (!plan || !b.link_due) return b;
  const s = b.sign_pay as { step?: string } | null | undefined;
  const need = b.still_needed as { items?: Array<{ key?: string }> } | null | undefined;
  const still_needed = Array.isArray(need?.items) ? { ...need, items: need.items.filter((i) => i.key !== 'payment') } : need;
  return { ...b, link_due: false, still_needed, sign_pay: s ? { ...s, pay_after: false, due_cents: 0, step: s.step === 'pay' ? 'none' : s.step } : s };
}

export const PLAN_EVERY = { weekly: 'every week', biweekly: 'every 2 weeks', monthly: 'every month' } as const;
/** The payments of a long rental, one row each; the first open one is the next, or late. */
export function planRows(p: AfterTrip['plan'], now = Date.now()): Array<{ seq: number; cents: number; label: string; state: 'paid' | 'late' | 'next' | 'later' }> {
  let next = false;
  return (p?.rows ?? []).map((r) => {
    const late = !r.paid && Date.parse(r.due_at) < now;
    const state = r.paid ? 'paid' as const : late ? 'late' as const : next ? 'later' as const : 'next' as const;
    if (state === 'next') next = true;
    return { seq: r.seq, cents: r.cents, label: dayWords(r.due_at), state };
  });
}

/** The pickup or return is close enough to say "I am here": from 2 hours before, until the car changes hands. */
export function hereNow(b: { status: string; pickup_at: string; return_at: string; handed_over_at?: string | null }, now = Date.now()): 'pickup' | 'return' | null {
  const H2 = 2 * 3600e3;
  if (b.status === 'confirmed' && !b.handed_over_at) return now >= Date.parse(b.pickup_at) - H2 && now < Date.parse(b.pickup_at) + 6 * 3600e3 ? 'pickup' : now >= Date.parse(b.return_at) - H2 ? 'return' : null;
  return b.status === 'on_rent' && now >= Date.parse(b.return_at) - H2 ? 'return' : null;
}
