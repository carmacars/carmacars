import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { BRAND, LESSON_H, LESSON_RENDER_VERSION, LESSON_W } from './video.ts';
import { brandProblems, frameColours, voiceProblems } from './video-check.ts';

// REQ-154 (Nov 29): a lesson video without a voice track or the CarmaCars brand fails the check that gates every stored
// video (web/scripts/academy-video-check.mjs, run by academy-videos.mjs before storing and on every stored video).
const rgb = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
/** a frame of the background colour with boxes of other colours, as the RGB bytes ffmpeg gives */
function frame(bg: string, boxes: Array<[string, number]>): Uint8Array {
  const n = LESSON_W * LESSON_H, out = new Uint8Array(n * 3);
  const fill = (from: number, count: number, c: number[]) => { for (let i = from; i < from + count; i++) out.set(c, i * 3); };
  fill(0, n, rgb(bg));
  let at = 0;
  for (const [c, share] of boxes) { const k = Math.round(n * share); fill(at, k, rgb(c)); at += k; }
  return out;
}
const intro = frame(BRAND.bg, [['#FFFFFF', 0.01], [BRAND.red, 0.0015]]);
const scene = frame(BRAND.bg, [['#FFFFFF', 0.05], [BRAND.redInk, 0.002], [BRAND.red, 0.005]]);

test('REQ-154: a video with the voice and the brand passes', () => {
  assert.deepEqual(voiceProblems([{ codec_type: 'video' }, { codec_type: 'audio', duration: '61.9' }], 62, -21.4), []);
  assert.deepEqual(brandProblems(intro, scene), []);
});

test('REQ-154: no audio track, a short one or silence fails', () => {
  assert.deepEqual(voiceProblems([{ codec_type: 'video', duration: 62 }], 62, null), ['no audio track']);
  assert.match(voiceProblems([{ codec_type: 'audio', duration: 10 }], 62, -20).join(), /10.0 s of 62.0 s/);
  assert.deepEqual(voiceProblems([{ codec_type: 'audio', duration: 62 }], 62, -91), ['the audio is silent']);
  assert.deepEqual(voiceProblems([{ codec_type: 'audio', duration: 62 }], 62, null), ['the audio is silent']);
});

test('REQ-154: frames without the CarmaCars intro or colours fail', () => {
  const grey = frame('#E5E7EB', [['#1D4ED8', 0.05]]);
  assert.equal(brandProblems(grey, grey).length, 2, 'a light, blue look is not CarmaCars');
  assert.deepEqual(brandProblems(frame(BRAND.bg, [[BRAND.red, 0.002]]), scene), ['no CarmaCars intro card (logo and red bar on the dark stage)'], 'no logo');
  assert.deepEqual(brandProblems(intro, frame(BRAND.bg, [['#FFFFFF', 0.05]])), ['the scenes are not in the CarmaCars colours'], 'no CarmaCars red');
  const c = frameColours(intro);
  assert.ok(c.dark > 0.9 && c.white > 0.009 && c.red > 0.001);
});

test('REQ-154: the render job checks every file before it stores it, muxes the voice, and the workflow checks every stored video', () => {
  const job = readFileSync(new URL('../../../scripts/academy-videos.mjs', import.meta.url), 'utf8');
  assert.match(job, /checkVideo\(file\)/);
  assert.match(job, /'-map', '1:a'/);
  const wf = readFileSync(new URL('../../../../.github/workflows/academy-videos.yml', import.meta.url), 'utf8');
  assert.match(wf, /academy-video-check\.mjs --base/);
});

test('REQ-154: the job draws the look the database offers (LESSON_RENDER_VERSION = app.academy_video_look() of the latest migration)', () => {
  const dir = new URL('../../../../supabase/migrations/', import.meta.url);
  const files = readdirSync(dir).filter((f) => f.endsWith('.sql')).sort();
  let look: number | null = null;
  for (const f of files) {
    const m = /function app\.academy_video_look\(\)[^$]*\$\$\s*select\s+(\d+)\s*\$\$/i.exec(readFileSync(new URL(f, dir), 'utf8'));
    if (m) look = Number(m[1]);
  }
  assert.notEqual(look, null, 'a migration defines app.academy_video_look()');
  assert.equal(LESSON_RENDER_VERSION, look);
});
