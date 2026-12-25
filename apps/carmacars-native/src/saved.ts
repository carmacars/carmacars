// REQ-1321: where the kept reads of src/logic/saved.ts live: files in the app's cache folder (never in a backup), sealed
// with AES-256-GCM by the phone, the key in the keychain of this phone only.
import { AESEncryptionKey, AESSealedData, aesDecryptAsync, aesEncryptAsync } from 'expo-crypto';
import { Directory, File, Paths } from 'expo-file-system';
import { APP_VERSION, getFlag, setFlag } from '@/native';
import { createSaved, type Cipher, type SavedFiles } from '@/logic/saved';

const KEY = 'saved.key.v1';
const dir = () => new Directory(Paths.cache, 'saved');
const files: SavedFiles = {
  async read(name) { const f = new File(dir(), name); return f.exists ? f.bytes() : null; },
  write(name, b) { const d = dir(); if (!d.exists) d.create({ intermediates: true, idempotent: true }); const f = new File(d, name); if (!f.exists) f.create(); f.writeSync(b); },
  wipe() { try { const d = dir(); if (d.exists) d.delete(); } catch { /* the key is forgotten too: unreadable */ } }
};
let key: Promise<AESEncryptionKey> | null = null;
const theKey = () => (key ??= (async () => {
  const kept = await getFlag(KEY);
  if (kept) return AESEncryptionKey.import(kept, 'base64') as Promise<AESEncryptionKey>;
  const made = await AESEncryptionKey.generate();
  await setFlag(KEY, await made.encoded('base64'));
  return made as AESEncryptionKey;
})().catch((e) => { key = null; throw e; }));
const cipher: Cipher = {
  async seal(text) { return (await aesEncryptAsync(new TextEncoder().encode(text), await theKey())).combined(); },
  async open(b) { return new TextDecoder().decode(await aesDecryptAsync(AESSealedData.fromCombined(b), await theKey())); },
  async forget() { key = null; await setFlag(KEY, null); }
};
export const saved = createSaved({ files, cipher, version: APP_VERSION });
