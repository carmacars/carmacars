// The request form's data as the app keeps it: the same fields as the website's request (web/src/features/booking/schema.ts
// requestShape), which the server checks step by step (book.check) and again on send. No imports.
import type { AddonChoice, Channel, Place } from './web.ts';

export interface Driver { first: string; last: string; email: string; licClass: string; dobY: string; dobM: string; dobD: string }
export interface Address { label: string; placeId: string; session?: string }
export interface RequestForm {
  /** category: REQ-1515, booked by type: the car is the one we picked */
  car: string; category: string; from: string; to: string; tf: string; tt: string;
  pickupAt: Place; pickupAddress: Address; pickupAirport: string; returnAt: Place; returnAddress: Address; returnAirport: string;
  first: string; last: string; email: string; phone: string; dobY: string; dobM: string; dobD: string;
  drivers: Driver[]; referrer: string; referrerKey: string; heardAbout: string;
  licClass: string; licIssuer: string; coverage: string; coverageCard: string; coverageCardAck: boolean; opcfAck: boolean;
  // REQ-1171: coverage '5', an insurance replacement: what the renter knows of the claim
  insInsurer: string; insClaim: string; insAdjuster: string; insAdjPhone: string; insAdjEmail: string; insAtFault: '' | 'yes' | 'no' | 'unknown'; insDrivable: '' | 'yes' | 'no';
  bookingType: 'standard' | 'non_refundable'; winter: boolean; babySeats: number; notes: string; addons: AddonChoice[];
  agree: boolean; marketing: boolean; notifyChannel: '' | Channel; promo: string;
}
/** The empty form (schema.ts emptyRequest). */
export const emptyRequest = (car = ''): RequestForm => ({
  car, category: '', from: '', to: '', tf: '10:00', tt: '10:00', pickupAt: 'ours', pickupAddress: { label: '', placeId: '' }, pickupAirport: '', returnAt: 'ours', returnAddress: { label: '', placeId: '' }, returnAirport: '',
  first: '', last: '', email: '', phone: '', dobY: '', dobM: '', dobD: '', drivers: [], referrer: '', referrerKey: '', heardAbout: '',
  licClass: '', licIssuer: '', coverage: '', coverageCard: '', coverageCardAck: false, opcfAck: false,
  insInsurer: '', insClaim: '', insAdjuster: '', insAdjPhone: '', insAdjEmail: '', insAtFault: '', insDrivable: '', bookingType: 'standard', winter: false, babySeats: 0, notes: '', addons: [],
  agree: false, marketing: false, notifyChannel: '', promo: ''
});
/** The request's idempotency key (one per form, kept with the draft). */
export const requestKey = (random: string) => `app-${random.replace(/[^A-Za-z0-9-]/g, '').slice(0, 60)}`;
/** The link's values (the car page's choices) over a draft: dates only when valid and not past. */
export function fromLink(p: Record<string, string | undefined>, today: string): Partial<RequestForm> {
  const DAY = /^\d{4}-\d{2}-\d{2}$/; const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
  const o: Partial<RequestForm> = {};
  if (p.from && DAY.test(p.from) && p.from >= today && p.to && DAY.test(p.to)) { o.from = p.from; o.to = p.to; }
  if (p.tf && TIME.test(p.tf)) o.tf = p.tf;
  if (p.tt && TIME.test(p.tt)) o.tt = p.tt;
  if (p.deliver) o.pickupAt = p.deliver === 'airport' ? 'airport' : 'delivery';
  if (p.collect) o.returnAt = p.collect === 'airport' ? 'airport' : 'delivery';
  if (p.promo && /^[A-Za-z0-9-]{3,40}$/.test(p.promo)) o.promo = p.promo.toUpperCase();
  // REQ-1171: ?cover=5 (the chat's accident link) starts as an insurance replacement
  if (p.cover === '5') o.coverage = '5';
  return o;
}
