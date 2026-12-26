import 'server-only';
import { env } from '@/lib/env';
import { rpc } from '@/lib/db/repo';
import { buyPolicy, policyStatus, type FetchLike, type PolicyResult } from '@/integrations/rentalcover/client';

// REQ-1451: the RentalCover policy of a paid Protection Plan, bought by itself. The database says what is due and claims it
// (public.server_cover_sweep, 7838), so a booking is sent once; every doubt ends as an Admin To do, never as a second try.

const SR = { role: 'service_role' as const };
interface Due { booking: string; number: string; from_date: string; to_date: string; ages: number[] | null; first_name: string; last_name: string; email: string;
  phone: string | null; address1: string; address2: string | null; city: string; region: string | null; postal_code: string; value_cents: number | null }
interface Sweep { buy: Due[]; check: { booking: string; reference: string; cost_cents: number | null }[] }

/** Buying is connected with the partner key and their production address: a staging policy is not real cover. */
export const connection = () => { const e = env(); return e.RENTALCOVER_API_KEY && !e.RENTALCOVER_API_BASE.includes('staging') ? { key: e.RENTALCOVER_API_KEY, base: e.RENTALCOVER_API_BASE } : null; };

const record = (booking: string, r: PolicyResult, cost: number | null, retryLater = false) => {
  if (!r.ok && retryLater) return Promise.resolve();
  return rpc('server_cover_result' as never, { p: r.ok
    ? { booking, status: r.status, reference: r.reference, policy_number: r.policyNumber, wording_url: r.wordingUrl, cost_cents: cost }
    : { booking, status: 'manual', cost_cents: cost, reason: r.unsure
      ? `The purchase may or may not have gone through (${r.error}). Look in RentalCover before buying, so it is not bought twice.`
      : `RentalCover did not sell the policy (${r.error}). Buy it by hand.` } } as never, SR);
};

async function buy(c: { key: string; base: string }, d: Due): Promise<void> {
  const who = { fromDate: d.from_date, toDate: d.to_date, customerAge: d.ages?.[0] ?? 0, firstName: d.first_name, lastName: d.last_name, email: d.email, otherAges: d.ages?.slice(1), currency: 'CAD',
    // the limit is chosen at purchase: the car's value, at most their $75,000 (also when no value is on file)
    coverAmount: Math.min(Math.ceil((d.value_cents ?? 7500000) / 100), 75000) };
  const rest = { partnerReference: d.number, address1: d.address1, address2: d.address2, city: d.city, region: d.region, postalCode: d.postal_code, phone: d.phone };
  // the database has the last word before money is spent: the switch, paid, the price, the day's limit, once a booking
  const approve = async (cost: number) => (await rpc('server_cover_approve' as never, { p: { booking: d.booking, cost_cents: cost } } as never, SR)) as unknown as string | null;
  const { result, costCents } = await buyPolicy(c.base, c.key, who, rest, approve, fetch as unknown as FetchLike);
  await record(d.booking, result, costCents);
}

export async function runCoverJob(): Promise<{ ok: boolean; bought: number; checked: number }> {
  const c = connection();
  const due = (await rpc('server_cover_sweep' as never, { p: { connected: !!c } } as never, SR)) as unknown as Sweep;
  if (!c) return { ok: true, bought: 0, checked: 0 };
  for (const d of due.buy) await buy(c, d);
  // still waiting on the insurer: asked again next tick while the answer is unreadable
  for (const k of due.check) {
    const r = await policyStatus(c.base, c.key, k.reference, fetch as unknown as FetchLike);
    await record(k.booking, r, k.cost_cents, r.ok || !r.cancelled);
  }
  return { ok: true, bought: due.buy.length, checked: due.check.length };
}
