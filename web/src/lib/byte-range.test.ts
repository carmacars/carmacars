import { test } from 'node:test';
import assert from 'node:assert/strict';
import { byteRange } from './byte-range.ts';
import { cardDrive } from './card-drive.ts';
import { describe, it } from 'node:test';

test('REQ-154: byte ranges for the lesson videos', () => {
  assert.deepEqual(byteRange('bytes=0-1', 100), [0, 1], 'Safari asks for the first two bytes first');
  assert.deepEqual(byteRange('bytes=10-', 100), [10, 99]);
  assert.deepEqual(byteRange('bytes=-20', 100), [80, 99]);
  assert.deepEqual(byteRange('bytes=90-500', 100), [90, 99]);
  assert.equal(byteRange(null, 100), null);
  assert.equal(byteRange('bytes=0-1,5-6', 100), null, 'several ranges: the whole file');
  assert.equal(byteRange('bytes=200-', 100), 'bad');
});

// folded from card-drive.test.ts (test budget)

const base = { path: 'a.jpg', alt: '' };
describe('a car card drives off for every cover but the placeholder (REQ-1157)', () => {
  it('a sample cover with no matte pulls the whole photo away', () => {
    assert.deepEqual(cardDrive({ ...base, sample: true, shot: 'side-left' }), { kind: 'photo', toward: 'left' });
    assert.deepEqual(cardDrive({ ...base, sample: true, shot: 'side-right' }), { kind: 'photo', toward: 'right' });
  });
  it('a sample cover with a matte drives with it', () => {
    const cutout = { path: 'm.png', width: 1, height: 1, facing: 'left' as const, kind: 'matte' as const, plate: 'p.jpg', box: { x: 0, y: 0, w: 1, h: 1 } };
    assert.equal(cardDrive({ ...base, sample: true, cutout }).kind, 'matte');
  });
  it('a real cover with no matte pulls away; the coming-soon placeholder and no cover stay still', () => {
    assert.equal(cardDrive({ ...base }).kind, 'photo');
    assert.equal(cardDrive({ ...base, placeholder: true }).kind, 'none');
    assert.equal(cardDrive(null).kind, 'none');
  });
});
