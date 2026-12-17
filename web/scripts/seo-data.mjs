// The seo-data import (release 35, part M; migration 1100; .github/workflows/seo-data.yml): downloads the sourced page
// data on the runner and writes it as chunk files for public.server_seo_data_load, which the workflow loads through the
// existing database path (scripts/deploy/sb.sh). Nothing is committed: the data lives in the database only.
//
//   OUT=<dir> node --experimental-strip-types web/scripts/seo-data.mjs gtfs            the agencies' GTFS stops (FEEDS below)
//   OUT=<dir> node --experimental-strip-types web/scripts/seo-data.mjs osm             hotels from OpenStreetMap (Overpass)
//   OUT=<dir> TARGETS=<file> node ... seo-data.mjs specs                               fueleconomy.gov and NHTSA, for the targets
//   OUT=<dir> CSV_URL=<https url> KIND=specs|maintenance node ... seo-data.mjs csv     a curated spec or cost table
//   OUT=<dir> node ... seo-data.mjs parking                                           parking lots and street parking (OpenStreetMap)
//   OUT=<dir> TARGETS=<file> node ... seo-data.mjs wikidata                           production years, plants, units built (Wikidata)
// Release 36 (2001): specs also reads vPIC's Canadian specifications, NHTSA's recall campaigns and complaints, and
// Transport Canada's recalls.
//
// Each chunk file is {kind, rows, prune?}. A feed or an answer that fails is reported and skipped: the run goes on.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { chunks, complaintRows, curatedSpecRows, fuelEconomyRows, gtfsStops, osmHotels, osmParking, parseCsv, ratingRows, recallItemRows, recallRow, tcRecallRows, vpicCanadaRows, wikidataMakeQuery, wikidataRows } from '../src/features/seo/seo-data.ts';

const OUT = process.env.OUT ?? 'seo-data-out';
const UA = 'Mozilla/5.0 (compatible; CarmaCarsDataImport/1.0; +https://carmacars.ca)';
const NOW = new Date().toISOString();
fs.mkdirSync(OUT, { recursive: true });
let n = 0;
const write = (kind, rows, prune) => {
  const parts = chunks(rows);
  parts.forEach((c, i) => { fs.writeFileSync(path.join(OUT, `${String(++n).padStart(4, '0')}-${kind}.json`), JSON.stringify({ kind, rows: c, ...(prune && i === parts.length - 1 ? { prune } : {}) })); });
  console.log(`::notice title=seo-data::${kind}: ${rows.length} rows in ${parts.length} files`);
};
// A busy or rate-limiting server (403, 429, 5xx) is retried with a growing pause, four tries: NHTSA's gateway answered 403
// to a run that sent many calls at once (Dec 6: recalls and ratings of 9 models were skipped), and the answer is temporary.
const RETRY = new Set([403, 429, 500, 502, 503, 504]);
const send = async (url, opt = {}) => {
  let r;
  for (let i = 0; i < 4; i++) {
    r = await fetch(url, { ...opt, headers: { 'user-agent': UA, accept: 'application/json, text/plain, */*', ...(opt.headers ?? {}) }, signal: AbortSignal.timeout(180_000) });
    if (r.ok || !RETRY.has(r.status) || i === 3) return r;
    await new Promise((res) => setTimeout(res, [3_000, 10_000, 30_000][i] + Math.random() * 2_000));
  }
  return r;
};
const get = async (url, opt = {}) => {
  const r = await send(url, opt);
  if (!r.ok) throw new Error(`${r.status} ${url}`);
  return r;
};

// NHTSA answers HTTP 400 with a valid body (Count 0, empty results) when a model year has no recalls or complaints.
// That is data, not a failure (REQ-678, Dec 5: the 2025 feed was listed as failed for this reason).
const getData = async (url, opt = {}) => {
  const r = await send(url, opt);
  if (r.ok) return r.json();
  if (r.status === 400) { try { const j = await r.json(); if (j && (Array.isArray(j.results) || Array.isArray(j.Results) || j.Count === 0)) return j; } catch { /* not JSON */ } }
  throw new Error(`${r.status} ${url}`);
};
// Overpass answers 502/504 when busy: try each public mirror, three rounds, with a growing pause.
const OVERPASS = ['https://overpass-api.de/api/interpreter', 'https://overpass.kumi.systems/api/interpreter', 'https://overpass.private.coffee/api/interpreter'];
const overpass = async (q) => {
  let last;
  for (let round = 0; round < 3; round++) {
    for (const u of OVERPASS) {
      try { return await (await get(u, { method: 'POST', body: new URLSearchParams({ data: q }) })).json(); } catch (e) { last = e; }
    }
    await new Promise((r) => setTimeout(r, 15_000 * (round + 1)));
  }
  throw last;
};

// Runs fn over items with a few at a time, and stops taking new items at the deadline (the workflow's time budget),
// so a load of every model year ends cleanly and writes what it has (REQ-678: widen the load to all model years).
const pool = async (items, size, fn) => {
  let i = 0, skipped = 0;
  const DEADLINE = Date.now() + Number(process.env.LOAD_MINUTES ?? 40) * 60_000; // per call: specs and specs2 each get the budget
  await Promise.all(Array.from({ length: size }, async () => {
    while (i < items.length) { const t = items[i++]; if (Date.now() > DEADLINE) { skipped++; continue; } await fn(t); }
  }));
  if (skipped) console.log(`::warning title=seo-data::time budget reached, ${skipped} targets left for the next run`);
};
const WORKERS = Number(process.env.LOAD_WORKERS ?? 6);

// The official GTFS feeds. "ckan:" resolves the Toronto open data package to its GTFS zip on each run.
const FEEDS = [
  { agency: 'GO Transit', url: 'https://assets.metrolinx.com/raw/upload/Documents/Metrolinx/Open%20Data/GO-GTFS.zip', licence: 'Metrolinx Open Data Licence', page: 'https://www.metrolinx.com/en/about-us/open-data' },
  { agency: 'TTC', url: 'ckan:ttc-routes-and-schedules', licence: 'Open Government Licence - Toronto', page: 'https://open.toronto.ca/dataset/ttc-routes-and-schedules/' },
  { agency: 'MiWay', url: 'https://www.miapp.ca/GTFS/google_transit.zip', licence: 'City of Mississauga Open Data Licence', page: 'https://www.mississauga.ca/miway-transit/developer-download/' },
  { agency: 'YRT', url: 'https://www.yrt.ca/google/google_transit.zip', licence: 'York Region Open Data Licence', page: 'https://www.yrt.ca/en/about-us/open-data.aspx' },
  { agency: 'Brampton Transit', url: 'https://www.arcgis.com/sharing/rest/content/items/a355aabd5a8c490186bdce559c9c75fb/data', licence: 'City of Brampton Open Data Licence', page: 'https://geohub.brampton.ca/' },
  { agency: 'DRT', url: 'https://maps.durham.ca/OpenDataGTFS/GTFS_Durham_TXT.zip', licence: 'Region of Durham Open Data Licence', page: 'https://opendata.durham.ca/' }
];

async function ckanZip(id) {
  const j = await (await get(`https://ckan0.cf.opendata.inter.prod-toronto.ca/api/3/action/package_show?id=${encodeURIComponent(id)}`)).json();
  const res = (j?.result?.resources ?? []).find((r) => /\.zip($|\?)/i.test(r.url ?? '') || /zip/i.test(r.format ?? ''));
  if (!res) throw new Error(`no zip in ${id}`);
  return res.url;
}

async function gtfs() {
  for (const f of FEEDS) {
    try {
      const url = f.url.startsWith('ckan:') ? await ckanZip(f.url.slice(5)) : f.url;
      const buf = Buffer.from(await (await get(url)).arrayBuffer());
      const zip = path.join(OUT, 'feed.zip');
      fs.writeFileSync(zip, buf);
      const text = execFileSync('unzip', ['-p', zip, 'stops.txt'], { maxBuffer: 256 * 1024 * 1024 }).toString('utf8');
      fs.rmSync(zip);
      const rows = gtfsStops(f, parseCsv(text), NOW);
      write('pois', rows, { source: 'gtfs', agency: f.agency, before: NOW });
    } catch (e) { console.log(`::warning title=seo-data::${f.agency} GTFS skipped (${e instanceof Error ? e.message : e})`); }
  }
}

async function osm() {
  // the Toronto area and around (the delivery area with margin): named hotels and motels, nodes and buildings
  const q = '[out:json][timeout:180];(nwr["tourism"~"^(hotel|motel)$"]["name"](43.30,-80.30,44.40,-78.60););out center tags;';
  try {
    const j = await overpass(q);
    write('pois', osmHotels(j, NOW), { source: 'osm', agency: '', before: NOW, kinds: ['hotel'] });
  } catch (e) { console.log(`::warning title=seo-data::OpenStreetMap hotels skipped (${e instanceof Error ? e.message : e})`); }
}

async function specs() {
  const targets = JSON.parse(fs.readFileSync(process.env.TARGETS ?? 'targets.json', 'utf8'));
  const rows = [];
  await pool(targets.slice(0, Number(process.env.MAX_TARGETS ?? 400)), WORKERS, async (t) => {
    const q = `year=${t.year}&make=${encodeURIComponent(t.make)}&model=${encodeURIComponent(t.model)}`;
    try {
      const menu = await (await get(`https://www.fueleconomy.gov/ws/rest/vehicle/menu/options?${q}`, { headers: { accept: 'application/json' } })).json();
      const items = [menu?.menuItem ?? []].flat().slice(0, 6);
      for (const it of items) {
        const v = await (await get(`https://www.fueleconomy.gov/ws/rest/vehicle/${encodeURIComponent(it.value)}`, { headers: { accept: 'application/json' } })).json();
        rows.push(...fuelEconomyRows({ ...v, model: it.text ?? v.model }, t, NOW));
      }
    } catch (e) { console.log(`::warning title=seo-data::fueleconomy.gov ${t.year} ${t.make} ${t.model} skipped (${e instanceof Error ? e.message : e})`); }
    try {
      const r = await getData(`https://api.nhtsa.gov/recalls/recallsByVehicle?make=${encodeURIComponent(t.make)}&model=${encodeURIComponent(t.model)}&modelYear=${t.year}`);
      const row = recallRow(r, t, NOW); if (row) rows.push(row);
    } catch (e) { console.log(`::warning title=seo-data::NHTSA recalls ${t.year} ${t.make} ${t.model} skipped (${e instanceof Error ? e.message : e})`); }
    try {
      const list = await (await get(`https://api.nhtsa.gov/SafetyRatings/modelyear/${t.year}/make/${encodeURIComponent(t.make)}/model/${encodeURIComponent(t.model)}`)).json();
      const id = list?.Results?.[0]?.VehicleId;
      if (id) { const r = await (await get(`https://api.nhtsa.gov/SafetyRatings/VehicleId/${id}`)).json(); rows.push(...ratingRows(r?.Results?.[0] ?? {}, t, NOW)); }
    } catch (e) { console.log(`::warning title=seo-data::NHTSA ratings ${t.year} ${t.make} ${t.model} skipped (${e instanceof Error ? e.message : e})`); }
  });
  write('specs', rows);
}

// release 36 (2001): the Canadian dimensions, recall campaigns, owner complaints and Transport Canada's recalls
async function specs2() {
  const targets = JSON.parse(fs.readFileSync(process.env.TARGETS ?? 'targets.json', 'utf8'));
  const rows = [];
  const tryGet = async (what, t, fn) => { try { await fn(); } catch (e) { console.log(`::warning title=seo-data::${what} ${t.year} ${t.make} ${t.model} skipped (${e instanceof Error ? e.message : e})`); } };
  await pool(targets.slice(0, Number(process.env.MAX_TARGETS ?? 400)), WORKERS, async (t) => {
    const m = encodeURIComponent(t.make), md = encodeURIComponent(t.model);
    await tryGet('vPIC', t, async () => rows.push(...vpicCanadaRows(await (await get(`https://vpic.nhtsa.dot.gov/api/vehicles/GetCanadianVehicleSpecifications/?Year=${t.year}&Make=${m}&Model=${md}&units=Metric&format=json`)).json(), t, NOW)));
    await tryGet('NHTSA recall campaigns', t, async () => rows.push(...recallItemRows(await getData(`https://api.nhtsa.gov/recalls/recallsByVehicle?make=${m}&model=${md}&modelYear=${t.year}`), t, NOW)));
    await tryGet('NHTSA complaints', t, async () => rows.push(...complaintRows(await getData(`https://api.nhtsa.gov/complaints/complaintsByVehicle?make=${m}&model=${md}&modelYear=${t.year}`), t, NOW)));
    await tryGet('Transport Canada recalls', t, async () => rows.push(...tcRecallRows(await (await get(`https://data.tc.gc.ca/v1.3/api/eng/vehicle-recall-database/recall/make-name/${m}/model-name/${md}/year-range/${t.year}-${t.year}`, { headers: { accept: 'application/json' } })).json(), t, NOW)));
  });
  write('specs', rows);
}

async function wikidata() {
  const targets = JSON.parse(fs.readFileSync(process.env.TARGETS ?? 'targets.json', 'utf8')).slice(0, Number(process.env.MAX_TARGETS ?? 400));
  const rows = [];
  for (const make of [...new Set(targets.map((t) => t.make))]) {
    try {
      const j = await (await get(`https://query.wikidata.org/sparql?format=json&query=${encodeURIComponent(wikidataMakeQuery(make))}`, { headers: { accept: 'application/sparql-results+json' } })).json();
      rows.push(...wikidataRows(j, targets.filter((t) => t.make === make), NOW));
    } catch (e) { console.log(`::warning title=seo-data::Wikidata ${make} skipped (${e instanceof Error ? e.message : e})`); }
    await new Promise((r) => setTimeout(r, 1500));
  }
  write('specs', rows);
}

async function parking() {
  // public lots and garages (named, or 20 spaces or more) and streets with parking lanes, in the delivery area with margin
  const q = '[out:json][timeout:300];(nwr["amenity"="parking"](43.30,-80.30,44.40,-78.60);way["highway"]["name"]["parking:both"](43.30,-80.30,44.40,-78.60);way["highway"]["name"]["parking:right"](43.30,-80.30,44.40,-78.60);way["highway"]["name"]["parking:left"](43.30,-80.30,44.40,-78.60);way["highway"]["name"]["parking:lane:both"](43.30,-80.30,44.40,-78.60);way["highway"]["name"]["parking:lane:right"](43.30,-80.30,44.40,-78.60););out center tags;';
  try {
    const j = await overpass(q);
    write('pois', osmParking(j, NOW), { source: 'osm', agency: '', before: NOW, kinds: ['parking_lot', 'street_parking'] });
  } catch (e) { console.log(`::warning title=seo-data::OpenStreetMap parking skipped (${e instanceof Error ? e.message : e})`); }
}

async function csv() {
  const url = process.env.CSV_URL ?? '';
  if (!/^https:\/\//.test(url)) { console.log('::notice title=seo-data::no CSV_URL: nothing to load'); return; }
  const rows = parseCsv(await (await get(url)).text());
  if (process.env.KIND === 'maintenance') {
    const ok = rows.filter((r) => r.segment && /^\d+$/.test(r.per_year_cents ?? '') && /^\d+$/.test(r.per_10k_km_cents ?? '') && (r.assumptions ?? '').length >= 20 && r.source && /^https:\/\//.test(r.source_url ?? ''))
      .map((r) => ({ make: r.make ?? '', segment: r.segment, per_year_cents: Number(r.per_year_cents), per_10k_km_cents: Number(r.per_10k_km_cents), assumptions: r.assumptions, source: r.source, source_url: r.source_url, fetched_at: r.fetched_at || NOW }));
    console.log(`::notice title=seo-data::maintenance: ${ok.length} rows kept, ${rows.length - ok.length} refused (missing a value or its source)`);
    write('maintenance', ok);
  } else {
    const r = curatedSpecRows(rows, NOW);
    console.log(`::notice title=seo-data::specs CSV: ${r.rows.length} rows kept, ${r.rejected} refused (missing a value or its source)`);
    write('specs', r.rows);
  }
}

const cmd = process.argv[2];
if (cmd === 'gtfs') await gtfs();
else if (cmd === 'osm') await osm();
else if (cmd === 'specs') { await specs(); await specs2(); }
else if (cmd === 'wikidata') await wikidata();
else if (cmd === 'parking') await parking();
else if (cmd === 'csv') await csv();
else { console.error('usage: seo-data.mjs gtfs|osm|parking|specs|wikidata|csv'); process.exit(2); }
