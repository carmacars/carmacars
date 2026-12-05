import test from 'node:test';
import assert from 'node:assert/strict';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import { detectBoxes, type PageText } from './pdf-detect.ts';
import { layoutProblems, parseLayout, serializeLayout, type Box } from './pdf-layout.ts';
import { stampPdf } from './pdf-stamp.ts';

// a one page agreement with two signature blocks, built here: label text and a line after it
async function sample(): Promise<Uint8Array> {
  const doc = await PDFDocument.create(); const f = await doc.embedFont(StandardFonts.Helvetica);
  const p = doc.addPage([612, 792]);
  p.drawText('Side A', { x: 60, y: 300, size: 11, font: f });
  p.drawText('Signature:', { x: 60, y: 270, size: 11, font: f }); p.drawText('____________________', { x: 130, y: 270, size: 11, font: f });
  p.drawText('Printed name:', { x: 60, y: 240, size: 11, font: f }); p.drawText('____________________', { x: 140, y: 240, size: 11, font: f });
  p.drawText('Date:', { x: 330, y: 270, size: 11, font: f }); p.drawText('__________', { x: 365, y: 270, size: 11, font: f });
  p.drawText('Side B', { x: 60, y: 180, size: 11, font: f });
  p.drawText('Signature', { x: 60, y: 150, size: 11, font: f });
  return doc.save();
}
async function text(bytes: Uint8Array): Promise<PageText[]> {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const d = await pdfjs.getDocument({ data: bytes.slice(), isEvalSupported: false }).promise;
  const out: PageText[] = [];
  for (let n = 1; n <= d.numPages; n++) {
    const pg = await d.getPage(n); const vp = pg.getViewport({ scale: 1 }); const tc = await pg.getTextContent();
    out.push({ page: n, width: vp.width, height: vp.height, items: (tc.items as Array<{ str: string; transform: number[]; width: number; height: number }>).map((it) => ({ str: it.str, x: it.transform[4]!, y: it.transform[5]!, w: it.width, h: it.height })) });
  }
  return out;
}

test('the layout text round trips and drops what is not a box', () => {
  const boxes: Box[] = [{ kind: 'signature', page: 1, x: 0.1, y: 0.2, w: 0.3, h: 0.05, signer: 0 }, { kind: 'date', page: 2, x: 0.5, y: 0.9, w: 0.2, h: 0.02, signer: 1 }];
  assert.deepEqual(parseLayout(serializeLayout(boxes)), boxes);
  assert.deepEqual(parseLayout('x,1,0,0,1,1,0;s,0,0,0,1,1,0;junk;s,1,a,0,1,1,0'), []);
});
test('every signer needs a signature box, and a box needs a signer', () => {
  const one: Box[] = [{ kind: 'signature', page: 1, x: 0, y: 0, w: 0.2, h: 0.05, signer: 0 }];
  assert.deepEqual(layoutProblems(one, 1), []);
  assert.equal(layoutProblems(one, 2).length, 1);
  assert.equal(layoutProblems([{ ...one[0]!, signer: 3 }], 2).length >= 1, true);
});
test('detection finds the signature, name and date places and shares them between the signers', async () => {
  const boxes = detectBoxes(await text(await sample()), 2);
  const sigs = boxes.filter((b) => b.kind === 'signature');
  assert.equal(sigs.length, 2);
  assert.deepEqual(sigs.map((b) => b.signer), [0, 1]);
  assert.ok(boxes.some((b) => b.kind === 'name' && b.signer === 0));
  assert.ok(boxes.some((b) => b.kind === 'date' && b.signer === 0));
  // the first signature box sits at the line after its label: right of x 130, above baseline 270 (fraction from the top)
  const s0 = sigs[0]!; assert.ok(s0.x * 612 >= 129 && s0.x * 612 < 135); assert.ok(s0.y < (792 - 270) / 792);
  assert.deepEqual(layoutProblems(boxes, 2), []);
});
test('stamping keeps the original page, fills the boxes and adds the certificate page', async () => {
  const src = await sample(); const boxes = detectBoxes(await text(src), 2);
  const out = await stampPdf({ source: src, boxes, title: 'Test agreement, version 1', sourceSha: 'a'.repeat(64), createdAt: new Date('2026-12-04T17:00:00Z'),
    signers: [{ name: 'Ada Example', email: 'ada@example.test', role: 'Side A', signedAt: '2026-12-04T17:00:00Z', method: 'typed', typedName: 'Ada Example', ip: '203.0.113.9', device: 'Test', sha: 'b'.repeat(64) },
              { name: 'Bo Example', role: 'Side B', signedAt: '2026-12-04T18:00:00Z', method: 'typed', typedName: 'Bo Example' }] });
  const pages = await text(out);
  assert.equal(pages.length, 2);
  const p1 = pages[0]!.items.map((i) => i.str).join(' '); const cert = pages[1]!.items.map((i) => i.str).join(' ');
  assert.match(p1, /Ada Example/); assert.match(p1, /Bo Example/); assert.match(p1, /2026-12-04/);
  assert.match(cert, /Certificate of signing/); assert.match(cert, /203\.0\.113\.9/); assert.match(cert, /ada@example\.test/); assert.match(cert, /a{64}/);
});
test('who fills an item: s1_ to s9_ the signer in that place, anything else is shared', async () => {
  const { itemOwner, fieldLabel } = await import('./model.ts');
  assert.equal(itemOwner('s1_holdco_name'), 1); assert.equal(itemOwner('s2_notice_address'), 2);
  assert.equal(itemOwner('shares'), 0); assert.equal(itemOwner('s0_x'), 0); assert.equal(itemOwner('s10_x'), 0);
  assert.equal(fieldLabel('s2_notice_address'), 'Notice address');
});
