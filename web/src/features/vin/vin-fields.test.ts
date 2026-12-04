import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { VIN_FIELDS, VIN_NOT_FIELDS } from './vin-fields.ts';

const root = new URL('../../../', import.meta.url).pathname;
const read = (f: string) => readFileSync(join(root, f), 'utf8');

test('REQ-194: every listed VIN field uses the camera and photo reader', () => {
  for (const f of VIN_FIELDS) {
    const src = read(f.file);
    const needle = f.reader === 'VinScan' ? '<VinScan' : f.reader === 'VinEntry' ? '<VinEntry' : "type: 'vin'";
    assert.ok(src.includes(needle), `${f.file} (${f.where}) does not use ${f.reader}`);
  }
});

test('REQ-194: the places that type a VIN through VinEntry or the Act form are the ones listed', () => {
  // VinEntry itself carries the VinScan; Act turns type "vin" into the same reader
  assert.ok(read('src/features/vin/VinEntry.tsx').includes('<VinScan'));
  assert.ok(read('src/features/admin/Act.tsx').includes("f.type === 'vin'") && read('src/features/admin/Act.tsx').includes('<VinScan'));
});

test('REQ-194: a file that asks for a VIN and is not in the list fails (a new VIN field needs the camera)', () => {
  const known = new Set([...VIN_FIELDS.map((f) => f.file), ...VIN_NOT_FIELDS, 'src/features/admin/Act.tsx']);
  const out: string[] = [];
  const walk = (dir: string) => {
    for (const n of readdirSync(join(root, dir))) {
      const rel = `${dir}/${n}`;
      const st = statSync(join(root, rel));
      if (st.isDirectory()) { if (n !== 'node_modules' && n !== 'generated') walk(rel); continue; }
      if (!/\.tsx$/.test(n) || known.has(rel)) continue;
      const src = read(rel);
      // a VIN input: a label or Field called VIN, or a field of type 'vin'
      if (/(label="VIN"|label: '[^']*VIN[^']*'|>VIN<\/label>|type: 'vin')/.test(src)) out.push(rel);
    }
  };
  walk('src');
  assert.deepEqual(out, [], `VIN fields not in vin-fields.ts: ${out.join(', ')}`);
});
