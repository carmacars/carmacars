import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { localhostIn, scanForLocalhost } from './localhost-scan.ts';
import { GET as manifest } from '../../app/manifest.webmanifest/route.ts';

const read = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8');

// REQ-287: no localhost address in the head, the manifest or the headers of the public site.
test('localhost scan: finds each way a localhost address shows up', () => {
  for (const s of ['http://localhost:3000/', 'https://localhost', '//127.0.0.1:54321/x', 'url=0.0.0.0:3000', 'http://[::1]:3000', '"localhost:3000"']) assert.ok(localhostIn(s).length > 0, s);
  for (const s of ['https://carmacars.ca/', 'https://notlocalhost.example/', 'a localhosting plan', 'https://carmacars.ca/localhost-guide']) assert.deepEqual(localhostIn(s), [], s);
});
test('localhost scan: the head, the manifest and the headers are named', () => {
  const hits = scanForLocalhost({
    head: '<html><head><link rel="manifest" href="http://localhost:3000/manifest.webmanifest"></head><body>http://localhost:3000/ok in the body</body></html>',
    manifest: '{"start_url":"http://127.0.0.1:3000/app"}', headers: { location: 'http://localhost:3000/x', 'x-ok': 'https://carmacars.ca' } });
  assert.deepEqual(hits.map((h) => h.split(':')[0]), ['head', 'manifest', 'header location']);
  assert.deepEqual(scanForLocalhost({ head: '<head><link href="http://localhost:3000/a"></head>' }, 'http://localhost:3000'), []);
});
test('localhost scan: the manifest the site serves holds the name and no localhost address', async () => {
  const text = await manifest().text();
  const m = JSON.parse(text) as { name: string; short_name: string; id: string; start_url: string; scope: string };
  assert.equal(m.name, 'CarmaCars'); assert.equal(m.short_name, 'CarmaCars');
  for (const u of [m.id, m.start_url, m.scope]) assert.ok(u.startsWith('/'), `${u} is a path on the site, so it opens at the public address`);
  assert.deepEqual(localhostIn(text), []);
});
test('localhost scan: the production deploy builds with the public address, and no source names a localhost address in the head', () => {
  const deploy = read('../../../../.github/workflows/deploy-vps.yml');
  assert.match(deploy, /APP_URL: https:\/\/carmacars\.ca\b/);
  assert.match(deploy, /NEXT_PUBLIC_APP_URL="\$APP_URL"/);
  assert.deepEqual(localhostIn(read('../../app/layout.tsx')), []);
  assert.deepEqual(localhostIn(read('../../app/manifest.webmanifest/route.ts')), []);
});
