import { imageSniff, isPdf } from '../../lib/file-sniff.ts';
import type { VisionRead } from './vision-schema.ts';
import { autoMap, csvLines, headerRow, parseCsv, type Kind, type Profile, type ReadLine, type ReadResult, type Rules } from './parse.ts';

// REQ-1230 (Dec 21 2026): one reading of a notice file for the two places that read one. The Read a notice screen (TollReader,
// in the browser) and the connector's read_toll_notice (the finance agent's downloaded 407 statement, on the server) both
// sniff the file the same way, read a CSV with the issuer's saved column mapping, and save a PDF's text read in one shape.

/** What the reader saves (toll_read_save). */
export type TollSave = { method: 'csv' | 'pdf_text' | 'vision' | 'manual'; profile_id?: string | null; authority?: string | null; kind: Kind; statement_number?: string | null; account_number?: string | null;
  statement_date?: string | null; due_on?: string | null; total_cents?: number | null; page_count?: number | null; model?: string | null; neurons?: number; problems: string[]; hold?: string[]; lines: ReadLine[] };

export const NOTICE_MAX_BYTES = 15_000_000;
export type NoticeKind = { kind: 'pdf' | 'jpg' | 'png' | 'csv'; mime: string; ext: string };
/** A notice or statement file, from its own bytes (a CSV: a .csv name and no NUL in its first 2 KB). Null: not one we read. */
export function noticeFileKind(bytes: Uint8Array, name: string): NoticeKind | null {
  if (isPdf(bytes)) return { kind: 'pdf', mime: 'application/pdf', ext: 'pdf' };
  const { jpg, png } = imageSniff(bytes);
  if (jpg) return { kind: 'jpg', mime: 'image/jpeg', ext: 'jpg' };
  if (png) return { kind: 'png', mime: 'image/png', ext: 'png' };
  if (/\.csv$/i.test(name) && !bytes.slice(0, 2048).some((b) => b === 0)) return { kind: 'csv', mime: 'text/csv', ext: 'csv' };
  return null;
}

export type CsvSetup = { rows: string[][]; header: number; map: Record<string, string>; profile: Profile | null; operator: string; kind: Kind; order: Rules['date_order'] };
/** A CSV's rows, its header row (a 407 ETR download has the account's details above it, 5140) and the issuer's saved column
 *  mapping for that header, else the mapping guessed from the column names. */
export function csvSetup(text: string, profiles: Profile[]): CsvSetup {
  const rows = parseCsv(text);
  const found = headerRow(rows);
  const header = found < 0 ? 0 : found;
  if (rows.length - header < 2) throw new Error('The CSV file has no rows under its header.');
  const sig = rows[header]!.map((h) => h.trim().toLowerCase()).join('|');
  const profile = profiles.find((p) => p.source === 'csv' && p.header_signature === sig) ?? null;
  return { rows, header, map: profile?.mapping ? { ...profile.mapping } : autoMap(rows[header]!), profile, operator: profile?.operator ?? '407 ETR', kind: 'toll_invoice',
    order: (profile?.date_format as Rules['date_order']) ?? 'auto' };
}

/** The rows of a CSV as the read to save. */
export function csvSave(c: CsvSetup, plates: string[]): TollSave {
  const r = csvLines(c.rows, c.map, { kind: c.kind, authority: c.operator, dateOrder: c.order, plates, amountUnit: c.profile?.amount_unit, header: c.header });
  if (!r.lines.length) throw new Error('No row with a date and a charge was found: check the columns.');
  return { method: 'csv', profile_id: c.profile?.id ?? null, authority: c.operator, kind: c.kind, problems: r.problems, hold: r.hold, lines: r.lines };
}

/** The pages the vision model read as the read to save: each part of the heading from the first page that has it. No page
 *  read: only the problems, and a person types the lines beside the notice. */
export function visionSave(reads: VisionRead[], o: { kind: Kind; pages: number; model: string | null; neurons: number; problems: string[] }): TollSave {
  if (!o.model) return { method: 'manual', kind: o.kind, problems: [...o.problems, 'Type the lines beside the notice'], lines: [] };
  const first = <T,>(get: (r: VisionRead) => T | null): T | null => { for (const r of reads) { const v = get(r); if (v != null) return v; } return null; };
  return { method: 'vision', kind: reads[0]?.kind ?? o.kind, authority: first((r) => r.authority), statement_number: first((r) => r.statement_number), account_number: first((r) => r.account_number),
    due_on: first((r) => r.due_on), total_cents: first((r) => r.total_cents), page_count: o.pages, model: o.model, neurons: o.neurons, problems: o.problems, lines: reads.flatMap((r) => r.lines) };
}

const plain = (x: string | null | undefined) => (x ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
/** REQ-1552: two models read the same offences: kind and issuer (they choose who is paid), number, plate, time, amount, total and due date. A reading with no line agrees with nothing. */
export function readsAgree(a: VisionRead, b: VisionRead): boolean {
  const key = (r: VisionRead) => JSON.stringify([r.kind, plain(r.authority).replace(/^(THE)?(CORPORATIONOFTHE)?(CITYOF)?/, ''), r.due_on, r.total_cents, r.lines.map((l) => [plain(l.notice_number), plain(l.plate), l.occurred_at, l.amount_cents, l.due_on ?? r.due_on].join('|')).sort()]);
  return a.lines.length > 0 && key(a) === key(b);
}

/** A PDF's text read (readText) as the read to save. */
export function textSave(r: ReadResult, profile: Profile | null, pages: number): TollSave {
  return { method: 'pdf_text', profile_id: profile?.id ?? null, authority: r.authority, kind: r.kind, statement_number: r.statement_number, account_number: r.account_number,
    statement_date: r.statement_date, due_on: r.due_on, total_cents: r.total_cents, page_count: pages,
    problems: [...r.problems, ...r.statement_fees.map((f) => `Not a trip, left out: ${f.text}`)], hold: r.hold, lines: r.lines };
}
