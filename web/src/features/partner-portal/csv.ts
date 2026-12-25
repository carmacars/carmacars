// REQ-989 (6433): a partner's spreadsheet of cars (CSV) read into rows for server_partner_portal('cars_import'). Pure (the app
// reads the same columns). Columns by header name, any order: plate, vin, year, make, model, colour, daily, three_day, weekly
// (prices in dollars a day). The database checks each row again; this only reads the file: the good rows go in, each bad row is named with its reason.
export const PARTNER_CSV_COLUMNS = ['plate', 'vin', 'year', 'make', 'model', 'colour', 'daily', 'three_day', 'weekly'] as const;
export const PARTNER_CSV_MAX = 200;

export interface PartnerCsvRow {
  row: number; plate: string | null; vin: string | null; year: number; make: string; model: string; colour: string | null;
  daily_cents: number; multi_day_cents: number | null; long_term_cents: number | null;
}

/** One CSV line into cells (quotes, doubled quotes, commas inside quotes). */
function cells(line: string): string[] {
  const out: string[] = [];
  let cur = '';
  let q = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (q) {
      if (c === '"' && line[i + 1] === '"') { cur += '"'; i++; } else if (c === '"') q = false; else cur += c;
    } else if (c === '"') q = true;
    else if (c === ',') { out.push(cur.trim()); cur = ''; } else cur += c;
  }
  out.push(cur.trim());
  return out;
}

const money = (s: string): number | null | 'bad' => {
  const t = s.replace(/[$,\s]/g, '');
  if (!t) return null;
  const n = Number(t);
  return Number.isFinite(n) && n > 0 && n < 100000 ? Math.round(n * 100) : 'bad';
};

export function parsePartnerCsv(text: string): { rows: PartnerCsvRow[]; bad: Array<{ row: number; error: string }> } | { error: string } {
  const lines = text.replace(/^﻿/, '').split(/\r?\n/).filter((l) => l.trim() !== '');
  if (lines.length < 2) return { error: 'The file needs a header line and at least one car.' };
  const head = cells(lines[0]!).map((h) => h.toLowerCase().replace(/[^a-z_]/g, '').replace(/^color$/, 'colour').replace(/^threeday$/, 'three_day'));
  const at = (k: string) => head.indexOf(k);
  for (const k of ['year', 'make', 'model', 'daily']) if (at(k) < 0) return { error: `The header line needs a "${k}" column.` };
  if (at('plate') < 0 && at('vin') < 0) return { error: 'The header line needs a "plate" or a "vin" column.' };
  if (lines.length - 1 > PARTNER_CSV_MAX) return { error: `Up to ${PARTNER_CSV_MAX} cars at a time: split the file.` };
  const rows: PartnerCsvRow[] = [];
  const bad: Array<{ row: number; error: string }> = [];
  for (let i = 1; i < lines.length; i++) {
    const c = cells(lines[i]!);
    const get = (k: string) => (at(k) >= 0 ? (c[at(k)] ?? '').trim() : '');
    const n = i + 1;
    const plate = get('plate').toUpperCase() || null;
    const vin = get('vin').toUpperCase() || null;
    if (!plate && !vin) { bad.push({ row: n, error: 'Enter the plate or the VIN.' }); continue; }
    if (vin && !/^[A-HJ-NPR-Z0-9]{17}$/.test(vin)) { bad.push({ row: n, error: 'A VIN has 17 letters and numbers (no I, O or Q).' }); continue; }
    const year = Number(get('year'));
    if (!(Number.isInteger(year) && year >= 1980 && year <= 2100)) { bad.push({ row: n, error: 'Enter the model year.' }); continue; }
    const make = get('make'); const model = get('model');
    if (!make || !model) { bad.push({ row: n, error: 'Enter the make and the model.' }); continue; }
    const daily = money(get('daily')); const multi = money(get('three_day')); const long = money(get('weekly'));
    if (daily == null || daily === 'bad') { bad.push({ row: n, error: 'Enter the price a day in dollars.' }); continue; }
    if (multi === 'bad' || long === 'bad') { bad.push({ row: n, error: 'A price is not an amount in dollars.' }); continue; }
    rows.push({ row: n, plate, vin, year, make, model, colour: get('colour') || null, daily_cents: daily, multi_day_cents: multi, long_term_cents: long });
  }
  return { rows, bad };
}

/** The VINs pasted or in a file: every 17-character VIN once, and what was not read (a header word is not a mistake). */
export function readVinList(text: string): { vins: string[]; skipped: string[] } {
  const words = text.split(/[^A-Za-z0-9]+/).filter(Boolean).map((w) => w.toUpperCase());
  const good = (w: string) => /^[A-HJ-NPR-Z0-9]{17}$/.test(w) && /\d/.test(w);
  const vins = [...new Set(words.filter(good))];
  // one entry a line, or one a cell: a line without a VIN is one the partner meant as a car
  const skipped = text.replace(/^\uFEFF/, '').split(/\r?\n/).map((l) => l.trim()).filter((l, i) => /[A-Za-z0-9]/.test(l) && !l.toUpperCase().split(/[^A-Z0-9]+/).some(good) && !(i === 0 && /\bvins?\b/i.test(l)));
  const inLine = words.filter((w) => !good(w) && w.length >= 11 && w.length <= 24 && /\d/.test(w) && !skipped.some((l) => l.toUpperCase().includes(w)));
  return { vins, skipped: [...skipped.map((l) => l.slice(0, 40)), ...inLine] };
}
