import { test } from 'node:test';
import assert from 'node:assert/strict';
import { businessInfoRows, coreLinks, CORE_PLACES, CORE_USES, hubAnswerLead, landingServiceLd } from './landing-ld.ts';

// REQ-168: the core rental pages' Service data, the place page answer and the business block, from real values only
test('landing Service node: provider, area and the live price; no offer without a price', () => {
  const ld = landingServiceLd({ base: 'https://carmacars.ca', path: '/car-rental/no-credit-card', name: 'Car rental with no credit card', areas: ['Toronto', 'Mississauga'], carCount: 12, minDailyCents: 4900 });
  assert.equal(ld['@type'], 'Service');
  assert.deepEqual(ld.provider, { '@id': 'https://carmacars.ca/#business' });
  assert.deepEqual(ld.areaServed, [{ '@type': 'City', name: 'Toronto' }, { '@type': 'City', name: 'Mississauga' }]);
  assert.equal((ld as unknown as { offers: { lowPrice: string; priceCurrency: string; offerCount?: number } }).offers.lowPrice, '49.00');
  // REQ-094: the fleet size is never published
  assert.equal('offerCount' in (ld as unknown as { offers: object }).offers, false);
  assert.equal((ld as unknown as { offers: { priceCurrency: string } }).offers.priceCurrency, 'CAD');
  const none = landingServiceLd({ base: 'https://carmacars.ca', path: '/car-rental/x', name: 'X', areas: [], carCount: 0, minDailyCents: null });
  assert.equal('offers' in none, false);
});

test('place page answer names the place, the price, the delivery and how to book', () => {
  const a = hubAnswerLead({ h1: 'Car rental in Scarborough', brand: 'CarmaCars', where: 'Scarborough, Toronto', carCount: 9, minDailyCents: 5500, deliveryFromCents: 2500, km: 21.6,
    pickup: '2967 Dundas St W, Toronto, ON', phone: '289-312-5991' });
  assert.match(a, /^Car rental in Scarborough: cars from \$55 a day with CarmaCars, delivered to Scarborough, Toronto from \$25 \(about 22 km from us\)/);
  assert.match(a, /no payment, or call 289-312-5991\.$/);
  assert.doesNotMatch(hubAnswerLead({ h1: 'X', brand: 'B', where: 'W', carCount: 0, minDailyCents: null, deliveryFromCents: null, km: null, pickup: 'P', phone: null }), /undefined|null|\$/);
});

test('business rows leave out what has no value and never invent a price', () => {
  const rows = businessInfoRows({ name: 'CarmaCars', address: '2967 Dundas St W, Toronto, ON', phone: '289-312-5991', email: null, hours: 'Open 24/7', serviceArea: 'Toronto and the GTA', minAge: 21, licence: 'a full G licence',
    prices: { dailyCents: 4900, weeklyCents: 29900, monthlyCents: null, monthDays: '30', hst: '13%' } });
  const m = Object.fromEntries(rows);
  assert.equal(m.Email, undefined);
  assert.equal(m['Rates from'], '$49 a day, $299 a week, before HST (13%)');
  assert.equal(m['Who can rent'], 'Drivers 21 and up, a full G licence');
  assert.equal(m.Hours, 'Open 24/7');
  assert.equal(Object.fromEntries(businessInfoRows({ name: 'C', address: 'A', phone: null, email: null, hours: null, serviceArea: 'S', minAge: null, licence: null }))['Rates from'], undefined);
  for (const [, v] of rows) assert.doesNotMatch(v, /\u2014/);
});

test('core links keep the order and only pages that exist', () => {
  const links = [{ slug: 'under-25', kind: 'use', name: 'Under 25', path: '/car-rental/under-25' }, { slug: 'monthly', kind: 'use', name: 'Monthly', path: '/car-rental/monthly' },
    { slug: 'markham', kind: 'location', name: 'Markham', path: '/car-rental/markham' }, { slug: 'toronto', kind: 'location', name: 'Toronto', path: '/car-rental/toronto' }];
  assert.deepEqual(coreLinks(links, CORE_USES, 'use').map((l) => l.slug), ['monthly', 'under-25']);
  assert.deepEqual(coreLinks(links, CORE_PLACES, 'location').map((l) => l.slug), ['toronto', 'markham']);
});
