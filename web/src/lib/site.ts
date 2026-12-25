import 'server-only';
import { hasAddress } from './car-address';
import { withStudio, type StudioCover } from './studio-covers';
import type { SiteCutout } from './slot-cars';
import { moverUrl, moversOf, type PullMover } from './movers';
import { publicEnv } from './public-env';
import { deliveryArea, deliveryFrom } from './delivery';
export { deliveryArea, deliveryFrom } from './delivery';
import { cache } from 'react';
import { rpc } from '@/lib/db/repo';
import { env } from '@/lib/env';
import type { CarRow, ContentBlock, CookieWording, FaqItem, SiteFacts, SiteSettings, SlotPhoto } from '@/lib/types';
import { hours, list, money, ordinal, pct, plural } from '@/lib/format';
import { debitFeeWords, payTokens } from './pay-words';

// Everything a public page prints that an admin can change: site settings (0022, 0025), policy
// numbers and fees (0027 site_facts), editable copy (site_content_blocks) and the fleet. Read once
// per render with the anonymous role, exactly what a visitor's browser could read.

export const getSettings = cache(async () => (await rpc('site_settings_public', {})) as unknown as SiteSettings);
export const getFacts = cache(async () => (await rpc('site_facts', {})) as unknown as SiteFacts);
export const getBlocks = cache(async () => (await rpc('site_content', {})) as unknown as ContentBlock[]);
// a car without an address is left out (0310: the database gives every published car one; this keeps the site's links
// whole even if one slips through): the home page, Cars, Delivery, Requirements and the class pages all link /cars/<slug>
/** r48 (3040): the studio covers of real cars that passed the check (lib/studio-covers.ts), read once when a page is built;
 *  none when the read fails (the sample photos then stay). */
/** r48 O (3080): the cutouts of real cars (side profiles) for the decorative sections and the home hero; a failed read
 *  keeps the section photos. */
// REQ-1039 (Dec 12, the parade shows every car with a cutout): every side profile (up to 400, 6660 site_cutouts), and
// 24 front three-quarters for the sections that fit that angle
export const getCutouts = cache(async () => {
  // both angles (the side profile, the front three-quarter): the section picks the one that fits its sample car (slot-cars.ts)
  const read = async (shot: string, n: number) => ((await rpc('site_cutouts', { p_shot: shot, p_limit: n }).catch(() => [])) ?? []) as unknown as SiteCutout[];
  const [side, front] = await Promise.all([read('left', 400), read('front_left', 400)]);
  return [...side, ...front];
});
/** REQ-845: one real car's side cutout, the mover of the branded pull to refresh (website and app; the art of the drive-off). */
export type { PullMover } from './movers';
/** REQ-1002 (Dec 12: "make sure that the car is changed each time"): every side cutout, a different one on each pull. REQ-1160: no
 *  cap of 24 (the home parade already takes every car with a cutout), and the front angle reads every car too. */
export const getMovers = cache(async (): Promise<PullMover[]> => moversOf(await getCutouts().catch(() => []), (p) => moverUrl(p, publicEnv.appUrl, photoUrl)));
export const getMover = cache(async (): Promise<PullMover | null> => (await getMovers())[0] ?? null);
export const getStudioCovers = cache(async () => ((await rpc('site_studio_covers', { p_limit: 24 }).catch(() => [])) ?? []) as unknown as StudioCover[]);
/** The fleet; a card whose photo is a sample photo carries real cars' studio covers to show in turn (`studio`). */
export const getFleet = cache(async () => {
  const [raw, covers] = await Promise.all([rpc('fleet', { p_filters: {} }), getStudioCovers()]);
  return withStudio(((raw ?? []) as unknown as CarRow[]).filter(hasAddress), covers);
});
/** 0523: the store app's links (Program settings app_store_url, play_store_url); both null until the apps are live. */
export type AppLinks = { ios: string | null; android: string | null };
export const appLinks = cache(async (): Promise<AppLinks> => {
  try { const r = (await rpc('app_links', {})) as unknown as AppLinks | null; return { ios: r?.ios ?? null, android: r?.android ?? null }; } catch { return { ios: null, android: null }; }
});
export const getClasses = cache(async () => (await rpc('vehicle_classes', {})) as unknown as { code: string; label: string }[]);

export async function block(key: string): Promise<ContentBlock | undefined> {
  return (await getBlocks()).find((b) => b.key === key);
}
export async function faqItems(key: string): Promise<FaqItem[]> {
  return ((await block(key))?.data.items as FaqItem[] | undefined) ?? [];
}
export async function listItems<T>(key: string): Promise<T[]> {
  return ((await block(key))?.data.items as T[] | undefined) ?? [];
}
export async function slotPhoto(key: string): Promise<SlotPhoto | null> {
  return ((await block(`photo.${key}`))?.data as unknown as SlotPhoto | undefined) ?? null;
}
// The site frame (root layout) reads only the small "global" page of content blocks, not every block: it runs on
// every page, portal pages included, and each server-rendered request has 10 ms of CPU on the Workers Free plan.
const getGlobalBlocks = cache(async () => (await rpc('site_content', { p_page: 'global' })) as unknown as ContentBlock[]);
export async function cookieWording(): Promise<CookieWording | null> {
  return ((await getGlobalBlocks()).find((b) => b.key === 'cookies.banner')?.data as unknown as CookieWording | undefined) ?? null;
}
/** "We reply within 2 hours", from site settings (the {{reply}} token, without loading every token). */
export const replyText = (s: SiteSettings) => (s.reply_wording ? `We reply ${s.reply_wording}` : '');

import { photoUrl } from '@/lib/photo';
export { photoUrl };
export const siteUrl = () => env().NEXT_PUBLIC_APP_URL.replace(/\/$/, '');

export type Tokens = Record<string, string>;

/** The {{token}} values for copy, built from the database. A token that is missing throws. */
export const getTokens = cache(async (): Promise<Tokens> => makeTokens(await getFleet()));
/** The tokens without reading the fleet (the place pages, 0095: the fleet read is the slowest call of a page); the
 *  fleet's own tokens (minDaily, delMin, overMin ...) are empty. */
export const getTokensLite = cache(async (): Promise<Tokens> => makeTokens([]));

async function makeTokens(fleet: CarRow[]): Promise<Tokens> {
  const [s, f] = await Promise.all([getSettings(), getFacts()]);
  const extra = ((await block('policy.extra'))?.data ?? {}) as { accident_call_hours?: number; owner_reply?: string };
  const carma = (await block('brand.carma_line'))?.body ?? '';
  const fee = (code: string) => f.fees[code];
  const amt = (code: string) => money(fee(code)?.amount_cents ?? null);
  const bands = [...f.young_driver_bands].sort((a, b) => a.from_age - b.from_age);
  const [bandA, bandB] = bands;
  const fullAge = (bands[bands.length - 1]?.to_age ?? 25) + 1;
  const ydA = bandA ? amt(bandA.code) : ''; const ydB = bandB ? amt(bandB.code) : '';
  const dels = fleet.map((c) => deliveryFrom(c.delivery_fee_cents, f.delivery_min_cents)); const overs = fleet.map((c) => c.overage_cents_per_km); const dailies = fleet.map((c) => c.daily_rate_cents);
  const c = f.cancellation;
  const lic = [...f.accepted_licence_classes].sort((a, b) => b.length - a.length || a.localeCompare(b));
  const late = fee('late_return_fee');
  return {
    brand: s.brand_name, tagline: s.tagline ?? '', carma, city: s.city, region: s.region, serviceArea: s.service_area, deliveryArea: deliveryArea(s),
    email: s.public_email ?? '', reply: replyText(s), replyShort: s.reply_wording ?? '',
    hours: s.opening_hours_text ?? '', phone: s.phone_display ?? '', roadside: s.roadside_phone_display ?? '',
    hst: pct(f.hst_bps), maxDays: String(f.max_rental_days), maxDaysLess1: '29', monthDays: '30',
    weekFrom: String(f.weekly_from_days), weekFromLess1: String(f.weekly_from_days - 1),
    minAge: String(f.min_renter_age), fullAge: String(fullAge),
    youngA: bandA ? `${bandA.from_age} to ${bandA.to_age}` : '', youngB: bandB ? `${bandB.from_age} to ${bandB.to_age}` : '',
    licence: list(lic), depTiers: list(f.deposit_tiers_cents.map((x) => money(x))),
    depMin: money(Math.min(...f.deposit_tiers_cents)), depMax: money(Math.max(...f.deposit_tiers_cents)), kmChoices: list(f.km_choices.map(String)),
    depLead: hours(f.take_deposit_lead_minutes), ...payTokens(f), holdDays: String(f.deposit_hold_max_days),
    releaseDays: plural(f.deposit_release_business_days, 'business day'), holdbackDays: plural(f.deposit_holdback_days, 'day'),
    refundDays: plural(f.refund_business_days, 'business day'), notice: hours(f.booking_min_notice_minutes), turnaround: hours(f.turnaround_buffer_minutes),
    ydA, ydB, addDrvPct: pct(fee('additional_driver')?.percent_bps ?? 0),
    winter: amt('winter_tire'), winterCap: money(fee('winter_tire')?.cap_cents ?? null), baby: amt('baby_seat'), babyCap: money(fee('baby_seat')?.cap_cents ?? null),
    nonRef: pct(f.non_refundable_discount_bps), delMin: dels.length ? money(Math.min(...dels)) : '', delMax: dels.length ? money(Math.max(...dels)) : '',
    airports: list(f.airports.map((a) => a.name), 'and'), deductible: money(f.deductible_cents),
    adminClaim: amt('admin_fee_claim'), adminOther: amt('admin_fee_other'),
    overMin: overs.length ? money(Math.min(...overs), { cents: true }) : '', overMax: overs.length ? money(Math.max(...overs), { cents: true }) : '',
    grace: plural(late?.grace_minutes ?? 0, 'minute'), graceShort: `${late?.grace_minutes ?? 0} minute`, lateHr: lateHourly(f, amt('late_return_fee')),
    extDisc: pct(f.extension_discount_bps ?? 0), extShortDisc: pct(f.extension_short_discount_bps ?? 1000),
    fuelPct: pct(fee('fuel')?.percent_bps ?? 0), fuelFee: amt('fuel_service_fee'), evPer: amt('recharging'),
    clean: amt('cleaning'), cleanHeavy: amt('cleaning_heavy'), pet: amt('pet_cleaning'), smoke: amt('smoking'), keyFee: amt('lost_key_fee'),
    tollFee: amt('toll_admin_fee'), ticketFee: amt('ticket_admin_fee'), declined: amt('declined_payment'),
    c1: pct(c.grace_bps), c2: pct(c.early_bps), c3: pct(c.mid_bps), cGrace: String(c.grace_hours), cEarly: String(c.early_hours), cLate: String(c.late_hours),
    offerHours: String(f.offer_expiry_hours), verifyHours: String(f.verification_due_hours_before_pickup),
    callHours: String(extra.accident_call_hours ?? ''), reportHours: String(f.incident_report_hours), hiddenHours: String(f.damage_late_report_hours),
    payoutDay: ordinal(f.payout_day), billDay: ordinal(f.billing_day), noticeDays: String(f.notice_period_days), exitNotice: exitNoticeText(f.exit_notice_months), referralPct: pct(f.kickback_bps),
    // r35 UX (1108): add-ons not returned (the FAQ, Payment and deposit)
    unretCharger: money(f.unreturned?.ev_charger_cents ?? 15000), unretMount: money(f.unreturned?.phone_mount_cents ?? 7500), unretSeat: money(f.unreturned?.child_seat_cents ?? 45000),
    unretBooster: money(f.unreturned?.booster_seat_cents ?? 20000), unretTimes: String(Number(f.unreturned?.other_times ?? 3)), unretMin: money(f.unreturned?.other_min_cents ?? 10000),
    ownerReply: extra.owner_reply ?? '', listDays: s.listing_time_promise ?? '', minDaily: dailies.length ? money(Math.min(...dailies)) : '',
    // r48 (3232): how many child, baby or booster seats one booking takes (the landing page of the child seats)
    maxSeats: String(f.max_baby_seats ?? 3)
  };
}

/** The late fee per started hour (0480): "17.5% of the daily rate, at least $25" (a flat amount before it). */
/** REQ-172 (5322): the notice an owner gives to take a car back or sell it to us (Program settings exit_notice_months). */
export function exitNoticeText(months: number | undefined): string {
  const n = months ?? 2;
  return `${n} month${n === 1 ? '' : 's'}`;
}
export function lateHourly(f: Pick<SiteFacts, 'late_fee_hourly_bps' | 'late_fee_hourly_min_cents'>, flat: string): string {
  if (!f.late_fee_hourly_bps) return flat;
  return `${pct(f.late_fee_hourly_bps)} of the daily rate, at least ${money(f.late_fee_hourly_min_cents ?? 0)}`;
}

export function fill(text: string, t: Tokens): string {
  return debitFeeWords(text, t.debitFee !== '').replace(/\{\{(\w+)\}\}/g, (m, k: string) => {
    if (!(k in t)) throw new Error(`Unknown token ${m}`);
    return t[k]!;
  });
}

/** Token filler bound to the current tokens. */
export async function filler() {
  const t = await getTokens();
  return (s: string) => fill(s, t);
}
