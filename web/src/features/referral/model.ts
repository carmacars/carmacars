// Referral partners (migration 0164): the words, the link of a partner's own page and the RentalCoverage link, in one place with
// no imports so the Worker, the pages and `node --test` share them.
export type PartnerKind = 'body_shop' | 'tow_truck' | 'dealership' | 'insurance_broker' | 'insurer_rentals';
export const KIND_OPTIONS: Array<[PartnerKind, string]> = [['body_shop', 'Body shop'], ['tow_truck', 'Tow truck company'], ['dealership', 'Dealership'], ['insurance_broker', 'Insurance broker'], ['insurer_rentals', 'Insurer rentals (insurance replacement referrals)']];
export const kindLabel = (k: string) => KIND_OPTIONS.find(([v]) => v === k)?.[1] ?? k.replace(/_/g, ' ');

export const STATUS_WORDS: Record<string, string> = { pending: 'Waiting for approval', active: 'Active', paused: 'Paused', ended: 'Ended', declined: 'Declined' };
export const EARNING_WORDS: Record<string, string> = { accruing: 'Rental not finished yet', pending_approval: 'Pending approval', approved: 'Approved, to pay', paid: 'Paid', reversed: 'Reversed', void: 'Void' };
export const PAYOUT_METHODS: Array<[string, string]> = [['e_transfer', 'e-Transfer'], ['cheque', 'Cheque'], ['bank_transfer', 'Bank transfer'], ['cash', 'Cash'], ['other', 'Another way']];

/** A partner's referral code as it is typed or scanned: letters and digits only, upper case. */
export const cleanCode = (s: string | null | undefined) => String(s ?? '').replace(/[^A-Za-z0-9]/g, '').toUpperCase();
export const isCode = (s: string | null | undefined) => /^[A-Z0-9]{4,12}$/.test(String(s ?? ''));
/** What a visitor typed in "Did someone refer you?": a code when it looks like one (the database ignores a code nobody holds). */
export function typedReferralCode(s: string | null | undefined): string | null {
  const t = String(s ?? '').trim();
  return /^[A-Za-z0-9]{4,12}$/.test(t) ? t.toUpperCase() : null;
}

export const REFERRAL_COOKIE_DAYS = 60;
/** The short link of a partner: carmacars.ca/r/<CODE>. */
export const referralLink = (base: string, code: string) => `${base.replace(/\/$/, '')}/r/${code}`;

export const dollars = (cents: number) => `$${(cents / 100).toLocaleString('en-CA', { minimumFractionDigits: cents % 100 ? 2 : 0, maximumFractionDigits: 2 })}`;
export const rateWords = (kind: string, flatCents: number, bps: number) => (kind === 'flat' ? `${dollars(flatCents)} per completed rental` : `${bps / 100}% of the rental charge`);

// ---------------------------------------------------------------- the partner's own page
const enc = new TextEncoder();
/** The key in the address of a partner's own page: an HMAC of the partner and the link's version (nothing secret is stored; "New link" raises the version). */
export async function portalKey(secret: string, partnerId: string, version: number): Promise<string> {
  const k = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const mac = new Uint8Array(await crypto.subtle.sign('HMAC', k, enc.encode(`carmacars-referral-portal-v1:${partnerId}:${version}`)));
  return Array.from(mac.slice(0, 20), (b) => b.toString(16).padStart(2, '0')).join('');
}
/** Constant time. */
export async function portalKeyOk(secret: string, partnerId: string, version: number, given: string | null | undefined): Promise<boolean> {
  const want = await portalKey(secret, partnerId, version);
  const got = String(given ?? '');
  let d = want.length ^ got.length;
  for (let i = 0; i < want.length; i++) d |= want.charCodeAt(i) ^ (got.charCodeAt(i) || 0);
  return d === 0;
}

// ---------------------------------------------------------------- the RentalCoverage link
export const PLACEMENTS = ['requirements', 'card_guide', 'booking_step', 'booking_page', 'other'] as const;
export type Placement = (typeof PLACEMENTS)[number];
export const PLACEMENT_WORDS: Record<string, string> = { requirements: 'Requirements and coverage page', card_guide: 'Credit card coverage guide', booking_step: 'Booking request, coverage step', booking_page: 'A renter\'s booking page', other: 'Elsewhere' };
export const asPlacement = (s: string | null | undefined): Placement => ((PLACEMENTS as readonly string[]).includes(String(s)) ? (s as Placement) : 'other');

/** The link on the site: through /go/coverage, which counts the click and then sends the visitor on. */
export const coverageGo = (placement: Placement, booking?: string | null) => `/go/coverage?p=${placement}${booking ? `&b=${encodeURIComponent(booking)}` : ''}`;

/**
 * Where a click lands: the pasted link (a {id} in it is replaced by the affiliate ID) with UTM tags added, the affiliate's own
 * parameters kept. null when the link is not a usable https address.
 */
export function affiliateDestination(link: string | null | undefined, id: string | null | undefined, placement: Placement): string | null {
  if (!link || !/^https:\/\//.test(link)) return null;
  const hasId = link.includes('{id}');
  if (hasId && !String(id ?? '').trim()) return null;
  let u: URL;
  try { u = new URL(hasId ? link.split('{id}').join(encodeURIComponent(String(id).trim())) : link); } catch { return null; }
  if (u.protocol !== 'https:') return null;
  const set = (k: string, v: string) => { if (!u.searchParams.has(k)) u.searchParams.set(k, v); };
  set('utm_source', 'carmacars'); set('utm_medium', 'referral'); set('utm_campaign', `coverage_${placement}`);
  return u.toString();
}

// ---------------------------------------------------------------- the partner's own page: its words (the web page and the app read them)
export interface PortalTotals { referrals: number; accruing_cents: number; pending_cents: number; paid_cents: number }
export const PORTAL_WORDS = {
  title: 'Your CarmaCars referrals',
  kicker: (kind: string) => `${kindLabel(kind)} referral program`,
  rate: (rateText: string) => `You earn ${rateText} on each rental that came through your link or code, once it is finished and paid in full.`,
  notActive: (status: string) => `Your partnership is ${status}: new referrals are not counted. Call or message us to restart it.`,
  earnings: 'Your earnings',
  linkTitle: 'Your link and code',
  copyCode: 'Copy the code',
  copyLink: 'Copy the link',
  copied: 'Link copied',
  linkNote: 'Customers can scan your QR code, open your link, or give us your code. Ask us for a new flyer any time.',
  invoicesTitle: 'Invoices from CarmaCars',
  invoicesNote: 'Pay by cheque or e-Transfer as each invoice says, quoting its number.',
  rowsTitle: 'Your referrals',
  empty: 'No referrals yet. Your first one shows here as soon as a customer sends a request with your link or code.',
  rowsNote: 'A referral shows the customer\'s first name and the month of the rental, nothing more. A rental that is cancelled, refunded or charged back earns nothing; a fee already paid for one comes off the next payment.',
  notifyTitle: 'Notifications'
} as const;
export const portalHeadline = (t: PortalTotals) => (t.paid_cents > 0 ? `${dollars(t.paid_cents)} paid to you so far` : t.referrals > 0 ? `${t.referrals} referred ${t.referrals === 1 ? 'rental' : 'rentals'} so far` : 'Your first referral shows here');
export const portalDetail = (t: PortalTotals) => (t.pending_cents > 0 ? `${dollars(t.pending_cents)} is approved or waiting for approval, paid with the next payment.` : 'A referral earns once the rental is finished and paid in full.');
export const portalFacts = (t: PortalTotals) => [
  { key: 'n', label: 'Referred rentals', value: String(t.referrals) },
  { key: 'acc', label: 'Rentals not finished yet', value: dollars(t.accruing_cents) },
  { key: 'pend', label: 'Approved or waiting', value: dollars(t.pending_cents) },
  { key: 'paid', label: 'Paid to you', value: dollars(t.paid_cents) }
];
/** The chip of a referral or an invoice: paid (black), nothing earned (dashed) or waiting. */
export const chipTone = (status: string): 'paid' | 'none' | 'waiting' => (/paid/i.test(status) ? 'paid' : /cancel|refund|charge|void|none/i.test(status) ? 'none' : 'waiting');
/** An invoice's line under its number, before the chip. */
const dueDay = (d: string) => new Intl.DateTimeFormat('en-CA', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${d.slice(0, 10)}T12:00:00Z`));
export const invoiceMeta = (v: { claim_number: string | null; total_cents: number; due_on: string | null }) => `${v.claim_number ? `Claim ${v.claim_number} · ` : ''}total ${dollars(v.total_cents)}${v.due_on ? ` · due ${dueDay(v.due_on)}` : ''} · `;
