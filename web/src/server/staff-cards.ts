import 'server-only';
import { env } from '@/lib/env';
import { rpc } from '@/lib/db/repo';
import { door } from '@/server/door';
import { airwallexIssuingApi, fakeIssuingApi, txnForDb, type AirwallexIssuingApi } from '@/integrations/payments/airwallex-issuing';

// REQ-1129 (6760): the field staff expense cards. The database says what each card should be now (public.server_staff_cards_plan:
// frozen unless the person is clocked in on a field job, or an Admin switched it on for a time); this changes Airwallex to match
// and records the answers. Never stores a card number, a date of birth or an address: those go to Airwallex once and no further.
const SR = { role: 'service_role' as const };
const call = (fn: string, args: Record<string, unknown>) => rpc(fn as never, args as never, SR) as Promise<unknown>;

interface Planned {
  id: string; state: 'requested' | 'holder_pending' | 'issued' | 'closing'; holder_id: string | null; card_id: string | null; is_on: boolean;
  applied_limit_cents: number | null; name: string | null; email: string | null; txns_checked_at: string | null;
  want: { on: boolean; why: string; limit_cents: number };
}

let cached: AirwallexIssuingApi | null | undefined;
/** Airwallex with the account's key; the fake for local work and tests; null when no key is set in production. */
export function issuingApi(): AirwallexIssuingApi | null {
  if (cached !== undefined) return cached;
  const e = env();
  if (e.AIRWALLEX_CLIENT_ID && e.AIRWALLEX_API_KEY) cached = airwallexIssuingApi({ clientId: e.AIRWALLEX_CLIENT_ID, apiKey: e.AIRWALLEX_API_KEY, env: e.AIRWALLEX_ENV });
  else cached = e.APP_ENV === 'production' ? null : fakeIssuingApi();
  return cached;
}
/** Tests: start again with this Airwallex. */
export function setIssuingApi(a: AirwallexIssuingApi | null | undefined): void { cached = a; }

const errText = (e: unknown) => (e instanceof Error ? e.message : String(e)).slice(0, 300);
const result = (id: string, p: Record<string, unknown>) => call('server_staff_card_result', { p_id: id, p });
async function one(api: AirwallexIssuingApi, c: Planned): Promise<string> {
  if (c.state === 'holder_pending' && c.holder_id) {
    const h = await api.cardholder(c.holder_id);
    if (h.status !== 'READY') {
      if (h.status === 'PENDING') return 'holder pending';
      await result(c.id, { error: `Airwallex says the cardholder is ${h.status}: open it in the Airwallex dashboard` });
      return `holder ${h.status}`;
    }
    const card = await api.createCard({ request_id: `cc_staffcard_${c.id}`, cardholder_id: c.holder_id, created_by: 'CarmaCars Admin', nick_name: `Field: ${c.name ?? 'staff'}`.slice(0, 40), limit_cents: c.want.limit_cents });
    // frozen at once: a virtual card is ACTIVE when created
    await api.setCard(card.card_id, false, c.want.limit_cents);
    await result(c.id, { state: 'issued', card_id: card.card_id, last4: (card.card_number ?? '').replace(/\D/g, '').slice(-4) || null, is_on: false, applied_limit_cents: null });
    return 'card issued, frozen';
  }
  if (c.state === 'closing' && c.card_id) {
    await api.closeCard(c.card_id);
    await result(c.id, { state: 'closed', is_on: false });
    return 'closed';
  }
  if (c.state !== 'issued' || !c.card_id) return 'waiting';
  let note = 'unchanged';
  const limitChanged = c.want.on && c.applied_limit_cents !== c.want.limit_cents;
  if (c.want.on !== c.is_on || limitChanged) {
    await api.setCard(c.card_id, c.want.on, c.want.limit_cents);
    await result(c.id, { is_on: c.want.on, why: c.want.why, applied_limit_cents: c.want.on ? c.want.limit_cents : null });
    note = c.want.on ? `on (${c.want.why})` : 'off';
  }
  const due = !c.txns_checked_at || Date.parse(c.txns_checked_at) < Date.now() - 14 * 60_000;
  if (due) {
    const from = new Date((c.txns_checked_at ? Date.parse(c.txns_checked_at) : Date.now() - 3 * 86_400_000) - 3_600_000).toISOString();
    for (const t of await api.transactions(c.card_id, from)) await call('server_staff_card_txn', { p: txnForDb(c.card_id, t) });
    await result(c.id, { checked_txns: true });
  }
  return note;
}

/** The job: every live card to the state the database wants, and its new purchases read. One card's failure never stops the rest. */
export async function runStaffCards(api: AirwallexIssuingApi | null = issuingApi()): Promise<{ cards: Record<string, string>; off?: string }> {
  if (!api) return { cards: {}, off: 'No Airwallex key' };
  const out: Record<string, string> = {};
  for (const c of ((await call('server_staff_cards_plan', {})) as Planned[]) ?? []) {
    if (c.state === 'requested') continue;
    try { out[c.id] = await one(api, c); } catch (e) {
      out[c.id] = `error: ${errText(e)}`;
      await result(c.id, { error: errText(e) }).catch(() => undefined);
    }
  }
  return { cards: out };
}

export interface IssueInput { user: string; first_name: string; last_name: string; email: string; date_of_birth: string; line1: string; city: string; state?: string; postcode: string }
/** Admin pressed Issue a card: the database opens the card row, the person goes to Airwallex once (the date of birth and address
 *  are sent and never kept), then the job takes it on once Airwallex says the cardholder is ready. */
export async function issueStaffCard(userId: string, aal: 'aal1' | 'aal2' | null, p: IssueInput, api: AirwallexIssuingApi | null = issuingApi()): Promise<{ ok: true; id: string }> {
  if (!api) throw new Error('Airwallex is not connected on this server');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(p.date_of_birth)) throw new Error('Enter the date of birth as year-month-day');
  const row = await door<{ id: string }>(userId, 'ops_do', 'staff_card_do', { act: 'request', user: p.user }, aal);
  try {
    const h = await api.createCardholder({ email: p.email, first_name: p.first_name, last_name: p.last_name, date_of_birth: p.date_of_birth,
      address: { line1: p.line1, city: p.city, ...(p.state ? { state: p.state } : {}), postcode: p.postcode, country: 'CA' } });
    await result(row.id, { state: 'holder_pending', holder_id: h.cardholder_id });
  } catch (e) {
    await result(row.id, { error: `Airwallex refused the cardholder: ${errText(e)}` });
    throw new Error(`Airwallex refused the cardholder: ${errText(e)}`);
  }
  await runStaffCards(api).catch(() => undefined);
  return { ok: true, id: row.id };
}

export interface OwnCardInput { date_of_birth: string; line1: string; city: string; state?: string; postcode: string }
/** The person asks for their own card: they type their own date of birth and address, which go to Airwallex once and are never kept. */
export async function requestOwnStaffCard(userId: string, aal: 'aal1' | 'aal2' | null, p: OwnCardInput, api: AirwallexIssuingApi | null = issuingApi()): Promise<{ ok: true; id: string }> {
  if (!api) throw new Error('Airwallex is not connected on this server');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(p.date_of_birth)) throw new Error('Enter your date of birth as year-month-day, for example 1990-04-27');
  const me = await door<{ can_request?: boolean; name?: string; email?: string } | null>(userId, 'field_read', 'staff_card_mine', {}, aal);
  if (!me?.can_request) throw new Error('Expense cards are not switched on, or you already have one');
  const [first, ...rest] = (me.name ?? '').trim().split(/\s+/);
  if (!first || !rest.length || !me.email) throw new Error('Your name must have a first and last name in your profile first');
  const row = await door<{ id: string }>(userId, 'field_do', 'staff_card_self', {}, aal);
  try {
    const h = await api.createCardholder({ email: me.email, first_name: first, last_name: rest.join(' '), date_of_birth: p.date_of_birth,
      address: { line1: p.line1, city: p.city, ...(p.state ? { state: p.state } : {}), postcode: p.postcode, country: 'CA' } });
    await result(row.id, { state: 'holder_pending', holder_id: h.cardholder_id });
  } catch (e) {
    await result(row.id, { error: `Airwallex refused the cardholder: ${errText(e)}` });
    throw new Error(`Airwallex refused the details: ${errText(e)}`);
  }
  await runStaffCards(api).catch(() => undefined);
  return { ok: true, id: row.id };
}
