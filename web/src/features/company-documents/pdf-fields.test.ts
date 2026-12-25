import test from 'node:test';
import assert from 'node:assert/strict';
import { PDFDocument, PDFName, PDFString, StandardFonts, degrees } from 'pdf-lib';
import { detectBoxes, type PageText } from './pdf-detect.ts';
import { layoutProblems, parseLayout, remapSigners, serializeLayout, type Box } from './pdf-layout.ts';
import { pdfRunsCode } from './pdf-safe.ts';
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

// ---------------------------------------------------------------- REQ-1339: Send to sign
test('REQ-1339: one run of text with two lines gives two places at the lines, and text places only when asked', () => {
  const run = { str: 'Signature: ____________ Date: ______', x: 72, y: 200, w: 360, h: 10 };
  const title = { str: 'Title: ____________', x: 72, y: 160, w: 190, h: 10 };
  const prose = { str: 'Company', x: 72, y: 600, w: 40, h: 10 };
  const page: PageText = { page: 1, width: 612, height: 792, items: [run, title, prose] };
  const plain = detectBoxes([page], 1);
  assert.deepEqual(plain.map((b) => b.kind), ['signature', 'date']);
  // the signature sits on its line (11 of 36 characters in), the date on the second line
  assert.ok(Math.abs(plain[0]!.x * 612 - (72 + 110)) < 2, String(plain[0]!.x * 612));
  assert.ok(plain[1]!.x * 612 > 72 + 295);
  const all = detectBoxes([page], 1, true);
  assert.deepEqual(all.map((b) => [b.kind, b.label]), [['signature', undefined], ['date', undefined], ['text', 'Title']]);
});

test('REQ-1339: a text place keeps its label; changed signers keep their places', () => {
  const boxes: Box[] = [{ kind: 'signature', page: 1, x: 0.1, y: 0.1, w: 0.3, h: 0.05, signer: 0 }, { kind: 'text', page: 1, x: 0.1, y: 0.2, w: 0.3, h: 0.02, signer: 1, label: 'Title; or, <b>' }, { kind: 'signature', page: 1, x: 0.5, y: 0.1, w: 0.3, h: 0.05, signer: 1 }];
  const back = parseLayout(serializeLayout(boxes));
  assert.equal(back.length, 3);
  assert.equal(back[1]!.label, 'Title or b');
  assert.equal(parseLayout('s,1,0.1,0.1,0.3,0.05,0,Extra').length, 0, 'only a text place has an eighth part');
  // the second signer moves to first, a new one joins, the first leaves
  assert.deepEqual(remapSigners(back, [1, null]).map((b) => [b.kind, b.signer]), [['text', 0], ['signature', 0]]);
});

test('REQ-1339: a turned page is stamped where it is seen, and what was typed is on it', async () => {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  for (const angle of [0, 90, 180, 270]) {
    const src = await PDFDocument.create();
    src.addPage([612, 792]).setRotation(degrees(angle));
    const out = await stampPdf({ source: await src.save(), boxes: parseLayout('t,1,0.5,0.25,0.3,0.03,0,Title;n,1,0.1,0.7,0.3,0.03,0'), title: 'Test', sourceSha: 'a'.repeat(64), createdAt: new Date('2026-12-01T12:00:00Z'),
      signers: [{ name: 'Ada Signer', role: 'Signer', signedAt: '2026-12-01T12:00:00Z', method: 'drawn', typedName: 'Ada Signer', answers: { 0: 'Director' }, viewedAt: '2026-12-01T11:00:00Z' }] });
    const doc = await pdfjs.getDocument({ data: out, verbosity: 0 }).promise;
    const pg = await doc.getPage(1); const vp = pg.getViewport({ scale: 1 });
    const items = (await pg.getTextContent()).items as Array<{ str: string; transform: number[] }>;
    const at = (t: string) => { const i = items.find((x) => x.str === t)!; const [u, v] = vp.convertToViewportPoint(i.transform[4]!, i.transform[5]!) as [number, number]; return [u / vp.width, v / vp.height]; };
    const [x, y] = at('Director');
    assert.ok(Math.abs(x! - 0.5) < 0.01 && y! > 0.25 && y! < 0.281, `${angle}: ${x}, ${y}`);
    const [x2, y2] = at('Ada Signer');
    assert.ok(Math.abs(x2! - 0.1) < 0.01 && y2! > 0.7 && y2! < 0.731, `${angle}: ${x2}, ${y2}`);
    const cert = ((await (await doc.getPage(2)).getTextContent()).items as Array<{ str: string }>).map((i) => i.str).join(' ');
    assert.match(cert, /Opened/); assert.match(cert, /full name typed: Ada Signer/);
  }
});

test('REQ-1339: a box on a page or for a signer that is not there stops the signed copy, it is never skipped', async () => {
  const signers = [{ name: 'Ada Signer', role: 'Signer', signedAt: '2026-12-01T12:00:00Z', method: 'typed', typedName: 'Ada Signer' }];
  const stamp = async (layout: string) => stampPdf({ source: await sample(), boxes: parseLayout(layout), title: 'Test', sourceSha: 'a'.repeat(64), createdAt: new Date('2026-12-01T12:00:00Z'), signers });
  await assert.rejects(stamp('s,1,0.1,0.1,0.3,0.05,0;s,9,0.1,0.1,0.3,0.05,0'), /page 9/);
  await assert.rejects(stamp('s,1,0.1,0.1,0.3,0.05,3'), /signer 4/);
});

test('REQ-1339: a PDF that runs a script or a program is refused, wherever the action hangs; a plain one is not', async () => {
  const reopened = async (change: (d: PDFDocument) => void) => { const d = await PDFDocument.load(await sample()); change(d); return pdfRunsCode(await PDFDocument.load(await d.save())); };
  assert.equal(await reopened(() => undefined), false);
  assert.equal(await reopened((d) => d.addJavaScript('x', 'app.alert(1)')), true);
  assert.equal(await reopened((d) => d.catalog.set(PDFName.of('OpenAction'), d.context.obj({ S: 'Launch', F: PDFString.of('a.exe') }))), true);
  assert.equal(await reopened((d) => d.getPage(0).node.set(PDFName.of('AA'), d.context.obj({ O: { S: 'JavaScript', JS: PDFString.of('x') } }))), true);
  // a link to a web page is not a script
  assert.equal(await reopened((d) => d.getPage(0).node.set(PDFName.of('Annots'), d.context.obj([{ Type: 'Annot', Subtype: 'Link', A: { S: 'URI', URI: PDFString.of('https://example.com') } }]))), false);
});
