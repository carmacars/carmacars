// Partner rental agreements (REQ-157): field detection on PDFs made here (never a real partner document), the vision
// answer's checks, the values and the stamped PDF read back with pdf.js.
//   npm run test:unit
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import { detectFields, fieldValue, initialsOfName, kindOf, sourceOf, toItems, visionFields, type Field, type PageSize, type TextItem } from './model.ts';
import { stampPartner } from './stamp.ts';

const PNG = Uint8Array.from(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAACgAAAAKCAYAAADGmhxQAAAALklEQVR4nGMQUEj4D8MMdARk2TvqWFrZO5COJUvTQDiWLDDqWFqBUcfSCpDjWAA6KT5ZaYCppQAAAABJRU5ErkJggg==', 'base64'));

async function readPages(bytes: Uint8Array): Promise<Array<{ items: TextItem[]; size: PageSize; text: string }>> {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const d = await pdfjs.getDocument({ data: bytes.slice(), verbosity: 0 }).promise;
  const out: Array<{ items: TextItem[]; size: PageSize; text: string }> = [];
  for (let i = 1; i <= d.numPages; i++) {
    const p = await d.getPage(i);
    const vp = p.getViewport({ scale: 1 });
    const raw = (await p.getTextContent()).items as Array<{ str?: string; transform?: number[]; width?: number; height?: number }>;
    out.push({ items: toItems(raw), size: { w: vp.width, h: vp.height }, text: raw.map((x) => x.str ?? '').join(' ') });
  }
  return out;
}

/** A made-up partner agreement: page 1 the terms with an initials line, page 2 the signature block. */
async function sample(): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const p1 = doc.addPage([612, 792]);
  p1.drawText('EXAMPLE PARTNER RENTALS: RENTAL TERMS', { x: 60, y: 740, size: 14, font });
  p1.drawText('1. The renter returns the car with the same fuel.', { x: 60, y: 700, size: 10, font });
  p1.drawText('Renter initials: ________', { x: 60, y: 660, size: 10, font });
  p1.drawText('Phone: ____________________', { x: 60, y: 630, size: 10, font });
  const p2 = doc.addPage([612, 792]);
  p2.drawText('Renter signature: ______________________________', { x: 60, y: 300, size: 10, font });
  p2.drawText('Date: ______________', { x: 380, y: 300, size: 10, font });
  p2.drawText('Print name: ________________________', { x: 60, y: 260, size: 10, font });
  // a signature line with its label printed under it
  p2.drawText('______________________________', { x: 60, y: 200, size: 10, font });
  p2.drawText('Signature', { x: 60, y: 186, size: 8, font });
  // a label alone on its line, the box to its right
  p2.drawText('Initials', { x: 60, y: 140, size: 10, font });
  return doc.save();
}

test('the text layer: blanks named by the words before them, under them, and labels alone', async () => {
  const pages = await readPages(await sample());
  const f = detectFields(pages.map((p) => ({ items: p.items, size: p.size })));
  const got = f.map((x) => `${x.page}:${x.kind}:${x.label ?? ''}`);
  assert.deepEqual(got, ['1:initials:Renter initials', '1:text:Phone', '2:signature:Renter signature', '2:date:Date', '2:name:Print name', '2:signature:Signature', '2:initials:Initials']);
  assert.equal(f.find((x) => x.label === 'Phone')!.source, 'renter_phone', 'a text field names the booking fact it is filled from');
  assert.deepEqual(f.map((x) => x.id), ['f1', 'f2', 'f3', 'f4', 'f5', 'f6', 'f7'], 'each field has its own id');
  for (const x of f) assert.ok(x.x >= 0 && x.y >= 0 && x.x + x.w <= 1 && x.y + x.h <= 1 && x.w > 0.01, `${x.label} is inside its page`);
  // the box sits on its blank: the signature on page 2 starts right of its label and ends near the end of the underscores
  const sig = f.find((x) => x.label === 'Renter signature')!;
  assert.ok(sig.x > 0.2 && sig.x < 0.35, `signature box starts after the label (${sig.x})`);
  const baseline = 1 - 300 / 792;
  assert.ok(sig.y < baseline && sig.y + sig.h > baseline, 'the box covers the line it is signed on');
  const date = f.find((x) => x.kind === 'date')!;
  assert.ok(date.x > 380 / 612, 'the date is the second blank of its line');
});

test('a scan (no text layer): nothing is found from the text, so the vision model is asked', async () => {
  const doc = await PDFDocument.create();
  doc.addPage([612, 792]);
  const pages = await readPages(await doc.save());
  assert.deepEqual(detectFields(pages.map((p) => ({ items: p.items, size: p.size }))), []);
});

test('the vision answer: boxes of a known kind inside the page only', () => {
  const f = visionFields({ fields: [
    { kind: 'signature', label: 'Customer signature', x: 0.1, y: 0.8, w: 0.4, h: 0.05 },
    { kind: 'stamp', x: 0.1, y: 0.1, w: 0.1, h: 0.1 },
    { kind: 'date', x: 0.9, y: 0.8, w: 0.3, h: 0.05 },
    { kind: 'text', label: 'Email', x: 0.1, y: 0.5, w: 0.3, h: 0.03 },
    { kind: 'name', x: 'a', y: 0.1, w: 0.1, h: 0.1 }
  ] }, 3);
  assert.deepEqual(f.map((x) => `${x.page}:${x.kind}:${x.label ?? ''}:${x.source ?? ''}`), ['3:signature:Customer signature:', '3:text:Email:renter_email']);
  assert.deepEqual(visionFields('nonsense', 1), []);
  assert.deepEqual(visionFields({ fields: [] }, 1), []);
});

test('labels: the kind and the booking fact', () => {
  assert.equal(kindOf('Lessee Signature'), 'signature');
  assert.equal(kindOf('Initial here'), 'initials');
  assert.equal(kindOf('Dated'), 'date');
  assert.equal(kindOf('Printed name'), 'name');
  assert.equal(kindOf('Licence no'), 'text');
  assert.equal(sourceOf('Driver licence #'), 'licence_number');
  assert.equal(sourceOf('Vehicle'), 'car');
  assert.equal(sourceOf('Notes'), 'fixed');
  assert.equal(initialsOfName('Jordan  Second'), 'JS');
});

test('the values: the name, the day signed, the booking facts, fixed text', () => {
  const facts = { name: 'Jordan Second', signedOn: '2026-11-28', booking_number: 'CC-10001', email: 'j@example.test', plate: 'ZZZZ 123' };
  const f = (kind: Field['kind'], source?: Field['source'], value?: string): Field => ({ id: 'a', kind, page: 1, x: 0, y: 0, w: 0.1, h: 0.1, source, value });
  assert.equal(fieldValue(f('name'), facts), 'Jordan Second');
  assert.equal(fieldValue(f('date'), facts), '2026-11-28');
  assert.equal(fieldValue(f('text', 'booking_number'), facts), 'CC-10001');
  assert.equal(fieldValue(f('text', 'plate'), facts), 'ZZZZ 123');
  assert.equal(fieldValue(f('text', 'renter_phone'), facts), '');
  assert.equal(fieldValue(f('text', 'fixed', 'Example Partner Rentals'), facts), 'Example Partner Rentals');
  assert.equal(fieldValue(f('signature'), facts), '');
});

test("the signed copy: each field drawn on the partner's own pages", async () => {
  const bytes = await sample();
  const pages = await readPages(bytes);
  const fields = detectFields(pages.map((p) => ({ items: p.items, size: p.size })));
  const facts = { name: 'Jordan Second', signedOn: 'November 28, 2026', booking_number: 'CC-10001', phone: '+1 647 555 0123' };
  const out = await stampPartner(bytes, fields, { facts, signaturePng: PNG, initialsPng: null });
  assert.deepEqual(out.drawn, ['f1', 'f2', 'f3', 'f4', 'f5', 'f6', 'f7'], 'every field is drawn');
  const back = await readPages(out.bytes);
  assert.equal(back.length, 2, "the partner's pages, no page added");
  assert.match(back[0]!.text, /JS/, 'typed initials: the letters of the name');
  assert.match(back[0]!.text, /\+1 647 555 0123/, 'the phone from the booking');
  assert.match(back[1]!.text, /November 28, 2026/);
  assert.match(back[1]!.text, /Jordan Second/);
  assert.match(back[1]!.text, /EXAMPLE PARTNER RENTALS|Renter signature/, "the partner's own text stays");
  // a typed signature (no drawing): the name in the script hand, drawn as paths, not text
  const typed = await stampPartner(bytes, fields.filter((x) => x.kind === 'signature'), { facts });
  assert.deepEqual(typed.drawn, ['f3', 'f6']);
  // a field on a page the PDF does not have is left out
  const none = await stampPartner(bytes, [{ id: 'z', kind: 'name', page: 9, x: 0, y: 0, w: 0.2, h: 0.05 }], { facts });
  assert.deepEqual(none.drawn, []);
});

test('REQ-1301: a partner CSV keeps its good rows and names each bad one; a VIN list says what it left out', async () => {
  const { parsePartnerCsv, readVinList } = await import('../partner-portal/csv.ts');
  const r = parsePartnerCsv('plate,vin,year,make,model,daily,weekly\nAAA111,,2022,Kia,Rio,65,\nBBB222,SHORT,2022,Kia,Rio,65,\nCCC333,,2022,Kia,Rio,65,cheap\n');
  assert.ok('rows' in r);
  assert.deepEqual(r.rows.map((x) => [x.row, x.plate, x.daily_cents]), [[2, 'AAA111', 6500]]);
  assert.deepEqual(r.bad.map((x) => x.row), [3, 4]);
  assert.match(r.bad[0]!.error, /^A VIN has 17/);
  assert.ok('error' in parsePartnerCsv('make,model\nKia,Rio'), 'a file without the columns is refused whole');
  const { blockNoteOf, lastBlockedDay } = await import('../partner-portal/rules.ts');
  assert.equal(lastBlockedDay('2027-02-05T05:00:00Z'), '2027-02-05T04:59:59.999Z', 'the evening of the last day, February 4 in Toronto');
  assert.equal(blockNoteOf({ note: 'Blocked by the partner' }), '');
  const v = readVinList('VIN\n1HGCM82633A004352\nBAD\n1HGCM82633A00435\n1HGCM82633A004352, 2HGFC2F59KH500001');
  assert.deepEqual(v, { vins: ['1HGCM82633A004352', '2HGFC2F59KH500001'], skipped: ['BAD', '1HGCM82633A00435'] });
});
