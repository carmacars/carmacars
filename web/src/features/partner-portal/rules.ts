import { money } from '../../lib/format.ts';

// REQ-989 (6433): a partner's rules for renters, in words. One module for every place that shows them: Admin's partner page,
// the partner portal, the car page, the booking (renter and staff), the agreement, and the app. Pure (the app reads it too).
export interface PartnerRules {
  min_age?: number | null; min_licence_years?: number | null; deposit_cents?: number | null; km_per_day?: number | null;
  area?: string | null; extra_documents?: string[] | null; cancellation?: string | null;
}

/** [label, value] lines, only for the rules that are set. */
export function ruleLines(r: PartnerRules | null | undefined): Array<[string, string]> {
  if (!r) return [];
  const out: Array<[string, string]> = [];
  if (r.min_age != null) out.push(['Minimum age', `${r.min_age}`]);
  if (r.min_licence_years != null) out.push(['Licence held', `${r.min_licence_years} years or more`]);
  if (r.deposit_cents != null) out.push(['Deposit', money(r.deposit_cents)]);
  if (r.km_per_day != null) out.push(['Kilometres a day', `${r.km_per_day}`]);
  if (r.area) out.push(['Where you may drive', r.area]);
  const docs = Array.isArray(r.extra_documents) ? r.extra_documents : [];
  if (docs.length) out.push(['Documents to bring', docs.join('; ')]);
  if (r.cancellation) out.push(['Cancellation', r.cancellation]);
  return out;
}

/** Who is who on a booking of a partner's car (app.booking_parties, server_booking_parties). */
export interface BookingParties {
  supply_type: string; owner_name: string | null; owner_label: string; contracting_party: string | null;
  policy: { holder?: string | null; insurer?: string | null; policy_number?: string | null; covers_renters?: boolean | null; ends_on?: string | null } | null;
  policy_source?: 'company' | 'partner' | 'partner_missing'; rules?: PartnerRules | null;
}

export function partyLines(q: BookingParties | null | undefined, opts: { staff?: boolean } = {}): Array<[string, string]> {
  if (!q || q.supply_type !== 'partner') return [];
  const out: Array<[string, string]> = [['Car owner', `${q.owner_name ?? ''} (${q.owner_label.toLowerCase()})`]];
  if (q.contracting_party) out.push(['Your rental contract is with', q.contracting_party]);
  if (q.policy?.insurer) out.push(['Insurance that applies', `${q.policy.insurer}${q.policy.holder ? `, held by ${q.policy.holder}` : ''}${opts.staff && q.policy.policy_number ? `, policy ${q.policy.policy_number}` : ''}${q.policy.covers_renters ? ': covers you as the driver' : ''}`]);
  else if (opts.staff && q.policy_source === 'partner_missing') out.push(['Insurance that applies', 'The partner\'s policy is not verified on file: check it before pickup']);
  return out;
}

/** A block ends at midnight after its last day: the last day itself, for a person to read. */
export const lastBlockedDay = (endsAt: string): string => new Date(Date.parse(endsAt) - 1).toISOString();
/** The partner's own note on a block (the text the database writes when there is none says nothing new). */
export const blockNoteOf = (b: { note: string | null }): string => (b.note && b.note !== 'Blocked by the partner' ? ` (${b.note})` : '');

export const PARTNER_PORTAL = {
  title: 'Partner',
  lead: 'Your cars and prices, the days a car is not available, your rules and insurance, and the agreements to sign.',
  tabs: { cars: 'Cars', availability: 'Days off', agreements: 'To sign', files: 'Files', rules: 'Rules' },
  review: { in_review: 'Waiting for our review', approved: 'Approved', declined: 'Not accepted', retired: 'No longer listed' } as Record<string, string>,
  priceStatus: { pending: 'waiting for CarmaCars', approved: 'approved', denied: 'not accepted', withdrawn: 'withdrawn' } as Record<string, string>,
  priceNote: 'A new price goes to CarmaCars to approve. You see your own rate here, not what the renter pays.',
  blockNote: 'Blocked days are off the calendar at once. A day with a booking cannot be blocked: call us to change a booking.',
  policyNote: 'Send each policy with its certificate. We verify it, and warn you before it ends.',
  signNote: 'The renter signed your rental agreement. Read it, then sign your side.',
  addCar: 'Add a car',
  addLead: 'The plate or VIN, the year, make and model, and your price a day. We fill in the rest and add the photos with you.',
  csvHelp: 'A spreadsheet (CSV) with the columns plate, vin, year, make, model, colour, daily, three_day, weekly (prices in dollars a day). Up to 200 cars at a time.',
};

// How a partner keeps track of which cars are free (REQ-1236): here, not in PartnerForms, because the server page reads it too.
export const AVAILABILITY_WAYS: Array<[string, string, string]> = [
  ['calendar', 'An online calendar', 'Send us the calendar link'],
  ['spreadsheet', 'A spreadsheet', 'Send us the sheet link'],
  ['fleet_software', 'Fleet or rental software', 'Name the software'],
  ['phone', 'We keep it in our heads: call or text us', 'The number to call or text'],
  ['email', 'We answer by email', 'The email to ask'],
  ['none', 'We do not track it', '']];
export const availabilityWords = (m: string | null | undefined) => AVAILABILITY_WAYS.find((w) => w[0] === m)?.[1] ?? 'Not told yet';
