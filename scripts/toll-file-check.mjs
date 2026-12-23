#!/usr/bin/env node
// REQ-1219 (vps-ops charges-check): does a stored toll CSV read with today's reader hold the tolls already logged without a
// copy? Prints counts and the column names only (public logs): never a plate, a place, a time or an amount.
import { readFileSync } from 'node:fs';
import { csvSave, csvSetup } from '../web/src/features/tolls/read-file.ts';

const [file, tolls] = process.argv.slice(2);
const logged = JSON.parse(readFileSync(tolls, 'utf8'));
const plates = [...new Set(logged.map((t) => t.plate))];
const c = csvSetup(readFileSync(file, 'utf8'), []);
const mask = (s) => (/\d/.test(s) ? '#' : s.slice(0, 40));
console.log('rows', c.rows.length, '| header row', c.header, '| first column of the rows above it:', c.rows.slice(0, c.header).map((r) => mask(r[0] ?? '')).join('; '));
console.log('columns:', c.rows[c.header].map(mask).join(' | '));
console.log('mapped:', Object.entries(c.map).map(([i, t]) => `${mask(c.rows[c.header][i])} = ${t}`).join(' | '));
const save = csvSave(c, plates);
const key = (p, t, a) => `${p}|${t}|${a}`;
const day = (p, t, a) => key(p, t.slice(0, 10), a);
const full = new Set(save.lines.map((l) => key(l.plate, l.occurred_at, l.amount_cents)));
const byDay = new Set(save.lines.map((l) => day(l.plate, l.occurred_at, l.amount_cents)));
const amount = new Set(save.lines.map((l) => `${l.plate}|${l.amount_cents}`));
const bare = new Set(save.lines.map((l) => `${l.plate}|${l.amount_cents - (l.fees_cents ?? 0)}`));
const n = (f) => logged.filter(f).length;
console.log('lines read', save.lines.length, '| held', save.hold.length, '| problems', save.problems.length, '| logged tolls', logged.length,
  '| same plate, time and amount', n((t) => full.has(key(t.plate, t.at, t.amount))), '| same plate, day and amount', n((t) => byDay.has(day(t.plate, t.at, t.amount))),
  '| same plate and amount', n((t) => amount.has(`${t.plate}|${t.amount}`)), '| same plate and toll without its fees', n((t) => bare.has(`${t.plate}|${t.amount}`)));
