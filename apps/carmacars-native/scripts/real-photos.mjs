#!/usr/bin/env node
// REQ-1323 (the owner, Dec 25: headers are judged on Simulator pictures with car photos): the sample cars of a local database take the
// photo of the same make and model from the public car list, the pictures anyone sees on /cars. Only a local database is
// changed (local-people.mjs refuses any other). answers.mjs passes these addresses on and keeps them.
//   DATABASE_URL=... node scripts/real-photos.mjs
import { sql } from './local-people.mjs';

const words = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').split(' ').filter(Boolean);
const live = (await (await fetch('https://carmacars.ca/api/m/v1/book/fleet')).json()).data.cars
  .map((c) => ({ make: c.make_name.toLowerCase(), is: words(`${c.make} ${c.model} ${c.trim ?? ''}`), body: c.body_style, at: /\/vehicle-public\/(vehicles\/.+)$/.exec(c.cover?.url ?? '')?.[1] })).filter((c) => c.at);
const cars = await sql`select id, make, model, coalesce(trim, '') as trim from vehicles`;
let n = 0;
for (const v of cars) {
  const is = words(`${v.make} ${v.model} ${v.trim}`); const model = words(v.model)[0];
  const best = live.filter((c) => c.make === v.make.toLowerCase() && c.is.includes(model)).map((c) => ({ c, s: c.is.filter((w) => is.includes(w)).length })).sort((a, b) => b.s - a.s)[0]?.c;
  if (!best) continue;
  await sql`update vehicle_photos set processed_path = ${best.at}, variants = '[]'::jsonb where vehicle_id = ${v.id} and (is_cover or shot_type in ('left', 'front_left', 'side', 'right'))`; n++;
}
console.log(`${n} of ${cars.length} sample cars have a real photo`);
await sql.end();
