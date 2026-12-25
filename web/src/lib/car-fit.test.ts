// REQ-144 (owner Nov 28 22:15): every car at the sample car's size and place, facing its way. node --test (npm run test:unit)
import { readFileSync } from 'node:fs';
import { photoNow } from './photo-now.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { carFit, FIT_MAX, FIT_MIN, SAMPLE_CAR } from './car-fit.ts';
import { SHAPES } from '../features/car/studio.ts';
import { fleetOut, refOf, type FleetIn } from '../features/fleet-api/map.ts';

// where a box lands after the fit (about the centre: x' = 0.5 + sx (x - 0.5) + tx)
const land = (b: { x: number; y: number; w: number; h: number }, mirror = false) => {
  const f = carFit(b, mirror)!;
  const sx = mirror ? -f.s : f.s;
  const X = (x: number) => 0.5 + sx * (x - 0.5) + f.tx;
  const a = X(b.x), z = X(b.x + b.w);
  return { left: Math.min(a, z), w: Math.abs(z - a), base: 0.5 + f.s * (b.y + b.h - 0.5) + f.ty };
};
const near = (a: number, b: number, m: string) => assert.ok(Math.abs(a - b) < 0.002, `${m}: ${a} vs ${b}`);

test('the sample box is the side drawing of features/car/studio.ts (large SUV, 0.8 of the frame, floor at 80%)', () => {
  const s = SHAPES.suvlg!;
  const w = (0.8 * 0.8 * (s.x1 - s.x0)) / 1000; // carSide's 0.8 real-car proportions, carShot's 0.8 side scale
  near(SAMPLE_CAR.w, w, 'width');
  near(SAMPLE_CAR.base, (0.8 * 1200 + 6 * (1800 * 0.8 / 1000)) / 1200, 'baseline');
});

test('a car smaller or off centre lands on the sample box (while the photo still covers the frame)', () => {
  for (const b of [{ x: 0.3, y: 0.55, w: 0.45, h: 0.2 }, { x: 0.25, y: 0.5, w: 0.5, h: 0.2 }]) {
    const l = land(b);
    near(l.w, SAMPLE_CAR.w, 'width'); near(l.left + l.w / 2, SAMPLE_CAR.cx, 'centre'); near(l.base, SAMPLE_CAR.base, 'baseline');
  }
});

test('mirrored: the scale negative on x, the same fit', () => {
  const b = { x: 0.3, y: 0.55, w: 0.45, h: 0.2 };
  const l = land(b, true), f = carFit(b, true)!;
  near(l.w, SAMPLE_CAR.w, 'width');
  assert.match(f.css, /scale\(-/);
});

test('the sample box itself is unchanged', () => {
  const f = carFit({ x: SAMPLE_CAR.cx - SAMPLE_CAR.w / 2, y: 0.5, w: SAMPLE_CAR.w, h: SAMPLE_CAR.base - 0.5 })!;
  assert.equal(f.s, 1); assert.equal(f.tx, 0); assert.equal(f.ty, 0);
});

// REQ-1154: a card photo is never shrunk or shifted so far that the card's background shows: s >= 1 and the shift within (s - 1) / 2
test('the photo always covers its frame, whatever the box (no black border round a render)', () => {
  let n = 0;
  for (let x = 0; x <= 0.8; x += 0.1) for (let y = 0.1; y <= 0.9; y += 0.1) for (const w of [0.12, 0.3, 0.58, 0.8, 0.95]) for (const h of [0.08, 0.2, 0.4]) {
    for (const mirror of [false, true]) {
      const f = carFit({ x, y, w, h }, mirror); if (!f) continue;
      n++;
      assert.ok(f.s >= FIT_MIN && f.s <= FIT_MAX, `scale ${f.s}`);
      const room = (f.s - 1) / 2 + 1e-4;
      assert.ok(Math.abs(f.tx) <= room && Math.abs(f.ty) <= room, `shift ${f.tx},${f.ty} at scale ${f.s}`);
    }
  }
  assert.ok(n > 100);
  // the A-Class of Dec 14: a car larger than the sample in its render used to shrink the photo (scale 0.73) and show a black border
  assert.equal(carFit({ x: 0.1, y: 0.3, w: 0.8, h: 0.4 })!.s, 1);
});

test('no box: only the mirror, or nothing; a bad box is no box; the scale is held', () => {
  assert.equal(carFit(null), null);
  assert.equal(carFit(null, true)!.css, 'scaleX(-1)');
  assert.equal(carFit({ x: 0.5, y: 0.5, w: 0.9, h: 0.9 }), null, 'past the frame');
  assert.equal(carFit({ x: 0.45, y: 0.6, w: 0.11, h: 0.06 })!.s, FIT_MAX);
});

// REQ-1059 (Dec 13): a stored photo with no smaller copies (a partner's 4284 x 5712 original, about 98 MB decoded) is drawn
// from the server's copies at card widths, never at full size; the route answers only stored photo paths
test('REQ-1059: a photo with no copies of its own gets the server copies; the route reads only stored photo paths', async () => {
  const { fitSrc, fitSrcSet, ownSrcSet, pageSrcSet, parseFit, parsePhoto, photoName } = await import('./photo-fit.ts');
  const { photoSrcSetWith } = await import('./photo-sizes.ts');
  const partner = { path: 'partners/v1/85c9.jpg', variants: null };
  assert.equal(photoSrcSetWith(partner, (x) => `/p/${x}`), undefined);
  // REQ-1333: one public address, open to crawlers, named by the alt text; never the full JPEG
  const alt = '2015 Cadillac CTS Luxury, left side view, for rent in Toronto from CarmaCars', n = '2015-cadillac-cts-luxury-left-side-view.webp';
  assert.equal(fitSrcSet(partner.path, alt), `/photos/480/partners/v1/85c9.jpg/${n} 480w, /photos/800/partners/v1/85c9.jpg/${n} 800w, /photos/1200/partners/v1/85c9.jpg/${n} 1200w`);
  assert.equal(ownSrcSet({ path: 'vehicles/v1/a.jpg', width: 1500, alt }), `/photos/480/vehicles/v1/a.jpg/${n} 480w, /photos/800/vehicles/v1/a.jpg/${n} 800w, /photos/1200/vehicles/v1/a.jpg/${n} 1200w, /photos/1800/vehicles/v1/a.jpg/${n} 1500w`);
  assert.equal(ownSrcSet({ path: 'vehicles/v1/a.jpg', width: 1800, alt })?.split(', ').at(-1), `${fitSrc({ path: 'vehicles/v1/a.jpg', width: 1800, alt })} 1800w`);
  assert.equal(ownSrcSet({ path: 'vehicles/v1/a.jpg', width: 4000 })?.split(', ').length, 4);
  assert.equal(ownSrcSet({ path: '/sample-photos/suv.jpg', width: 1800 }), undefined);
  assert.equal(ownSrcSet({ path: 'vehicles/v1/a.jpg', width: null }), undefined);
  // REQ-1333: stored copies but no width on file: the server's copies, never the stored file itself; a sample keeps its own
  const raw = '/storage/v1/a-1200.webp 1200w';
  assert.equal(pageSrcSet({ path: 'vehicles/v1/a.jpg', width: null, alt }, raw), fitSrcSet('vehicles/v1/a.jpg', alt));
  assert.equal(pageSrcSet({ path: 'vehicles/v1/a.jpg', width: 1500, alt }, raw), ownSrcSet({ path: 'vehicles/v1/a.jpg', width: 1500, alt }));
  assert.equal(pageSrcSet({ path: '/sample-photos/suv.jpg', width: null }, raw), raw);
  assert.equal(photoName('Citro\u00ebn C4: \u201cfront\u201d'), 'citroen-c4-front');
  assert.equal(photoName(''), 'rental-car');
  assert.ok(photoName('a very long name '.repeat(12)).length <= 80);
  assert.deepEqual(parsePhoto('800', ['partners', 'v1', '85c9.jpg', n]), { w: 800, path: 'partners/v1/85c9.jpg' });
  for (const seg of [['partners', 'v1', '85c9.jpg'], ['..', 'secret.jpg', n], ['x.sql', n], ['partners', 'v1', '85c9.jpg', 'A%2F.webp']]) assert.equal(parsePhoto('800', seg), null);
  assert.equal(fitSrcSet('/sample-photos/suv.jpg'), undefined);
  assert.equal(fitSrcSet('https://x.test/a.jpg'), undefined);
  assert.deepEqual(parseFit('800', ['partners', 'v1', '85c9.jpg.webp']), { w: 800, path: 'partners/v1/85c9.jpg' });
  assert.equal(parseFit('801', ['partners', 'v1', '85c9.jpg.webp']), null);
  assert.equal(parseFit('800', ['..', 'secret.jpg.webp']), null);
  assert.equal(parseFit('800', ['partners', 'v1', '85c9.jpg']), null);
  assert.equal(parseFit('800', ['partners', 'v1', 'x.sql.webp']), null);
});

test('REQ-1059: the phone memory budget of /cars fails a full-size photo, drive-off layers before a tap, and too much in all', async () => {
  // @ts-expect-error a plain .mjs script without types
  const { verdict, MAX_MP, BUDGET_MB } = await import('../../scripts/phone-memory.mjs');
  assert.deepEqual(verdict({ images: [{ src: 'a', nat: '1200x1600', mp: 1.92 }], driveLayers: 0, decodedMB: 300 }), []);
  const live = verdict({ images: [{ src: '/partners/x.jpg', nat: '4284x5712', mp: 24.5 }], driveLayers: 35, decodedMB: 2565 });
  assert.equal(live.length, 3);
  assert.match(live[0], new RegExp(`above ${MAX_MP} MP`));
  assert.match(live[2], new RegExp(`budget ${BUDGET_MB} MB`));
  assert.deepEqual(verdict({ images: [], driveLayers: 0, decodedMB: 0, crashes: ['sort price'] }), ['the page broke after sort price']);
  // REQ-318: a card wider than the phone (Dec 22: 416 px on a 375 px screen)
  assert.deepEqual(verdict({ images: [], driveLayers: 0, decodedMB: 0, over: 61 }), ['a car card passes the right edge of the phone by 61 px']);
  // REQ-939: a public form without its security check fails the daily audit
  const f = { images: [], driveLayers: 0, decodedMB: 0 };
  assert.deepEqual(verdict({ ...f, form: { asked: true, drawn: false } }), ['the contact form did not get its security check']);
  assert.deepEqual(verdict({ ...f, form: { asked: true, drawn: true } }), []);
});

// REQ-1160: every side cutout is a pull-to-refresh mover (no cap of 24); front angles are not
import { moverUrl, moversOf } from './movers.ts';
import type { SiteCutout } from './slot-cars.ts';

test('every side cutout becomes a mover, past 24, and a front cutout does not', () => {
  const side = Array.from({ length: 150 }, (_, i) => ({ vehicle_id: `v${i}`, path: `c/${i}.webp`, width: 1600, height: 700, facing: 'left', shot: 'left' }) as unknown as SiteCutout);
  const front = [{ vehicle_id: 'f', path: 'c/f.webp', width: 1600, height: 900, facing: 'left', shot: 'front_left' } as unknown as SiteCutout];
  // REQ-318: the pull's car is the small copy, never the full file
  assert.equal(moverUrl('site/cutouts/895ee80c-5e4b-4092-9745-e2843664a135/left-cut-4e273b.png', 'https://x.test', (p) => `/p/${p}`), 'https://x.test/cutout/480/site/cutouts/895ee80c-5e4b-4092-9745-e2843664a135/left-cut-4e273b.png');
  assert.equal(moverUrl('other/a.png', 'https://x.test', (p) => `/p/${p}`), '/p/other/a.png');
  const m = moversOf([...side, ...front], (p) => `/p/${p}`);
  assert.equal(m.length, 150);
  assert.equal(m[149]!.url, '/p/c/149.webp');
});

// REQ-1193 (folded here for the unit file budget): the public fleet API's output

const fleetCar = (o: Partial<FleetIn> = {}): FleetIn => ({
  slug: 'a-b', path: '/cars/a-b', canonical_path: '/cars/a-b', year: 2023, make: 'Kia', model: 'Seltos', trim: null, colour: 'Grey', class: 'suv',
  body_style: 'suv', seats: 5, transmission: 'automatic', fuel: 'gas', home_area: 'Toronto', car_code: 'CC-7F3A', taking_requests: true,
  daily_rate_cents: 6500, weekly_rate_cents: 0, monthly_rate_cents: 180000, km_allowance_per_day: 200, deposit_cents: 50000,
  cover: { path: 'x/1.jpg', alt: 'Kia' }, updated_at: null, ...o
});
test('fleet api: a car carries the ref tag and no private field', () => {
  const o = fleetOut([fleetCar()], 'https://carmacars.ca', (p) => `https://p/${p}`, 'boook')[0]!;
  assert.equal(o.url, 'https://carmacars.ca/cars/a-b?ref=boook');
  assert.equal(o.id, 'CC-7F3A');
  assert.equal(o.weekly_cad, null);
  assert.equal(o.monthly_cad, 1800);
  assert.deepEqual(Object.keys(o).filter((k) => /plate|vin|owner|fleet/.test(k)), []);
});
test('fleet api: sample cars and cars not taking requests are left out', () => {
  assert.equal(fleetOut([fleetCar({ is_sample: true }), fleetCar({ taking_requests: false }), fleetCar({ daily_rate_cents: 0 })], 'https://x', (p) => p, null).length, 0);
});
test('fleet api: only boook and ajar may ask for a ref', () => {
  assert.equal(refOf('ajar'), 'ajar');
  assert.equal(refOf('evil'), null);
  assert.equal(refOf(null), null);
});

test('REQ-1333: a public picture without alt text, over 200 KB, not WebP, unnamed or closed to crawlers is a problem', async () => {
  const { altProblems, fileProblem, imagesOf } = await import('../features/seo/image-audit.ts');
  const a = '/photos/1200/partners/v1/85c9.jpg/2015-cadillac-cts.webp', room = '/photos/1800/site/cutouts/r.plate.jpg/car-rental-studio.webp';
  const imgs = imagesOf(`<img src="${a}" srcSet="/photos/480/x.jpg/y.webp 480w, ${a} 1200w" alt="2015 Cadillac CTS"/><img alt="" src="${a}"/><img alt="" src="${room}"/><img src="/brand/x.svg"><img src="data:x" alt="">`);
  assert.deepEqual(altProblems(imgs), ['/brand/x.svg: no alt text']);
  assert.deepEqual(altProblems(imagesOf(`<img alt="" src="${a}">`)), [`${a}: no alt text`]);
  const ok = { status: 200, type: 'image/webp', bytes: 90_000 };
  assert.equal(fileProblem(a, ok), null);
  assert.equal(fileProblem('/brand/logo.svg', { ...ok, type: 'image/svg+xml' }), null);
  assert.match(fileProblem(a, { ...ok, bytes: 200_001 })!, /over 200/);
  assert.match(fileProblem('/api/photo-fit/480/a.jpg.webp', ok)!, /closed to crawlers/);
  assert.match(fileProblem('https://x.test/storage/v1/object/public/vehicle-public/vehicles/a/2015-cadillac.jpg', { ...ok, type: 'image/jpeg' })!, /not our WebP/);
  assert.equal(fileProblem('/storage/v1/object/public/vehicle-public/site/logo-1.svg', { ...ok, type: 'image/svg+xml' }), null);
  assert.match(fileProblem('/x/IMG_1234.webp', ok)!, /says nothing/);
  assert.match(fileProblem('/x/1800f469d3851ce7a485ce0d.webp', ok)!, /says nothing/);
});

test('REQ-1334: a listing a server can read is right, gone or without our link; anything else is left to a person', async () => {
  const { readPresence } = await import('../features/web-presence/check.ts');
  const page = (kind: string, status: number, html: string) => readPresence({ kind, status, html, phone: '2895550199', postal: 'M5V 2T6' }).result;
  const words = '<p>' + 'Our partners and friends in Toronto. '.repeat(30) + '</p>';
  assert.equal(page('directory', 200, '<a href="https://carmacars.ca">site</a> (289) 555-0199, Toronto M5V2T6'), 'same');
  assert.equal(page('directory', 200, '<a href="https://carmacars.ca">site</a> (289) 555-0199, Toronto M5V 9Z9'), 'unreadable');
  assert.equal(page('backlink', 200, `${words}<a href="https://www.carmacars.ca/">CarmaCars</a>`), 'same');
  assert.equal(page('backlink', 200, words), 'no_link');
  assert.equal(page('backlink', 200, '<div id="root"></div><script>carmacars.ca</script>'), 'unreadable');
  assert.equal(page('profile', 404, ''), 'gone');
  assert.equal(page('profile', 403, 'robot check'), 'unreadable');
});
test('REQ-1323: the old address of a photo made again leads to the photo in its place, and one taken down leads nowhere', () => {
  const car = '420699ba-86d9-4507-ac06-ea090d145fee'; const v = `vehicles/${car}/2020-mercedes-benz-a-class`;
  const now = [`${v}-left-32b8d286-rc21f699.jpg`, `${v}-front-043e6449-v2-r459212f3-cfc4018.jpg`, `vehicles/${car}/0209cea7ce9789c750adb961-c5807e0.jpg`];
  assert.equal(photoNow(`${v}-front-043e6449-v1-r45aaaaaa-800.jpg`, now), now[1], 'its plate was covered');
  assert.equal(photoNow(`${v}-left-99999999.jpg`, now), now[0], 'the same view, drawn again');
  assert.equal(photoNow(`partners/${car}/0209cea7ce9789c750adb961.webp`, now), now[2], 'a partner photo, covered');
  assert.equal(photoNow(`${v}-trunk-12345678.jpg`, now), null, 'taken down: it stays down');
  assert.equal(photoNow(now[0]!, now), null, 'never sent to itself');
  assert.equal(photoNow(`partners/${car.replace('4', '5')}/0209cea7ce9789c750adb961.webp`, now), null, 'never another car');
  assert.equal(photoNow(`vehicles/${car}/work/a-mask.png`, now), null);
  assert.match(readFileSync(new URL('../../../infra/vps/web/site.caddy', import.meta.url), 'utf8'), /@gone status 400 404\s+handle_response @gone \{\s+rewrite \* \/api\/photo-now\{http\.request\.orig_uri\.path\}/);
});
