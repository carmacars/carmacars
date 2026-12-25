// REQ-738: a PDF to sign in Admin > Documents. The places to sign are boxes on the pages of the uploaded PDF. They are kept in
// the version's fill-ins (company_document_versions.fields, so no migration and the freeze after the first signature already
// applies) as one short text: pdf_layout = boxes joined by ";", each "k,page,x,y,w,h,signer" (k: s signature, i initials,
// n name, d date; page from 1; x, y, w, h as fractions 0 to 1 of the page from its top left; signer: the place in the signers
// list). The original PDF is kept in the agreements bucket at the path in pdf_source. Pure: shared by the editor, the
// server and the tests.
// REQ-1339: Send to sign (features/pdf-sign) keeps its places the same way, with one kind more: t, a text the signer types
// (a title, a company, an address), its label as an eighth part.
export type BoxKind = 'signature' | 'initials' | 'name' | 'date' | 'text';
export interface Box { kind: BoxKind; page: number; x: number; y: number; w: number; h: number; signer: number; /** a text box: what the signer types there */ label?: string }

export const PDF_SOURCE_KEY = 'pdf_source';
export const PDF_LAYOUT_KEY = 'pdf_layout';
export const PDF_READY_KEY = 'pdf_ready';
/** The body of a PDF version: its only fill-in, pdf_ready, is what holds the sending back until the boxes are placed. */
export const PDF_STUB_BODY = 'This document is a PDF to sign. Boxes placed and ready to send: {{pdf_ready}}';
/** The database keeps a fill-in to 2000 characters; a box is about 30. */
export const MAX_BOXES = 60;
export const MAX_LAYOUT_CHARS = 2000;

const CODE: Record<BoxKind, string> = { signature: 's', initials: 'i', name: 'n', date: 'd', text: 't' };
const KIND = Object.fromEntries(Object.entries(CODE).map(([k, c]) => [c, k as BoxKind])) as Record<string, BoxKind>;
export const BOX_LABEL: Record<BoxKind, string> = { signature: 'Signature', initials: 'Initials', name: 'Printed name', date: 'Date', text: 'Text' };
/** What a box is called on screen: a text box by its own label. */
export const boxName = (b: Pick<Box, 'kind' | 'label'>) => (b.kind === 'text' && b.label ? b.label : BOX_LABEL[b.kind]);
/** A label as it is kept: no comma or semicolon (they separate the parts), 40 characters. */
export const cleanLabel = (s: string | undefined) => (s ?? '').replace(/[^A-Za-z0-9 /&()'.-]/g, '').slice(0, 40);
/** Smallest sizes (fractions of the page) so a box can always be grabbed and read. */
const MIN_W = 0.04, MIN_H = 0.012;

const r3 = (n: number) => Math.round(n * 1000) / 1000;
const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));

/** Put a box inside its page and above the minimum size. */
export function fitBox(b: Box): Box {
  const w = clamp(b.w, MIN_W, 1), h = clamp(b.h, MIN_H, 1);
  return { kind: b.kind, page: Math.max(1, Math.floor(b.page)), w: r3(w), h: r3(h), x: r3(clamp(b.x, 0, 1 - w)), y: r3(clamp(b.y, 0, 1 - h)), signer: Math.max(0, Math.floor(b.signer)),
    ...(b.kind === 'text' ? { label: cleanLabel(b.label) || 'Text' } : {}) };
}

export const serializeLayout = (boxes: Box[]): string => boxes.map((b) => { const f = fitBox(b); return `${CODE[f.kind]},${f.page},${f.x},${f.y},${f.w},${f.h},${f.signer}${f.label ? `,${f.label}` : ''}`; }).join(';');

/** Boxes from the stored text; anything that is not a box is dropped, never guessed. */
export function parseLayout(s: string | null | undefined): Box[] {
  const out: Box[] = [];
  for (const part of (s ?? '').split(';')) {
    const p = part.trim().split(',');
    if ((p.length !== 7 && !(p.length === 8 && p[0] === 't')) || !KIND[p[0]!]) continue;
    const n = p.slice(1, 7).map(Number);
    if (n.some((x) => !Number.isFinite(x)) || n[0]! < 1 || n[5]! < 0) continue;
    out.push(fitBox({ kind: KIND[p[0]!]!, page: n[0]!, x: n[1]!, y: n[2]!, w: n[3]!, h: n[4]!, signer: n[5]!, label: p[7] }));
  }
  return out;
}

/** REQ-1339: the places after the signers changed. from[i] is the place signer i had before (null: new); the places of a signer who left go. */
export const remapSigners = (boxes: Box[], from: Array<number | null>): Box[] =>
  boxes.flatMap((b) => { const i = from.indexOf(b.signer); return i < 0 ? [] : [{ ...b, signer: i }]; });

/** What stops this layout from being sent, in plain words; empty when it can go. */
export function layoutProblems(boxes: Box[], signers: number): string[] {
  const p: string[] = [];
  if (boxes.length > MAX_BOXES) p.push(`At most ${MAX_BOXES} boxes: remove ${boxes.length - MAX_BOXES}.`);
  else if (serializeLayout(boxes).length > MAX_LAYOUT_CHARS) p.push('Too many boxes to keep: remove some.');
  for (let i = 0; i < signers; i++) if (!boxes.some((b) => b.signer === i && b.kind === 'signature')) p.push(`Signer ${i + 1} has no signature box.`);
  if (boxes.some((b) => b.signer >= signers)) p.push('A box belongs to a signer who is not on the list.');
  return p;
}

export const isPdfMode = (fields: Record<string, string> | null | undefined) => !!fields?.[PDF_SOURCE_KEY];
