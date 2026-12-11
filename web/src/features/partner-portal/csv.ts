// REQ-989 (6433): a partner's spreadsheet of cars (CSV) read into rows for server_partner_portal('cars_import'). Pure (the app
// reads the same columns). Columns by header name, any order: plate, vin, year, make, model, colour, daily, three_day, weekly
// (prices in dollars a day). The database checks each row again; this only reads the file and says what is wrong where.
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

export function parsePartnerCsv(text: string): { rows: PartnerCsvRow[] } | { error: string } {
  const lines = text.replace(/^﻿/, '').split(/\r?\n/).filter((l) => l.trim() !== '');
  if (lines.length < 2) return { error: 'The file needs a header line and at least one car.' };
  const head = cells(lines[0]!).map((h) => h.toLowerCase().replace(/[^a-z_]/g, '').replace(/^color$/, 'colour').replace(/^threeday$/, 'three_day'));
  const at = (k: string) => head.indexOf(k);
  for (const k of ['year', 'make', 'model', 'daily']) if (at(k) < 0) return { error: `The header line needs a "${k}" column.` };
  if (at('plate') < 0 && at('vin') < 0) return { error: 'The header line needs a "plate" or a "vin" column.' };
  if (lines.length - 1 > PARTNER_CSV_MAX) return { error: `Up to ${PARTNER_CSV_MAX} cars at a time: split the file.` };
  const rows: PartnerCsvRow[] = [];
  for (let i = 1; i < lines.length; i++) {
    const c = cells(lines[i]!);
    const get = (k: string) => (at(k) >= 0 ? (c[at(k)] ?? '').trim() : '');
    const n = i + 1;
    const plate = get('plate').toUpperCase() || null;
    const vin = get('vin').toUpperCase() || null;
    if (!plate && !vin) return { error: `Line ${n}: enter the plate or the VIN.` };
    if (vin && !/^[A-HJ-NPR-Z0-9]{17}$/.test(vin)) return { error: `Line ${n}: a VIN has 17 letters and numbers (no I, O or Q).` };
    const year = Number(get('year'));
    if (!(Number.isInteger(year) && year >= 1980 && year <= 2100)) return { error: `Line ${n}: enter the model year.` };
    const make = get('make'); const model = get('model');
    if (!make || !model) return { error: `Line ${n}: enter the make and the model.` };
    const daily = money(get('daily')); const multi = money(get('three_day')); const long = money(get('weekly'));
    if (daily == null || daily === 'bad') return { error: `Line ${n}: enter the price a day in dollars.` };
    if (multi === 'bad' || long === 'bad') return { error: `Line ${n}: a price is not an amount in dollars.` };
    rows.push({ row: n, plate, vin, year, make, model, colour: get('colour') || null, daily_cents: daily, multi_day_cents: multi, long_term_cents: long });
  }
  return { rows };
}
