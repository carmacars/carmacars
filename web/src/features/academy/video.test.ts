import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { BRAND, INTRO_S, LESSON_FONTS, LESSON_RENDER_VERSION, itemAlpha, playedEnough, sceneAt, timeline } from './video.ts';
import type { Scene } from './model.ts';

const sc = (n: number): Scene => ({ caption: 'c', say: Array.from({ length: n }, () => 'word').join(' '), visual: { kind: 'title', heading: 'h' } });

test('the video lasts the intro card and the scenes (captions-only timing without a voice)', () => {
  const tl = timeline([sc(1), sc(26)]);
  assert.equal(INTRO_S, 2);
  assert.deepEqual(tl.durations, [3, 11.2]);
  assert.deepEqual(tl.starts, [2, 5]);
  assert.equal(tl.total, 16.2);
});

test('REQ-154: with the voice, each scene lasts as long as its voice and pause', () => {
  const tl = timeline([sc(1), sc(26)], [4.25, 9.5]);
  assert.deepEqual(tl.durations, [4.25, 9.5]);
  assert.deepEqual(tl.starts, [2, 6.25]);
  assert.equal(tl.total, 15.8);
  assert.equal(LESSON_RENDER_VERSION, 3, 'the look with the voice (5393 app.academy_video_look)');
});

test('the scene at a time', () => {
  const tl = timeline([sc(1), sc(26)]);
  assert.deepEqual(sceneAt(tl, 0), { index: 0, into: 0 });
  assert.deepEqual(sceneAt(tl, 6), { index: 1, into: 1 });
  assert.equal(sceneAt(tl, 99).index, 1);
  assert.deepEqual(sceneAt({ starts: [], durations: [] }, 1), { index: 0, into: 0 });
});

test('items arrive one by one', () => {
  assert.equal(itemAlpha(0, 0), 0);
  assert.equal(itemAlpha(0, 1), 1);
  assert.ok(itemAlpha(2, 0.9) === 0 && itemAlpha(2, 1.5) === 1);
});

test('REQ-154: a lesson video counts as watched only when most of it was played', () => {
  assert.equal(playedEnough([[0, 60]], 60), true);
  assert.equal(playedEnough([[0, 30], [40, 60]], 60), true);
  assert.equal(playedEnough([[0, 5], [55, 60]], 60), false, 'seeking to the end does not count');
  assert.equal(playedEnough([], 60), false);
  assert.equal(playedEnough([[0, 10]], Number.NaN), false);
});

test('REQ-154 (Nov 28 12:09): the video draws the CarmaCars brand of tokens.css', () => {
  const tokens = readFileSync(new URL('../../styles/tokens.css', import.meta.url), 'utf8');
  const tok = (name: string) => new RegExp(`--${name}:\\s*(#[0-9A-Fa-f]{6})`).exec(tokens)?.[1]?.toUpperCase();
  assert.equal(BRAND.red, tok('red-600'));
  assert.equal(BRAND.redInk, tok('red-400'));
  assert.equal(BRAND.bg, tok('grey-950'));
  assert.equal(BRAND.muted, tok('grey-300'));
  assert.equal(BRAND.ok, tok('ui-ok-on-ink'));
  assert.equal(BRAND.warn, tok('ui-warn-on-ink'));
  assert.match(LESSON_FONTS.display, /^"Inter Display"/);
  assert.match(LESSON_FONTS.text, /^Inter/);
});
