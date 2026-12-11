// The phone fills the registry form with the website's own filler on the shims (pdf-shim.ts). This test fills the
// publisher's real (encrypted) forms with the shims in place of Node's zlib streams and Web Crypto, and reads the result
// back with Node's own: every value filled on the shims is in the file, and the reverse holds too.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { randomFillSync } from 'node:crypto';
import { fillPdf, type Spec } from '../../../../web/src/features/official-forms/fill.ts';
import { filledValues } from '../../../../web/src/features/official-forms/pdf-update.ts';
import { installPdfShims } from './pdf-shim.ts';

const FIX = new URL('../../../../web/tests/fixtures/official-forms/', import.meta.url);
const MAPS = JSON.parse(readFileSync(new URL('../../../../web/src/features/official-forms/maps.generated.json', import.meta.url) as unknown as string, { encoding: 'utf8' })) as Record<string, { map: Record<string, Spec> }>;
const g = globalThis as Record<string, unknown>;
const NATIVE = { CompressionStream: g.CompressionStream, DecompressionStream: g.DecompressionStream, crypto: globalThis.crypto };
const restore = () => { g.CompressionStream = NATIVE.CompressionStream; g.DecompressionStream = NATIVE.DecompressionStream; Object.defineProperty(globalThis, 'crypto', { value: NATIVE.crypto, configurable: true, writable: true }); };
const shim = () => installPdfShims((a) => randomFillSync(a), true);

test('the registry forms fill on the phone shims exactly as in the browser, encrypted as published', async () => {
  for (const code of ['SR-LV-006', 'SR-LV-012', '013-0169', '013-1155']) {
    const map = MAPS[code]!.map;
    const values = Object.fromEntries(Object.entries(map).filter(([, s]) => !s.type || s.type === 'text').slice(0, 6).map(([n], i) => [n, `T${i} ${code}`]));
    const bytes = new Uint8Array(readFileSync(new URL(`${code}.pdf`, FIX) as unknown as string));
    try {
      shim();
      const phone = await fillPdf(bytes.slice(), values, map);
      restore();
      const browser = await fillPdf(bytes.slice(), values, map);
      assert.deepEqual(phone.filled, browser.filled, `${code}: the same boxes filled`);
      assert.ok(phone.filled.length > 0, `${code}: something filled`);
      // read with the browser's tools (a value cut to its box's length is cut the same way on both)
      const read = await filledValues(phone.bytes);
      const want = await filledValues(browser.bytes);
      for (const n of phone.filled) { assert.ok(read[n], `${code}: ${n} reads back`); assert.equal(read[n], want[n], `${code}: ${n}`); }
      shim();
      const back = await filledValues(browser.bytes);
      for (const n of browser.filled) assert.equal(back[n], want[n], `${code}: the shims read the browser's file`);
    } finally { restore(); }
  }
});
