import { describe, it, test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { historyThrottled, samePageHash, scrollOption, staysOnPage } from './same-page.ts';
import { filterUseRows, formFilters, newlyUsed } from '../../features/list-filters/use-counts.ts';

describe('staysOnPage: a click on the page you are on keeps the scroll', () => {
  it('knows a tab, a filter, a page and a clear on the same path', () => {
    assert.equal(staysOnPage('/admin/visitors?view=history', '/admin/visitors'), true);
    assert.equal(staysOnPage('/admin/visitors', '/admin/visitors'), true);
    assert.equal(staysOnPage('?tab=emails', '/admin/hiring/abc'), true);
    assert.equal(staysOnPage('/admin/money/', '/admin/money'), true);
    assert.equal(staysOnPage({ pathname: '/admin/owners', query: { view: 'checklist' } }, '/admin/owners'), true);
  });
  it('sends a real navigation to the top', () => {
    assert.equal(staysOnPage('/admin/owners', '/admin/visitors'), false);
    assert.equal(staysOnPage('/admin/owners/abc?tab=invoices', '/admin/owners'), false);
    assert.equal(staysOnPage('/account/bookings/CC-1', '/account/bookings/CC-2'), false);
    assert.equal(staysOnPage('https://example.test/admin/visitors', '/admin/visitors'), false);
    assert.equal(staysOnPage('mailto:a@example.test', '/admin/visitors'), false);
  });
  it('leaves a #hash to the browser', () => {
    assert.equal(staysOnPage('/admin/visitors#rubric', '/admin/visitors'), false);
    assert.equal(staysOnPage('#top', '/admin/visitors'), false);
    // REQ-864 (BR-478): a #hash on the page we are on is scrolled to by the shared Link, on every click
    const review = { pathname: '/staff/bookings/CC-1', search: '?tab=review' };
    assert.equal(samePageHash('/staff/bookings/CC-1?tab=review#rv-send', review), 'rv-send');
    assert.equal(samePageHash('#rv-send', review), 'rv-send');
    assert.equal(samePageHash('/staff/bookings/CC-1?tab=overview#rv-send', review), null);
    assert.equal(samePageHash('/staff/bookings/CC-2?tab=review#rv-send', review), null);
  });
  it('router calls: scroll is off only for the same page', () => {
    assert.deepEqual(scrollOption('/admin/visitors?x=1', '/admin/visitors'), { scroll: false });
    assert.deepEqual(scrollOption('/admin/owners/1', '/admin/visitors'), { scroll: true });
  });
});

/** Every source file under src, as [path, text]. */
function sources(dir: string, out: Array<[string, string]> = []): Array<[string, string]> {
  for (const f of readdirSync(dir)) {
    const p = join(dir, f);
    if (statSync(p).isDirectory()) sources(p, out);
    else if (/\.tsx?$/.test(f) && !f.endsWith('.test.ts')) out.push([p, readFileSync(p, 'utf8')]);
  }
  return out;
}

describe('the code keeps clicks from jumping the page', () => {
  const files = sources(join(process.cwd(), 'src'));
  it('imports Link only from the shared component', () => {
    const bad = files.filter(([p, s]) => !p.endsWith('components/Link.tsx') && /from ['"]next\/link['"]/.test(s)).map(([p]) => p);
    assert.deepEqual(bad, []);
  });
  it('has no href="#" links', () => {
    assert.deepEqual(files.filter(([, s]) => /href=["']#["']/.test(s)).map(([p]) => p), []);
  });
  it('gives every <button> with an onClick a type, so it never submits the form it sits in', () => {
    const bad: string[] = [];
    for (const [p, s] of files) s.split('\n').forEach((line, i) => { if (/<button\b/.test(line) && /onClick=/.test(line) && !/\btype=/.test(line)) bad.push(`${p}:${i + 1}`); });
    assert.deepEqual(bad, []);
  });
  it('REQ-410: router.push / replace to the same base with a query (${base}?x, location.pathname) keep the scroll', () => {
    const bad: string[] = [];
    for (const [p, s] of files) s.split('\n').forEach((line, i) => { if (/router\.(push|replace)\(\s*(`\$\{(base|form)\}\?|location\.pathname)/.test(line) && !/scroll/.test(line)) bad.push(`${p}:${i + 1}`); });
    assert.deepEqual(bad, []);
  });
  it('router.push / replace with only a query keep the scroll', () => {
    const bad: string[] = [];
    for (const [p, s] of files) s.split('\n').forEach((line, i) => { if (/router\.(push|replace)\(\s*[`'"]\?/.test(line) && !/scroll/.test(line)) bad.push(`${p}:${i + 1}`); });
    assert.deepEqual(bad, []);
  });
});

// REQ-441: a phone never lets the page be zoomed out; pinch-zoom in stays allowed.
test('REQ-441: the viewport has minimumScale 1 and does not block zoom in', () => {
  const line = readFileSync(new URL('../../app/layout.tsx', import.meta.url), 'utf8').split('\n').find((l) => l.startsWith('export const viewport')) ?? '';
  assert.match(line, /minimumScale: 1/);
  assert.doesNotMatch(line, /maximumScale|userScalable/);
});

// REQ-453: no screen says "More filters"; filter use counts count a filter once per new value
test('REQ-453: no screen text says "More filters"', () => {
  const walkTsx = (d: string, out: string[] = []): string[] => { for (const f of readdirSync(d)) { const p = join(d, f); if (statSync(p).isDirectory()) walkTsx(p, out); else if (/\.tsx$/.test(f)) out.push(p); } return out; };
  const bad = walkTsx(new URL('../../', import.meta.url).pathname).filter((p) => /(>|'|`|=")More filters/.test(readFileSync(p, 'utf8')));
  assert.deepEqual(bad, []);
});
test('REQ-453: only a filter whose value is new counts as a use, and the report lists the most used first', () => {
  const cur: Record<string, string> = { status: 'paid', sort: '', q: 'abc' };
  assert.deepEqual(newlyUsed(['status', 'sort', 'q'], (n) => cur[n] ?? null, {}), ['status', 'q']);
  assert.deepEqual(newlyUsed(['status', 'sort', 'q'], (n) => cur[n] ?? null, { status: 'paid', q: 'abc' }), []);
  const r = filterUseRows([{ list: 'b', filter: 'x', uses: 1, days: 1 }, { list: 'a', filter: 'y', uses: 5, days: 2 }, { list: 'a', filter: 'x', uses: 1, days: 1 }]);
  assert.deepEqual(r.map((x) => `${x.list}.${x.filter}`), ['a.y', 'a.x', 'b.x']);
});
test('REQ-453: a filter form outside the shared bar counts its filled fields by name only, never a hidden tab or an unticked box', () => {
  const f = [{ name: 'view', type: 'hidden', value: 'history' }, { name: 'from', type: 'text', value: '2026-12-01' }, { name: 'to', type: 'text', value: '' },
    { name: 'device', type: 'select-one', value: 'phone' }, { name: 'converted', type: 'checkbox', value: '1', checked: false }, { name: 'Source', type: 'text', value: 'google' }];
  assert.deepEqual(formFilters(f), ['from', 'device', 'source']);
});

test('REQ-1059: Safari refusing too many address writes is told apart from other errors (RouteProgress drops it, never breaks the page)', () => {
  const safari = Object.assign(new Error('Attempt to use history.replaceState() more than 100 times per 10 seconds'), { name: 'SecurityError' });
  assert.equal(historyThrottled(safari), true);
  assert.equal(historyThrottled(Object.assign(new Error('The operation is insecure.'), { name: 'SecurityError' })), false);
  assert.equal(historyThrottled(new TypeError('more than 100 times')), false);
  assert.equal(historyThrottled(null), false);
});

test('REQ-1059: the branded pull is on for every page of a touch phone, and loads only the shown and the next car', async () => {
  const { aheadCars, pullOn } = await import('../../features/pull-refresh/model.ts');
  const { nextCar } = await import('../../features/pull-refresh/cars.ts');
  assert.equal(pullOn({ shell: false, touch: true }), true);
  assert.equal(pullOn({ shell: false, touch: false }), false);
  assert.equal(pullOn({ shell: true, touch: false }), true);
  const ahead = aheadCars(40, 3, nextCar);
  assert.equal(ahead.length, 2);
  assert.equal(ahead[0], 3);
  assert.deepEqual(aheadCars(0, -1, nextCar), []);
  assert.deepEqual(aheadCars(1, 0, nextCar), [0]);
});
