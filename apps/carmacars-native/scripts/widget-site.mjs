// REQ-1123: the site the widget checks run against (sim-widgets.mjs on the iPhone Simulator, android-widgets.mjs on the Android
// emulator): saved answers of a local test Admin, and a glance the website's own code makes from invented bookings.
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { answer } from './sign-sample.mjs';
import { glanceForApp, glanceView } from '../../../web/src/features/glance/model.ts';

// what the app reads: the saved answers of a local test Admin, with the check-in moved to two hours from now
const API = JSON.parse(readFileSync(path.join(import.meta.dirname, 'widget-check/api.json'), 'utf8'));
// the glance itself is made by the site's own code from invented bookings, one per kind of person
const at = (h) => new Date(Date.now() + h * 3600_000).toISOString();
const R = { admin: false, staff: false, owner: false, renter: false };
const hand = (booking_number, kind, h, vehicle, late = false) => ({ booking_number, kind, at: at(h), vehicle, late });
const hands = [hand('S-00021', 'return', -3, '2022 Honda Civic Touring', true), hand('S-00024', 'pickup', 2, '2022 Chrysler Pacifica Touring L'), hand('S-00025', 'return', 4, '2021 Ram 1500 Sport'), hand('S-00027', 'pickup', 6, '2023 Mercedes-Benz GLE 450')];
// REQ-1369: a real cutout for the cars, except one (its place shows the icon)
const car = { url: 'http://localhost:3000/car.webp', width: 480, height: 152 };
const base = { need: 9, handovers: hands, trip: null, earned: null, pics: { stage: car, cars: { 'S-00021': car, 'S-00024': car, 'S-00025': car, 'v:2021 Ram 1500 Sport': car } } };
const people = {
  admin: { ...base, roles: { ...R, admin: true }, dash: { requests: [{}, {}, {}], late: [1], rented: { on_rent: 23, not_recorded: 1 }, cash: { in_cents: 4_826_000 } }, paid: [64, 215, 410, 0, 90, 340, 120].map((d, i) => ({ at: at(-24 * i), cents: d * 1000 })) },
  staff: { ...base, roles: { ...R, staff: true } },
  sales: { ...base, handovers: [], roles: { ...R, staff: true }, sales: { active: 4, open_pool: 12, month: { won: 7 } } },
  owner: { ...base, handovers: null, roles: { ...R, owner: true }, earned: { cents: 124_000, final: false }, carsOut: ['2021 Ram 1500 Sport', '2022 Honda Civic'], ownerCars: 5,
    ownerTrips: [{ booking_number: 'S-1', vehicle_name: '2021 Ram 1500 Sport', status: 'on_rent', pickup_at: at(-48), return_at: at(70), days: 6 }, { booking_number: 'S-2', vehicle_name: '2023 Kia Carnival EX', status: 'confirmed', pickup_at: at(90), return_at: at(140), days: 3 }] },
  renter: { ...base, handovers: null, roles: { ...R, renter: true }, trip: { number: 'S-00024', car: '2022 Honda Civic Touring', label: 'Return in', until: at(27) }, rewards: { points: '1,240', tier: 'Silver', line: '260 points to Gold' } },
};
// REQ-1364: every card of the Dynamic Island, with a word it must say
const quiet = { need: 0, handovers: [], trip: null, earned: null };
const live = { shift: null, job: null, claim: null, offer: null, pay: null };
const mins = (m) => at(m / 60);
const staff = { ...quiet, roles: { ...R, staff: true } }; const renter = { ...quiet, roles: { ...R, renter: true } };
export const CARDS = {
  late: ['Late back', { ...quiet, roles: { ...R, admin: true }, handovers: [hands[0]] }],
  lead: ['Your renter lead', { ...staff, live: { ...live, claim: { id: 'l1', until: mins(14), owner: false } } }],
  job: ['Tracker install', { ...staff, live: { ...live, job: { id: 'j1', kind: 'tracker_install', at: mins(95), started: false, vehicle: '2021 Ram 1500 Sport', booking_number: null } } }],
  shift: ['On shift', { ...staff, live: { ...live, shift: { ends_at: at(5), jobs_left: 3 } } }],
  offer: ['Offer S-', { ...renter, live: { ...live, offer: { number: 'S-00031', vehicle: '2022 Honda Civic Touring', until: at(4) } } }],
  pay: ['Payment S-', { ...renter, live: { ...live, pay: { number: 'S-00031', vehicle: '2022 Honda Civic Touring', until: at(9) } } }],
  help: ['Accident', { ...renter, incident: { number: 'IN-1007', kind: 'accident', due_at: at(30) } }],
  return: ['Civic', { ...renter, trip: { number: 'S-00024', car: '2022 Honda Civic Touring', label: 'Return by 5:00 p.m.', until: at(-1) } }],
  owner: ['back soon', { ...quiet, handovers: null, roles: { ...R, owner: true }, carsOut: ['2021 Ram 1500 Sport'], ownerTrips: [{ booking_number: 'S-1', vehicle_name: '2021 Ram 1500 Sport', status: 'on_rent', pickup_at: at(-48), return_at: at(7) }] }],
};
// nobody's card: what is left on the Lock Screen then is a card that iOS ended (since Dec 25 an Admin has a card of their own)
people.none = { ...quiet, roles: { ...R, admin: true } };
for (const [k, [, g]] of Object.entries(CARDS)) people[`card-${k}`] = g;
// what this build gets from the website; a named card is drawn also while the website holds it back (an Admin's)
export const show = (who) => { const v = glanceView({ now: new Date().toISOString(), ...people[who] }); API['GET /glance'] = { ok: true, data: who.startsWith('card-') ? v : glanceForApp(v, '1.0.99 ios') }; };
show('admin');
/** what arrived of the photo the app sends (src/ui/tour.ts, tourUpload) */
export const upload = { bytes: null, text: 'no photo arrived', put: 'no licence picture arrived', ok: () => !!upload.bytes && upload.put.startsWith('arrived') };
const isJpeg = (b) => b[0] === 0xff && b[1] === 0xd8 && b.length > 5000;
export const site = createServer((req, res) => {
  if (req.method === 'PUT' && req.url === '/put-check') {
    const b = []; req.on('data', (d) => b.push(d)); req.on('end', () => { const all = Buffer.concat(b); upload.put = `${isJpeg(all) ? 'arrived' : 'NOT a picture'}: ${req.headers['content-type']} ${all.length} bytes`; res.writeHead(200); res.end(); });
    return;
  }
  if (req.method === 'POST' && req.url.endsWith('/field/jobs/upload-check/photos')) {
    const b = []; req.on('data', (d) => b.push(d)); req.on('end', async () => {
      try {
        const f = await new Response(Buffer.concat(b), { headers: { 'content-type': req.headers['content-type'] ?? '' } }).formData(); const p = f.get('file');
        const bytes = Buffer.from(await p.arrayBuffer()); const jpeg = isJpeg(bytes);
        if (jpeg) upload.bytes = bytes;
        upload.text = `${jpeg ? 'photo arrived' : 'NOT a photo'}: ${p.name} ${p.type} ${bytes.length} bytes, shot ${f.get('shot')}, seq ${f.get('seq')}`;
      } catch (e) { upload.text = `the form could not be read: ${e}`; }
      res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify(upload.bytes ? { ok: true, data: { key: 'k1' } } : { ok: false, code: 'invalid', message: upload.text }));
    });
    return;
  }
  if (req.url.startsWith('/api/m/v1/links/sign/')) {
    const b = []; req.on('data', (d) => b.push(d)); req.on('end', () => { const a = answer(req, Buffer.concat(b)); res.writeHead(a ? 200 : 404, { 'content-type': 'application/json' }); res.end(JSON.stringify(a ?? { ok: false, code: 'not_found', message: 'Not in this check.' })); });
    return;
  }
  if (req.url === '/car.webp') { res.writeHead(200, { 'content-type': 'image/webp' }); res.end(readFileSync(path.join(import.meta.dirname, 'widget-check/car.webp'))); return; }
  const a = API[`${req.method} ${new URL(req.url, 'http://x').pathname.replace('/api/m/v1', '')}`];
  res.writeHead(a ? 200 : 404, { 'content-type': 'application/json' }); res.end(JSON.stringify(a ?? { ok: false, code: 'not_found', message: 'Not in this check.' }));
}).listen(3000);
