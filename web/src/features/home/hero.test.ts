// The hero's fleet slides (release 28, B5): the cross-fade keyframes.   npm run test:unit
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { heroKeyframes } from './hero-keyframes.ts';

test('one car: no animation; three cars: 18 seconds, each in for 6', () => {
  assert.equal(heroKeyframes(1), '');
  const k = heroKeyframes(3);
  assert.match(k, /^@keyframes hero-slides-3\{0%\{opacity:0\}5\.556%\{opacity:1\}33\.333%\{opacity:1\}38\.889%\{opacity:0\}100%\{opacity:0\}\}$/);
});

test('drive-through: arrives from the right, drives off to the left, then resets', async () => {
  const { driveKeyframes } = await import('./hero-keyframes.ts');
  assert.equal(driveKeyframes(1), '');
  const k = driveKeyframes(3);
  assert.match(k, /^@keyframes reel-drive-3\{0%\{opacity:1;transform:translate3d\(100%,0,0\)/);
  assert.match(k, /translate3d\(-100%,0,0\)\}/);
  assert.match(k, /100%\{opacity:0;transform:translate3d\(100%,0,0\)\}\}$/);
});
