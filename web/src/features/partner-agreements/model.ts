// Partner rental agreements (REQ-157, migration 5280): a partner's own PDF with the fields the renter signs, initials, dates
// and the site fills, placed on its pages. What the Admin editor, the server, the vision route and the unit tests share.
// Pure. A box is in fractions of its page from the top left (x, y, w, h between 0 and 1), so it does not depend on how
// large the page is drawn. Relative imports with their extension: the unit tests run it directly.

export type FieldKind = 'signature' | 'initials' | 'date' | 'name' | 'text';
export const FIELD_KINDS: Array<{ kind: FieldKind; label: string }> = [
  { kind: 'signature', label: 'Signature' }, { kind: 'initials', label: 'Initials' }, { kind: 'date', label: 'Date signed' },
  { kind: 'name', label: 'Renter name' }, { kind: 'text', label: 'Text from the booking' }
];
export type FieldSource = 'booking_number' | 'renter_email' | 'renter_phone' | 'renter_address' | 'licence_number' | 'car' | 'plate' | 'pickup' | 'return' | 'fixed';
export const SOURCES: Array<{ source: FieldSource; label: string }> = [
  { source: 'booking_number', label: 'Booking number' }, { source: 'renter_email', label: 'Renter email' }, { source: 'renter_phone', label: 'Renter phone' },
  { source: 'renter_address', label: 'Renter address' }, { source: 'licence_number', label: 'Licence number' }, { source: 'car', label: 'Car' },
  { source: 'plate', label: 'Plate' }, { source: 'pickup', label: 'Pickup date and time' }, { source: 'return', label: 'Return date and time' },
  { source: 'fixed', label: 'Fixed text' }
];
export interface Field { id: string; kind: FieldKind; page: number; x: number; y: number; w: number; h: number; label?: string; source?: FieldSource; value?: string }
export interface PageSize { w: number; h: number }
/** One run of text on a page as pdf.js gives it: the baseline's left end in PDF points (from the bottom left), its width
 *  and height. */
export interface TextItem { str: string; x: number; y: number; w: number; h: number }

const clamp = (v: number) => Math.max(0, Math.min(1, v));
const r5 = (v: number) => Math.round(v * 100000) / 100000;

/** What a label asks for. */
export function kindOf(label: string): FieldKind {
  const s = label.toLowerCase();
  if (/initial/.test(s)) return 'initials';
  if (/signature|sign here|signed by|\bsign\b/.test(s)) return 'signature';
  if (/\bdate\b|\bdated\b|\bday\b/.test(s)) return 'date';
  if (/\bname\b|\bprint\b/.test(s)) return 'name';
  return 'text';
}
/** The booking fact a text label asks for, when it names one. */
export function sourceOf(label: string): FieldSource {
  const s = label.toLowerCase();
  if (/e-?mail/.test(s)) return 'renter_email';
  if (/phone|mobile|cell/.test(s)) return 'renter_phone';
  if (/address/.test(s)) return 'renter_address';
  if (/licen[cs]e|dl ?#|driver'?s? licen/.test(s)) return 'licence_number';
  if (/plate/.test(s)) return 'plate';
  if (/vehicle|\bcar\b|make|model/.test(s)) return 'car';
  if (/booking|reservation|contract (no|number|#)|agreement (no|number|#)/.test(s)) return 'booking_number';
  if (/pick ?up|start|out\b/.test(s)) return 'pickup';
  if (/return|end|due back/.test(s)) return 'return';
  return 'fixed';
}

const LABEL_ONLY = /^(.{0,40}?\b)?(signature|initials?|date|dated|name|print name|printed name)\s*:?\s*$/i;
const BLANK = /_{3,}|\.{6,}/g;

/** The fields of one page from its text layer: each blank line (underscores, or a row of dots) named by the words before it
 *  on its line, or under it; and each label ("Signature:", "Initials", "Date", "Name") with nothing after it on its line,
 *  the box to its right. Returns the fields in reading order. */
export function detectPage(items: TextItem[], page: number, size: PageSize): Field[] {
  const W = size.w, H = size.h;
  const lines: TextItem[][] = [];
  for (const it of [...items].filter((i) => i.str.length > 0).sort((a, b) => b.y - a.y || a.x - b.x)) {
    const row = lines.find((r) => Math.abs(r[0]!.y - it.y) <= Math.max(2, r[0]!.h * 0.4));
    if (row) row.push(it); else lines.push([it]);
  }
  for (const r of lines) r.sort((a, b) => a.x - b.x);
  const out: Field[] = [];
  const box = (kind: FieldKind, label: string, x0: number, x1: number, base: number, h: number) => {
    const bh = Math.max(kind === 'signature' ? 22 : 13, h * (kind === 'signature' ? 2.2 : 1.4));
    const bottom = base - 2;
    const f: Field = { id: '', kind, page, x: r5(clamp(x0 / W)), y: r5(clamp(1 - (bottom + bh) / H)), w: r5(clamp((x1 - x0) / W)), h: r5(clamp(bh / H)) };
    if (f.w < 0.01 || f.h < 0.005) return;
    if (f.x + f.w > 1) f.w = r5(1 - f.x);
    const l = label.replace(/[:_.\s]+$/g, '').replace(/\s+/g, ' ').trim().slice(0, 80);
    if (l) f.label = l;
    if (kind === 'text') f.source = sourceOf(l);
    // the same place twice (two runs of one blank): kept once
    if (out.some((g) => g.page === page && Math.abs(g.x - f.x) < 0.01 && Math.abs(g.y - f.y) < 0.01)) return;
    out.push(f);
  };
  lines.forEach((row, li) => {
    // the text of the line left of a point (back to the previous blank), for a blank's label
    const leftText = (item: number, upTo: string) => {
      const parts: string[] = [upTo];
      for (let k = item - 1; k >= 0; k--) {
        const s = row[k]!.str;
        if (new RegExp(BLANK.source).test(s)) { parts.unshift(s.split(new RegExp(BLANK.source)).pop() ?? ''); break; }
        parts.unshift(s);
      }
      return parts.join(' ').replace(/\s+/g, ' ').trim().split(/\s{2,}/).pop() ?? '';
    };
    row.forEach((it, k) => {
      const charW = it.str.length ? it.w / it.str.length : 5;
      let had = false;
      let last = 0;
      for (const m of it.str.matchAll(BLANK)) {
        had = true;
        const x0 = it.x + (m.index ?? 0) * charW;
        const x1 = x0 + m[0].length * charW;
        let label = leftText(k, it.str.slice(last, m.index ?? 0)).slice(-60);
        last = (m.index ?? 0) + m[0].length;
        // no words before it: the words printed under it (a signature line with "Signature" below)
        if (!/[A-Za-z]{2,}/.test(label)) {
          const below = lines[li + 1];
          if (below && it.y - below[0]!.y <= it.h * 2.6) label = below.filter((b) => b.x + b.w > x0 - 2 && b.x < x1 + 2 && !new RegExp(BLANK.source).test(b.str)).map((b) => b.str).join(' ');
        }
        box(kindOf(label), label, x0, x1, it.y, it.h);
      }
      if (had) return;
      const m = LABEL_ONLY.exec(it.str.trim());
      if (!m) return;
      const next = row[k + 1];
      const end = it.x + it.w;
      // something else follows on the line (the value is printed): not a field
      if (next && next.x - end < W * 0.25) return;
      // the caption under a blank (that blank is the field)
      const above = lines[li - 1];
      if (above && above[0]!.y - it.y <= Math.max(it.h, above[0]!.h) * 2.6 && above.some((a) => new RegExp(BLANK.source).test(a.str) && a.x < end + 2 && a.x + a.w > it.x - 2)) return;
      const x1 = Math.min(next ? next.x - 6 : W - 36, end + 6 + W * 0.32);
      if (x1 - end < 40) return;
      box(kindOf(m[2]!), it.str.trim(), end + 6, x1, it.y, it.h);
    });
  });
  return out;
}

/** Every page's fields, each with its own id (f1, f2...). */
export function detectFields(pages: Array<{ items: TextItem[]; size: PageSize }>): Field[] {
  const all = pages.flatMap((p, i) => detectPage(p.items, i + 1, p.size));
  return all.map((f, i) => ({ ...f, id: `f${i + 1}` }));
}

/** pdf.js text items as TextItems (its transform holds the baseline's position). */
export function toItems(raw: Array<{ str?: string; transform?: number[]; width?: number; height?: number }>): TextItem[] {
  const out: TextItem[] = [];
  for (const it of raw) {
    if (!it.str || !it.transform) continue;
    out.push({ str: it.str, x: it.transform[4]!, y: it.transform[5]!, w: it.width ?? 0, h: Math.abs(it.height ?? it.transform[3] ?? 10) || 10 });
  }
  return out;
}

// ---------------------------------------------------------------- a scanned agreement: the vision model
export const VISION_SYSTEM = 'You find the places a person must sign, initial, date or fill in on one page of a scanned contract. Answer only in JSON.';
export const VISION_PROMPT = 'List every blank on this page that the customer (the renter) signs, initials, dates or fills in. For each: kind (signature, initials, date, name or text), the printed label next to it, and its box as fractions of the page from the top left (x, y, w, h, each between 0 and 1). Leave out blanks for the company or its staff. Answer {"fields": [...]}; with no blank, {"fields": []}.';
export const VISION_SCHEMA = {
  type: 'object', properties: { fields: { type: 'array', items: { type: 'object', properties: {
    kind: { type: 'string', enum: ['signature', 'initials', 'date', 'name', 'text'] }, label: { type: 'string' },
    x: { type: 'number' }, y: { type: 'number' }, w: { type: 'number' }, h: { type: 'number' } }, required: ['kind', 'x', 'y', 'w', 'h'] } } },
  required: ['fields']
} as const;

/** The model's answer for one page as fields: only boxes inside the page, of a known kind; anything else is left out
 *  (the Admin places the fields by hand then). */
export function visionFields(data: unknown, page: number): Field[] {
  const list = (data as { fields?: unknown } | null)?.fields;
  if (!Array.isArray(list)) return [];
  const out: Field[] = [];
  for (const raw of list.slice(0, 60)) {
    const f = raw as Record<string, unknown>;
    const n = (k: string) => (typeof f[k] === 'number' && Number.isFinite(f[k]) ? (f[k] as number) : NaN);
    const [x, y, w, h] = [n('x'), n('y'), n('w'), n('h')];
    const kind = FIELD_KINDS.find((k) => k.kind === f.kind)?.kind;
    if (!kind || ![x, y, w, h].every(Number.isFinite) || x < 0 || y < 0 || w < 0.005 || h < 0.005 || x + w > 1.001 || y + h > 1.001) continue;
    const label = typeof f.label === 'string' ? f.label.trim().slice(0, 80) : '';
    out.push({ id: '', kind, page, x: r5(x), y: r5(y), w: r5(Math.min(w, 1 - x)), h: r5(Math.min(h, 1 - y)), ...(label ? { label } : {}), ...(kind === 'text' ? { source: sourceOf(label) } : {}) });
  }
  return out;
}

// ---------------------------------------------------------------- the values
export interface FillFacts {
  name: string; signedOn: string; booking_number: string; email?: string | null; phone?: string | null; address?: string | null; licence?: string | null;
  car?: string | null; plate?: string | null; pickup?: string | null; return?: string | null;
}
/** What a date, name or text field prints. */
export function fieldValue(f: Field, x: FillFacts): string {
  if (f.kind === 'date') return x.signedOn;
  if (f.kind === 'name') return x.name;
  if (f.kind !== 'text') return '';
  switch (f.source ?? 'fixed') {
    case 'booking_number': return x.booking_number;
    case 'renter_email': return x.email ?? '';
    case 'renter_phone': return x.phone ?? '';
    case 'renter_address': return x.address ?? '';
    case 'licence_number': return x.licence ?? '';
    case 'car': return x.car ?? '';
    case 'plate': return x.plate ?? '';
    case 'pickup': return x.pickup ?? '';
    case 'return': return x.return ?? '';
    default: return f.value ?? '';
  }
}

/** The letters of a name for typed initials: "Jordan Second" is "JS". */
export const initialsOfName = (name: string) => name.split(/\s+/).filter(Boolean).map((p) => p[0]!.toUpperCase()).join('').replace(/[^A-Z]/g, '').slice(0, 4) || 'X';

/** "Signature, page 2" for a list or a screen reader. */
export const fieldName = (f: Field) => `${f.label || FIELD_KINDS.find((k) => k.kind === f.kind)?.label || f.kind}, page ${f.page}`;
