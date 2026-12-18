import 'server-only';
import { env } from '@/lib/env';
import { rpc } from '@/lib/db/repo';
import { linkSecret } from '@/server/links';
import { stampsOf } from '@/features/loyalty/stamps';
import type { RewardsState } from '@/features/rewards/types';
import type { LoyaltyFacts, OwnerPassFacts } from '@/features/wallet/pkpass';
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
