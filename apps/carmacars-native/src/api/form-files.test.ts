// REQ-1321 (Dec 26 2026): no photo, document or voice note ever left the app. The form goes through Expo's own code here (the
// installed version), so a file sent in a way it refuses fails this test, also after an update of Expo.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import path from 'node:path';
import { createClient } from './client.ts';

const expo = async <T>(file: string): Promise<T> => {
  const src = stripTypeScriptTypes(readFileSync(path.join(import.meta.dirname, '../../node_modules/expo/src/winter', file), 'utf8'), { mode: 'transform' })
    .replace(/^import .*blobUtils';$/m, 'const blobToArrayBufferAsync = (b) => b.arrayBuffer();');
  return await import(`data:text/javascript;base64,${Buffer.from(src).toString('base64')}`) as T;
};
const { convertFormDataAsync } = await expo<{ convertFormDataAsync(f: unknown): Promise<{ body: Uint8Array<ArrayBuffer>; boundary: string }> }>('fetch/convertFormData.ts');
const { installFormDataPatch } = await expo<{ installFormDataPatch(f: unknown): void }>('FormData.ts');

/** React Native's own form: pairs in _parts, with Expo's additions. */
class PhoneForm { _parts: Array<[string, unknown]> = []; append(k: string, v: unknown) { this._parts.push([k, v]); } }
installFormDataPatch(PhoneForm);

const phone = async (work: (api: ReturnType<typeof createClient>, got: FormData[]) => Promise<void>, readFile: (uri: string) => Promise<Uint8Array>) => {
  const web = globalThis.FormData; const got: FormData[] = [];
  globalThis.FormData = PhoneForm as unknown as typeof FormData;
  try {
    const send = async (_: string, init: RequestInit) => {
      const { body, boundary } = await convertFormDataAsync(init.body);
      got.push(await new Response(body, { headers: { 'content-type': `multipart/form-data; boundary=${boundary}` } }).formData() as unknown as FormData);
      return { status: 200, json: async () => ({ ok: true, data: { key: 'k1' } }) } as Response;
    };
    await work(createClient({ baseUrl: 'https://carmacars.ca', fetch: send as unknown as typeof fetch, readFile, appVersion: '1.0.0', platform: 'ios',
      session: { get: async () => ({ access_token: 'a', refresh_token: 'r', expires_at: Date.now() / 1000 + 3600, user: { id: 'u1', email: null, phone: null } }) as never, set: async () => undefined } }), got);
  } finally { globalThis.FormData = web; }
};
const jpg = new TextEncoder().encode('the photo');

test('a photo leaves the app with its bytes, its type and its fields', async () => {
  const pic = { uri: 'file:///field-photos/a.jpg', name: 'my photo.jpg', type: 'image/jpeg' };
  await phone(async (api, got) => {
    const r = await api.upload('field.photo', { id: 'j1' }, pic, { shot: 'front', seq: '1' });
    assert.deepEqual(r, { ok: true, data: { key: 'k1' } });
    const f = got[0]!.get('file') as File;
    assert.equal(await f.text(), 'the photo');
    assert.deepEqual([f.name, f.type, got[0]!.get('shot'), got[0]!.get('seq')], ['my-photo.jpg', 'image/jpeg', 'front', '1']);
  }, async (uri) => { assert.equal(uri, pic.uri); return jpg; });
  assert.deepEqual(Object.keys(pic), ['uri', 'name', 'type'], 'the screen\'s own copy is left as it was');
});

test('a form a screen builds itself (a voice note, a bug report) goes the same way', async () => {
  await phone(async (api, got) => {
    const r = await api.form('msg.voice' as never, () => { const f = new FormData(); f.append('audio', { uri: 'file:///s.m4a', name: 'speech.m4a', type: 'audio/mp4' } as unknown as Blob); f.append('seconds', '3'); return f; });
    assert.equal(r.ok, true);
    assert.equal(await (got[0]!.get('audio') as File).text(), 'the photo');
  }, async () => jpg);
});

test('a file that is gone from the phone says so, not "no connection"', async () => {
  await phone(async (api) => {
    const r = await api.upload('field.photo', { id: 'j1' }, { uri: 'file:///gone.jpg', name: 'a.jpg', type: 'image/jpeg' });
    assert.equal(!r.ok && r.code, 'gone');
  }, async () => { throw new Error('no such file'); });
});
