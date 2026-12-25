// REQ-168 (Nov 28): the structured data and the short answer of the core rental pages, pure so a unit test covers them.
// Every value comes from the page's own data (the live cars, the delivery fee, the business address); a value that is
// missing is left out, never filled in.

import { RENT_TO_OWN_ROW } from './offerings.ts';

const dollars = (cents: number) => (cents / 100).toFixed(2);

/** The Service node of a landing page (/car-rental/<slug>): what we rent there, who provides it (#business), where, and
 *  from what live price. A location page serves its own town; a use page serves the places the business serves. */
export function landingServiceLd(o: { base: string; path: string; name: string; areas: string[]; carCount: number; minDailyCents: number | null; maxDailyCents?: number | null }) {
  const offer = o.minDailyCents !== null && o.carCount > 0
    ? { offers: { '@type': 'AggregateOffer', priceCurrency: 'CAD', lowPrice: dollars(o.minDailyCents), ...(o.maxDailyCents ? { highPrice: dollars(o.maxDailyCents) } : {}),
        url: o.base + o.path, availability: 'https://schema.org/InStock' } }
    : {};
  return { '@type': 'Service', '@id': `${o.base}${o.path}#service`, name: o.name, serviceType: 'Car rental', url: o.base + o.path,
    provider: { '@id': `${o.base}/#business` }, areaServed: o.areas.map((name) => ({ '@type': 'City', name })), ...offer };
}

/** The one-sentence answer of a rental place page we deliver to: what, where, from what price. The address, the phone and how to book are
 *  the page's business block (REQ-1045: said once). */
export function hubAnswerLead(o: { h1: string; brand: string; where: string | null; carCount: number; minDailyCents: number | null; deliveryFromCents: number | null; km: number | null }) {
  const cars = o.carCount > 0 ? `cars${o.minDailyCents !== null ? ` from ${money(o.minDailyCents)} a day` : ''}` : 'cars';
  const fee = o.deliveryFromCents ? ` from ${money(o.deliveryFromCents)}` : '';
  const km = o.km !== null ? ` (about ${Math.round(o.km)} km from us)` : '';
  return `${o.h1}: ${cars} with ${o.brand}, delivered${o.where ? ` to ${o.where}` : ' across the Toronto area'}${fee}${km} or picked up in Toronto.`;
}

function money(cents: number) {
  const d = cents % 100 ? 2 : 0;
  return `$${(cents / 100).toLocaleString('en-CA', { minimumFractionDigits: d, maximumFractionDigits: d })}`;
}

/** The business information block of every search page (REQ-170, the owner Nov 28 19:57): the same name, address and
 *  phone as the structured data (#business), the hours, the area served, the live prices the page has, who can rent and
 *  how to book. A row without a value is left out. */
export interface BusinessInfoIn {
  name: string; address: string; phone: string | null; email: string | null; hours: string | null; serviceArea: string;
  minAge: number | null; licence: string | null;
  prices?: { dailyCents?: number | null; weeklyCents?: number | null; monthlyCents?: number | null; monthDays?: string | null; deliveryCents?: number | null; hst?: string | null };
}
export function businessInfoRows(b: BusinessInfoIn): Array<[string, string]> {
  const p = b.prices ?? {};
  const rates = [p.dailyCents ? `${money(p.dailyCents)} a day` : null, p.weeklyCents ? `${money(p.weeklyCents)} a week` : null,
    p.monthlyCents ? `${money(p.monthlyCents)} for ${p.monthDays ? `${p.monthDays} days` : 'a month'}` : null].filter(Boolean).join(', ');
  const rows: Array<[string, string | null]> = [
    ['Business', b.name], ['Address', b.address], ['Phone', b.phone], ['Email', b.email], ['Hours', b.hours], ['Serving', b.serviceArea],
    ['Rates from', rates ? `${rates}, before HST${p.hst ? ` (${p.hst})` : ''}` : null],
    ['Delivery', p.deliveryCents ? `Delivered to you from ${money(p.deliveryCents)}, or pick up at our location` : 'Delivered to you, or pick up at our location'],
    ['Who can rent', b.minAge ? `Drivers ${b.minAge} and up${b.licence ? `, ${b.licence}` : ''}` : null],
    RENT_TO_OWN_ROW,
    ['How to book', 'Send a request online with no payment. You pay once we confirm the car and the price.']
  ];
  return rows.filter((r): r is [string, string] => !!r[1]);
}

/** The offerings the block links to, in this order, kept to the landing pages that really exist (seo_links). */
export const CORE_USES = ['monthly', 'no-credit-card', 'under-25', 'insurance-replacement', 'car-delivery', 'airport', 'rideshare', 'insurance-included'] as const;
export const CORE_PLACES = ['toronto', 'gta', 'mississauga', 'markham', 'scarborough', 'brampton', 'vaughan', 'etobicoke'] as const;
export function coreLinks(links: Array<{ slug: string; kind: string; name: string; path: string }>, order: readonly string[], kind: 'use' | 'location') {
  const by = new Map(links.filter((l) => l.kind === kind).map((l) => [l.slug, l]));
  return order.map((s) => by.get(s)).filter((l): l is { slug: string; kind: string; name: string; path: string } => !!l);
}
