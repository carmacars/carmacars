#!/usr/bin/env node
// REQ-572: loads the other names of places (alt-names.json from build.mjs) after the places are in. One transaction of
// CHUNK places at a time through public.server_places_alt_names_apply (migration 5930), gentle on the database like load.mjs.
//
//   DATABASE_URL=... node scripts/places/alt-names.mjs --in <build out dir> [--chunk 2000] [--pause-ms 500] [--max-active 6]
import fs from 'node:fs';
import path from 'node:path';
import postgres from 'postgres';
import { beforeBatch } from '../../src/lib/import-pace.ts';

const arg = (k, d = null) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const IN = arg('--in', path.join(process.cwd(), '.places-out'));
const url = process.env.DATABASE_URL;
if (!url) { console.error('DATABASE_URL is required'); process.exit(2); }
const file = path.join(IN, 'alt-names.json');
if (!fs.existsSync(file)) { console.log('alt names: no alt-names.json, nothing to load'); process.exit(0); }
const all = Object.entries(JSON.parse(fs.readFileSync(file, 'utf8')));
const CHUNK = Number(arg('--chunk', '2000'));
const pace = { pauseMs: Number(arg('--pause-ms', '500')), maxActive: Number(arg('--max-active', '6')), log: (l) => console.log(`pace: ${l}`) };
const sql = postgres(url, { max: 1, onnotice: () => {}, connection: { statement_timeout: 0, application_name: 'carmacars places alt names' } });
let updated = 0;
try {
  for (let i = 0; i < all.length; i += CHUNK) {
    await beforeBatch(async () => (await sql`select app.db_busy() as b`)[0].b, pace);
    const rows = all.slice(i, i + CHUNK).map(([src_id, names]) => ({ src_id: Number(src_id), names }));
    const [{ n }] = await sql`select public.server_places_alt_names_apply(${sql.json(rows)}) as n`;
    updated += Number(n);
  }
  console.log(`alt names: ${all.length} places with other names, ${updated} updated`);
} finally { await sql.end({ timeout: 5 }); }
