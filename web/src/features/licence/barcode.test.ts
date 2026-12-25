// The back's barcode read from a photo, in pure JavaScript (release 31, D2). The fixture is a made-up card: a PDF417
// of invented AAMVA data on a grey card, turned two degrees. npm run test:unit
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { decodeImage, readPdf417, shrink, smallJpegDataUrl } from './barcode.ts';
import { parseAamva } from './aamva.ts';

const photo = new Uint8Array(readFileSync(new URL('./fixtures/back-fake.jpg', import.meta.url)));

test('barcode: the PDF417 on a photo of the back, read and parsed', () => {
  const img = decodeImage(photo)!;
  assert.ok(img.width > 900);
  const text = readPdf417(img);
  assert.ok(text, 'barcode read');
  const f = parseAamva(text!)!;
  assert.equal(f.last_name, 'Driver');
  assert.equal(f.date_of_birth, '1990-12-25');
  assert.equal(f.issuer, 'ON');
});

test('barcode: no barcode, no text; a small JPEG for the vision model', () => {
  const img = decodeImage(photo)!;
  const blank = { width: 400, height: 300, data: new Uint8Array(400 * 300 * 4).fill(200) };
  assert.equal(readPdf417(blank), null);
  assert.equal(shrink(img, 300).width, 300);
  assert.match(smallJpegDataUrl(img, 300), /^data:image\/jpeg;base64,\/9j\//);
  assert.equal(decodeImage(new Uint8Array([1, 2, 3])), null);
});

// REQ-1377: how renters send it: a screenshot of the card on a rough table, small, a little turned. Only 2 of the waiting
// licences were read by their barcode before, so the site approved almost nobody by itself.
test('REQ-1377: the barcode of a small card on a rough background, upright, upside down and on its side', () => {
  const card = shrink(decodeImage(photo)!, 500);
  const W = 1000, H = 1500, data = new Uint8Array(W * H * 4);
  let seed = 7; const noise = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) >> 16;
  for (let i = 0; i < W * H; i++) { const v = 70 + (noise() % 90); data.set([v, v, v, 255], i * 4); }
  for (let y = 0; y < card.height; y++) data.set(card.data.subarray(y * card.width * 4, (y + 1) * card.width * 4), ((y + 500) * W + 150) * 4);
  const turn = (p: { width: number; height: number; data: Uint8Array }) => {
    const out = new Uint8Array(p.data.length);
    for (let y = 0; y < p.height; y++) for (let x = 0; x < p.width; x++) out.set(p.data.subarray((y * p.width + x) * 4, (y * p.width + x) * 4 + 4), (x * p.height + p.height - 1 - y) * 4);
    return { width: p.height, height: p.width, data: out };
  };
  let img = { width: W, height: H, data };
  for (const way of ['upright', 'on its side', 'upside down', 'on its other side']) {
    assert.equal(parseAamva(readPdf417(img) ?? '')?.last_name, 'Driver', way);
    img = turn(img);
  }
});
