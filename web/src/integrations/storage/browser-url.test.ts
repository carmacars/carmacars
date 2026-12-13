import test from 'node:test';
import assert from 'node:assert/strict';
import { siteOriginFor, storageLink } from './browser-url.ts';

test('a signed link starts with the site, not the API', () => {
  const u = storageLink('https://carmacars.ca/', '/object/sign/documents/a%20b.pdf?token=t');
  assert.equal(u, 'https://carmacars.ca/storage/v1/object/sign/documents/a%20b.pdf?token=t');
  assert.ok(!u.includes('api.carmacars.ca'));
});
test('a path without a leading slash still joins', () => assert.equal(storageLink('https://carmacars.ca', 'object/x'), 'https://carmacars.ca/storage/v1/object/x'));
test('only an https address is a site origin', () => {
  assert.equal(siteOriginFor('https://carmacars.ca/'), 'https://carmacars.ca');
  assert.equal(siteOriginFor('http://localhost:3000'), undefined);
});

// REQ-239: the deck video's four private files, signed for the visit; no player while any file is missing
test('the deck video is the four signed files, or nothing when one is missing', async () => {
  const { deckVideoUrls } = await import('../../features/deck/video.ts');
  const signed: string[] = [];
  const v = await deckVideoUrls(async (k) => { signed.push(k); return storageLink('https://carmacars.ca', `/object/sign/investor-media/${k}?token=t`); });
  assert.ok(v);
  assert.deepEqual(signed.sort(), ['deck-video/captions.vtt', 'deck-video/carmacars-investor-1080p.mp4', 'deck-video/carmacars-investor-720p.mp4', 'deck-video/poster.jpg']);
  assert.equal(v.hd, 'https://carmacars.ca/storage/v1/object/sign/investor-media/deck-video/carmacars-investor-1080p.mp4?token=t');
  assert.ok(!Object.values(v).some((u) => u.includes('api.carmacars.ca')));
  assert.equal(await deckVideoUrls(async (k) => { if (k.endsWith('poster.jpg')) throw new Error('Object not found'); return k; }), null);
});
