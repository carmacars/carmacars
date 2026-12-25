// REQ-1123: the site the widget checks run against (sim-widgets.mjs on the iPhone Simulator, android-widgets.mjs on the Android
// emulator): saved answers of a local test Admin, and a glance the website's own code makes from invented bookings.
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { glanceView } from '../../../web/src/features/glance/model.ts';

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
export const show = (who) => { API['GET /glance'] = { ok: true, data: glanceView({ now: new Date().toISOString(), ...people[who] }) }; };
show('admin');
export const site = createServer((req, res) => {
  if (req.url === '/car.webp') { res.writeHead(200, { 'content-type': 'image/webp' }); res.end(readFileSync(path.join(import.meta.dirname, 'widget-check/car.webp'))); return; }
  const a = API[`${req.method} ${new URL(req.url, 'http://x').pathname.replace('/api/m/v1', '')}`];
  res.writeHead(a ? 200 : 404, { 'content-type': 'application/json' }); res.end(JSON.stringify(a ?? { ok: false, code: 'not_found', message: 'Not in this check.' }));
}).listen(3000);
