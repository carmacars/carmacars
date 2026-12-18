import 'server-only';
import { env } from '@/lib/env';
import { rpc } from '@/lib/db/repo';
import { linkSecret } from '@/server/links';
import { stampsOf } from '@/features/loyalty/stamps';
import type { RewardsState } from '@/features/rewards/types';
import type { AdminPassFacts, IncidentPassFacts, LoyaltyFacts, OwnerPassFacts, SalesPassFacts, TrackerPassFacts } from '@/features/wallet/pkpass';
import { steps as incidentSteps } from '@/features/incident-cards/model';
import { pctBps, type StaffCommissions } from '@/features/sales/Commissions';
import { earnedThisMonth } from '@/features/owner/now';
import { money } from '@/lib/format';

// The stamp card's facts and the Apple pass web service's token (queue 240). The card is one per renter: serial
// 'loyalty-<user id>'. Both wallets read the same facts, so a stamp shows the same on Apple and Google.
export const loyaltySerial = (userId: string) => `loyalty-${userId}`;
export const userOfSerial = (serial: string) => /^loyalty-[0-9a-f-]{36}$/.test(serial) ? serial.slice(8) : null;
// REQ-780: the owner's earnings pass, serial 'owner-<user id>', refreshed after each statement change (7182)
export const ownerSerial = (userId: string) => `owner-${userId}`;
export const ownerOfSerial = (serial: string) => /^owner-[0-9a-f-]{36}$/.test(serial) ? serial.slice(6) : null;

const hex = (b: ArrayBuffer) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('');
/** The token Apple's phone sends back with every call about this card (authenticationToken in pass.json). */
export async function appleToken(serial: string): Promise<string> {
  const enc = new TextEncoder();
  const k = await crypto.subtle.importKey('raw', enc.encode(linkSecret()), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return hex(await crypto.subtle.sign('HMAC', k, enc.encode(`wallet-apple-v1:${serial}`)));
}
export async function appleAuthorized(req: Request, serial: string): Promise<boolean> {
  const want = await appleToken(serial);
  const got = (req.headers.get('authorization') ?? '').replace(/^ApplePass\s+/i, '');
  let d = want.length ^ got.length;
  for (let i = 0; i < want.length; i++) d |= want.charCodeAt(i) ^ (got.charCodeAt(i) || 0);
  return d === 0;
}
export const appleWebService = () => `${env().NEXT_PUBLIC_APP_URL.replace(/\/$/, '')}/api/wallet/apple`;

/** The renter's card now, or null when Rewards is off or the person has no Rewards yet. */
export async function loyaltyFacts(userId: string): Promise<LoyaltyFacts | null> {
  const r = await rpc('my_rewards', {}, { role: 'authenticated', userId }).then((x) => x as unknown as RewardsState).catch(() => null);
  if (!r?.enabled || !r.renter) return null;
  const trips = Number(await rpc('server_wallet_trips', { p_user: userId }, { role: 'service_role' }).catch(() => 0)) || 0;
  const st = stampsOf(trips);
  return { serial: loyaltySerial(userId), name: 'CarmaCars', tier: r.tier.name, stamps: st.onCard, of: st.of, row: st.row, points: r.balance, referralUrl: r.referral_url, site: env().NEXT_PUBLIC_APP_URL };
}

/** The owner's earnings now (REQ-780), or null when the account is not an owner's or the month cannot be worked out. */
export async function ownerPassFacts(u: { id: string; email: string }): Promise<OwnerPassFacts | null> {
  const d = await import('@/server/owner/data');
  const home = await d.ownerHome(u as never);
  if (!home) return null;
  const mtd = await d.ownerMonthToDate(u as never);
  const e = earnedThisMonth(mtd);
  if (!mtd || e.cents === null) return null;
  const month = new Date(`${mtd.month}T12:00:00Z`).toLocaleDateString('en-CA', { month: 'long', year: 'numeric', timeZone: 'UTC' });
  return { serial: ownerSerial(u.id), name: 'CarmaCars', month, earned: money(e.cents), final: e.final, asOf: new Date().toLocaleString('en-CA', { timeZone: 'America/Toronto', dateStyle: 'medium', timeStyle: 'short' }),
    cars: (mtd.vehicles ?? []).map((v) => ({ name: v.name, net: money(v.net_earnings_cents) })), site: env().NEXT_PUBLIC_APP_URL };
}

// ---------------------------------------------------------------------------------------------- REQ-1179 / REQ-1180
/** The pass kinds beyond the booking, the stamp card and the owner pass. One serial per person: '<kind>-<user id>'. */
export const PASS_KINDS = ['sales', 'admin', 'incident', 'tracker'] as const;
export type PassKind = (typeof PASS_KINDS)[number];
export const passSerial = (kind: PassKind, userId: string) => `${kind}-${userId}`;
export function passOfSerial(serial: string): { kind: PassKind; userId: string } | null {
  const m = /^(sales|admin|incident|tracker)-([0-9a-f-]{36})$/.exec(serial);
  return m ? { kind: m[1] as PassKind, userId: m[2]! } : null;
}
const asOf = () => new Date().toLocaleString('en-CA', { timeZone: 'America/Toronto', dateStyle: 'medium', timeStyle: 'short' });

/** This month's commissions of a Sales person, or null when the account has no Sales work. */
export async function salesPassFacts(userId: string): Promise<SalesPassFacts | null> {
  const { door } = await import('@/server/door');
  const r = await door<{ commissions?: StaffCommissions }>(userId, 'va_read', 'my_sales', { period: 'month', _va: 'sales' }, 'aal1').catch(() => null);
  const c = r?.commissions;
  if (!c?.month) return null;
  const m = c.month;
  return { serial: passSerial('sales', userId), month: m.label, days: m.days, targetDays: m.target_days, tier: m.scheme === 'sales_tier' ? 'Sales tier' : 'Flat', rate: pctBps(m.rate_bps),
    earned: money(c.totals.earned), toGo: m.next ? `${m.next.to_go} more days for ${pctBps(m.next.bps)}` : null, asOf: asOf(), site: env().NEXT_PUBLIC_APP_URL };
}

/** What Admin sees at a glance (server_wallet_admin_stats): counts only. */
export async function adminPassFacts(userId: string): Promise<AdminPassFacts | null> {
  const r = (await rpc('server_wallet_admin_stats', { p_user: userId }, { role: 'service_role' }).catch(() => null)) as { visitors: number; cars_out: number; due_back: number; cars_listed: number } | null;
  return r ? { serial: passSerial('admin', userId), visitors: r.visitors, carsOut: r.cars_out, dueBack: r.due_back, carsListed: r.cars_listed, asOf: asOf(), site: env().NEXT_PUBLIC_APP_URL } : null;
}

/** The generic incident card: the steps and our numbers (the same card the site prints). Never a booking, name or price. */
export async function incidentPassFacts(userId: string): Promise<IncidentPassFacts | null> {
  const d = (await rpc('server_incident_digital', { p_by: userId, p: { booking: '' } }, { role: 'service_role' }).catch(() => null)) as { company?: { trade_name: string; support_phone: string | null; roadside_phone: string | null; incident_line: string | null } } | null;
  if (!d?.company) return null;
  return { serial: passSerial('incident', userId), steps: incidentSteps({ company: d.company }), phone: d.company.support_phone, roadside: d.company.roadside_phone, site: env().NEXT_PUBLIC_APP_URL };
}

/** A tracker customer's devices (server_tracker_customer_view, REQ-1180), or null when the account has none. */
export async function trackerPassFacts(userId: string): Promise<TrackerPassFacts | null> {
  const v = (await rpc('server_tracker_customer_view', { p_user: userId }, { role: 'service_role' }).catch(() => null)) as { devices: Array<{ name: string; status: string }>; points: number | null } | null;
  if (!v?.devices?.length) return null;
  return { serial: passSerial('tracker', userId), devices: v.devices, points: v.points, asOf: asOf(), site: env().NEXT_PUBLIC_APP_URL };
}
