import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pagesbTarget } from './links-pagesb.ts';

// A group B page link opens the native page, with the query its form reads; other paths do not.
test('group B pages open /p with their query, other paths do not', () => {
  for (const p of ['/accident-help', '/accident-help/in/toronto', '/accident-help/insurer/intact', '/body-shop', '/detailing/ceramic-coating/toronto', '/chauffeur', '/chauffeur/request',
    '/chauffeur/wedding', '/credit-card-rental-coverage', '/rent-vs-own', '/rent-vs-own/toyota/corolla/2022', '/rent-vs-own/toyota/corolla/2022/toronto', '/services', '/guides/winter-driving',
    '/notes', '/notes/a-note', '/trackers', '/trackers/install', '/trackers/install/toronto', '/trackers/kill-switch', '/turo-problems', '/turo-problems/late-return', '/rental-software',
    '/partners/body-shops', '/partners/tow-trucks', '/partners/rental-companies', '/partners/rental-companies/apply', '/partners/rental-companies/list/toronto', '/careers/remote-sales',
    '/careers/remote-sales/apply', '/place-data', '/gift-cards', '/buy']) {
    assert.equal(pagesbTarget(p, p, ''), `/p${p}`, p);
  }
  assert.equal(pagesbTarget('/chauffeur/request', '/chauffeur/request?vehicle=sedan#form', 'form'), '/p/chauffeur/request?vehicle=sedan');
  for (const p of ['/careers', '/careers/book', '/guides', '/rent-vs-own/toyota/corolla/new', '/buy/car-loan/toronto', '/buy/toyota/corolla/2022', '/cars', '/faq']) assert.equal(pagesbTarget(p, p, ''), null, p);
});
