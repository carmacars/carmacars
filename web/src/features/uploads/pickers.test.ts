// REQ-713 (Dec 4): staff could not add photos on check-ins and check-outs. The field checklist's buttons opened the camera
// only (capture="environment": no camera roll, no Files on an iPhone) and took images only, and the Returned dialog had no
// picker at all. Every check-in and check-out picker now takes photos and PDF scans from the camera roll or Files.
//   npm run test:unit
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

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
