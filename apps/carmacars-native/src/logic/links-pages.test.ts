import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PAGE_LANGS, pagesTarget } from './links-pages.ts';
import { LANG_CODES } from '../../../../web/src/features/i18n/catalog.ts';

// A search page link opens the native page; the language list is the website's.
test('the language codes are the website\'s', () => assert.deepEqual([...PAGE_LANGS].sort(), [...LANG_CODES].sort()));
test('search page families open /p, other paths do not', () => {
  for (const p of ['/car-rental', '/car-rental/suv', '/car-rental/monthly/mississauga', '/airport-car-rental/yyz', '/makes', '/places', '/places/12', '/events', '/events/caribana',
    '/compare', '/rent/toyota-corolla', '/fr', '/fr/car-rental/suv', '/zh/cars/toyota/corolla/2022', '/t/car-hire/toyota', '/cars/toyota/corolla', '/cars/toyota/corolla/2022/mississauga']) {
    assert.equal(pagesTarget(p, p, ''), `/p${p}`, p);
  }
  for (const p of ['/cars', '/cars/toyota-corolla-2022', '/faq', '/airport-car-rental', '/app', '/fr/admin']) assert.equal(pagesTarget(p, p, ''), null, p);
});
