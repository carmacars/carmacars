import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GAMES, JAR_MAX, JAR_MIN, jarCookies, jarRound, jarVerdict } from './rules.ts';

// 7343 (REQ-1250): the cookie jar. Every guess wins the drawn prize, so the rules only fix what is shown.
const seeded = (seed: number) => () => { seed = (seed * 1664525 + 1013904223) % 4294967296; return seed / 4294967296; };

test('the cookie jar is a game of its own, after the gas pump, as the database lists it', () => {
  assert.equal(GAMES[GAMES.length - 1], 'jar');
  assert.equal(new Set(GAMES).size, GAMES.length);
});

test('a jar holds between the minimum and the maximum, and the three guesses are different, in order, with the right one among them', () => {
  for (let s = 1; s <= 500; s++) {
    const r = jarRound(seeded(s));
    assert.ok(r.count >= JAR_MIN && r.count <= JAR_MAX, `count ${r.count}`);
    assert.equal(r.choices.length, 3);
    assert.ok(r.choices[0]! < r.choices[1]! && r.choices[1]! < r.choices[2]!, r.choices.join(','));
    assert.ok(r.choices.includes(r.count));
    assert.ok(r.choices[0]! > 0);
  }
  assert.equal(jarRound(() => 0).count, JAR_MIN);
  assert.equal(jarRound(() => 0.999999).count, JAR_MAX);
});

test('the words after a guess: spot on, close (within 10 percent) or not quite', () => {
  assert.equal(jarVerdict(60, 60), 'spot');
  assert.equal(jarVerdict(64, 60), 'close');
  assert.equal(jarVerdict(54, 60), 'close');
  assert.equal(jarVerdict(40, 60), 'off');
  assert.equal(jarVerdict(26, 24), 'close');
});

test('one cookie for each in the count, all inside the jar', () => {
  for (const n of [JAR_MIN, 50, JAR_MAX]) {
    const c = jarCookies(n, seeded(n));
    assert.equal(c.length, n);
    for (const k of c) assert.ok(k.x >= 6 && k.x <= 94 && k.y >= 0 && k.y <= 100, `${k.x},${k.y}`);
  }
});
