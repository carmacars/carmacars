// REQ-713 (Dec 4): staff could not add photos on check-ins and check-outs. The field checklist's buttons opened the camera
// only (capture="environment": no camera roll, no Files on an iPhone) and took images only, and the Returned dialog had no
// picker at all. Every check-in and check-out picker now takes photos and PDF scans from the camera roll or Files.
//   npm run test:unit
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { NOT_ARRIVED, sendFailure, sendFileWith, type SendError, type SendIo } from './send-file.ts';
import type { PutResult } from './put-progress.ts';

const FILES = ['features/field/Checklist.tsx', 'features/field/JobChecklist.tsx', 'features/field/FieldReport.tsx', 'features/checkins/Checklist.tsx',
  'features/handover/PhotoPicker.tsx', 'features/handover/DashReading.tsx'];
const src = (f: string) => readFileSync(new URL(`../../${f}`, import.meta.url), 'utf8');

test('check-in and check-out photo pickers are not camera only and take PDF scans (the selfie and the video aside)', () => {
  const bad: string[] = [];
  for (const f of FILES) {
    // the whole tag, to its closing "/>" (an onChange arrow holds a ">")
    for (const m of src(f).matchAll(/<input\b[\s\S]*?\/>/g)) {
      const tag = m[0];
      if (!/type="file"/.test(tag) || /capture="user"|accept="video/.test(tag)) continue;
      if (/capture=/.test(tag) || !/accept=\{PHOTO_ACCEPT\}/.test(tag)) bad.push(`${f}: ${tag.slice(0, 80)}`);
    }
  }
  assert.deepEqual(bad, []);
});

test('the Returned dialog opens the one-screen check-out with its photo picker', () => {
  const s = src('features/handover/ReturnedButton.tsx');
  assert.match(s, /<HandoverOneScreen [^>]*kind="return"/);
});

// REQ-1312: one shared sender: three tries, a new link each, our own server last, and the real reason said.
const tryAll = async (answers: PutResult[], o: { online?: boolean; confirm?: Array<{ ok: true; data: null } | { ok: false; message: string; code?: string }> } = {}) => {
  const puts: string[] = [], said: string[] = [], waits: number[] = []; let links = 0;
  const io: SendIo = { put: async (url, _b, h, _p, m) => { puts.push(`${m ?? 'PUT'} ${url}${h['x-upload-ticket'] ? ` ${h['x-upload-ticket']}` : ''}`); return answers.shift() ?? { ok: true }; },
    online: () => o.online ?? true, wait: async (ms) => { waits.push(ms); }, report: (m) => { said.push(m); } };
  const r = await sendFileWith(io, { body: new Blob(['x']), link: async () => ({ ok: true, data: { url: `/s/${++links}`, headers: { 'content-type': 'image/jpeg' }, ticket: `t${links}` } }),
    confirm: o.confirm ? async () => o.confirm!.shift()! : undefined }).then(() => 'sent', (e: SendError) => e.why);
  return { r, puts, said, waits };
};
test('REQ-1312: a dropped send is tried again with a new link; a storage refusal goes through our own server at once', async () => {
  assert.deepEqual(await tryAll([]), { r: 'sent', puts: ['PUT /s/1'], said: [], waits: [] });
  const drop = await tryAll([{ ok: false, why: 'network', status: 0 }]);
  assert.deepEqual([drop.r, drop.puts, drop.waits], ['sent', ['PUT /s/1', 'PUT /s/2'], [600]]);
  assert.match(drop.said[0]!, /^upload recovered: Load failed/);   // filed with the network errors: no To do
  const refused = await tryAll([{ ok: false, why: 'refused', status: 400 }]);
  assert.deepEqual([refused.r, refused.puts], ['sent', ['PUT /s/1', 'POST /api/uploads/relay t2']]);
  assert.equal((await tryAll([], { confirm: [{ ok: false, code: NOT_ARRIVED, message: '' }, { ok: true, data: null }] })).r, 'sent');
});
test('REQ-1312: every try failed: the reason, logged for us unless the phone is offline; our own answer is final', async () => {
  const no: PutResult = { ok: false, why: 'network', status: 0 };
  const all = await tryAll([no, { ...no }, { ...no }]);
  assert.equal(all.r, 'network'); assert.equal(all.puts.length, 3); assert.match(all.said[0]!, /^upload failed: storage network, storage network, our server network/);
  const off = await tryAll([], { online: false });
  assert.deepEqual([off.r, off.puts, off.said], ['offline', [], []]);
  assert.equal((await tryAll([], { confirm: [{ ok: false, message: 'This is not an image.' }] })).puts.length, 1);
  for (const w of ['offline', 'network', 'timeout', 'refused'] as const) assert.match(sendFailure(w), /Send again/);
});
test('REQ-1312: storage never sees the site cookies: over 8 KB of them it refused every upload of that browser', () => {
  const caddy = readFileSync(new URL('../../../../infra/vps/web/site.caddy', import.meta.url), 'utf8');
  const at = caddy.indexOf('/storage/v1/*');
  assert.match(caddy.slice(at, at + 1500), /header_up -Cookie/);
});
