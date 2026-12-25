// REQ-738: find the places to sign in an uploaded PDF from its text: a label (Signature, Initials, Printed name, Date) with
// a line or dotted run after it, or room beside or under it. The editor runs this on the text pdf.js reads from each page and
// the Admin moves, resizes, adds or removes what it found. Pure, in PDF points (origin bottom left, as pdf.js gives them).
import { fitBox, type Box, type BoxKind } from './pdf-layout.ts';

export interface TextItem { str: string; x: number; y: number; w: number; h: number }
export interface PageText { page: number; width: number; height: number; items: TextItem[] }

const LABELS: Array<[BoxKind, RegExp]> = [
  ['signature', /^(authori[sz]ed\s+)?(signature|signed( by)?|sign here|signatory)\b/i],
  ['initials', /^(initials?|initial here)\b/i],
  ['name', /^(print(ed)?\s+name|full\s+name|name( of [a-z ]+)?|name and title)\b/i],
  ['date', /^(date( signed)?|signed on|dated)\b/i]
];
// REQ-1339: what a signer may have to type, found only when asked for (Send to sign) and only at a line or a label that ends the row
const TEXT_LABEL = /^(title|position|company( name)?|address|phone( number)?|telephone|e-?mail( address)?)\s*:?$/i;
const LINE = /^[\s_.\-\u2013\u2014]{4,}$/;
const SIZE: Record<BoxKind, { w: number; h: number }> = { signature: { w: 200, h: 36 }, initials: { w: 60, h: 24 }, name: { w: 180, h: 18 }, date: { w: 110, h: 18 }, text: { w: 180, h: 18 } };

const norm = (s: string) => s.replace(/^[\s:*•\-]+/, '').trim();

/** "Signature: ________ Date: ______" is often one run of text: cut it at its lines, each part by its share of the width. */
function cut(it: TextItem): TextItem[] {
  const parts = it.str.split(/(_{4,}|\.{6,})/).filter((s) => s);
  if (parts.length < 2) return [it];
  let at = 0;
  return parts.map((s) => { const p = { ...it, str: s, x: it.x + (it.w * at) / it.str.length, w: (it.w * s.length) / it.str.length }; at += s.length; return p; }).filter((p) => p.str.trim());
}

export function detectBoxes(pages: PageText[], signers: number, withText = false): Box[] {
  const found: Array<Box & { order: number }> = [];
  let order = 0;
  for (const pg of pages) {
    const items = pg.items.filter((i) => i.str.trim()).flatMap(cut);
    const lines = items.filter((i) => LINE.test(i.str));
    for (const it of items) {
      if (LINE.test(it.str)) continue;
      const label = LABELS.find(([, re]) => re.test(norm(it.str)));
      const text = withText && TEXT_LABEL.exec(norm(it.str))?.[1];
      if (!label && !text) continue;
      const kind = text ? 'text' : label![0];
      const size = SIZE[kind];
      const sameRow = (o: TextItem) => Math.abs(o.y - it.y) <= Math.max(3, it.h * 0.6);
      // a line or dots after the label on the same row, else on the next row down, else room beside the label
      const after = lines.filter((l) => sameRow(l) && l.x >= it.x + it.w - 4).sort((a, b) => a.x - b.x)[0];
      const below = lines.filter((l) => l.y < it.y - 1 && it.y - l.y < 40 && l.x < it.x + it.w + 120 && l.x + l.w > it.x).sort((a, b) => b.y - a.y)[0];
      if (text && !after && !below && !/:\s*$/.test(it.str)) continue;
      let x: number, base: number, w: number;
      if (after) { x = after.x; base = after.y; w = Math.max(after.w, 60); }
      else if (below) { x = below.x; base = below.y; w = Math.max(below.w, 60); }
      else if (it.x + it.w + 8 + size.w <= pg.width - 18) { x = it.x + it.w + 8; base = it.y; w = size.w; }
      else { x = it.x; base = it.y - size.h - 4; w = Math.min(size.w, pg.width - it.x - 18); }
      const bottom = base + 2;
      // the line sits under the box; a taller signature box reaches up from it
      const h = size.h;
      found.push({ ...fitBox({ kind, page: pg.page, x: x / pg.width, y: (pg.height - (bottom + h)) / pg.height, w: Math.min(w, size.w * 1.6) / pg.width, h: h / pg.height, signer: 0, ...(text ? { label: text[0]!.toUpperCase() + text.slice(1).toLowerCase() } : {}) }), order: order++ });
    }
  }
  // two boxes that cover each other are one place
  const kept: Array<Box & { order: number }> = [];
  for (const b of found) {
    const dup = kept.some((k) => k.page === b.page && k.kind === b.kind && Math.abs(k.x - b.x) < 0.03 && Math.abs(k.y - b.y) < 0.02);
    if (!dup) kept.push(b);
  }
  // who signs where: the signatures take the signers in turn; a name, date or initials box goes with the nearest signature
  const sigs = kept.filter((b) => b.kind === 'signature');
  sigs.forEach((s, i) => { s.signer = signers > 0 ? i % signers : 0; });
  for (const b of kept) {
    if (b.kind === 'signature' || !sigs.length) continue;
    const near = sigs.filter((s) => s.page === b.page).sort((a, c) => Math.hypot(a.x - b.x, (a.y - b.y) * 1.4) - Math.hypot(c.x - b.x, (c.y - b.y) * 1.4))[0] ?? sigs[0]!;
    b.signer = near.signer;
  }
  return kept.map((b) => ({ kind: b.kind, page: b.page, x: b.x, y: b.y, w: b.w, h: b.h, signer: b.signer, ...(b.label ? { label: b.label } : {}) }));
}
