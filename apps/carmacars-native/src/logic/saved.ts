// REQ-1321: the few reads a person needs with no signal (their trips, the incident card at the roadside, the field day and
// its jobs) kept on this phone, encrypted, so they open after the app was closed. The newest answer of the server always
// wins; a kept one shows only when the server could not be reached, with the time it was loaded. Pure: the files and the
// cipher are handed in (src/saved.ts), so the unit test runs it in Node.

/** The reads that are kept. Never the Admin's pages, money, messages or a page opened by a link. */
const KEEP = [/^renter\.home$/, /^renter\.booking:/, /^account:incident:/, /^field\.(today|shifts)$/, /^field\.job:/, /^screen:\/staff\/(schedule|field(\/jobs\/[\w-]+)?)(\?|$)/];
export const mayKeep = (key: string): boolean => KEEP.some((r) => r.test(key));
/** The answers that say the server was not reached (a refusal is an answer, and is shown). */
export const unreached = (code: string | null): boolean => code === 'offline' || code === 'timeout' || code === 'busy';
export const SAVED_DAYS = 7;
const MAX_CHARS = 600_000;

export interface SavedFiles { read(name: string): Promise<Uint8Array | null>; write(name: string, b: Uint8Array): void; wipe(): void }
export interface Cipher { seal(text: string): Promise<Uint8Array>; open(b: Uint8Array): Promise<string>; /** a new key: what was sealed before can no longer be read */ forget(): Promise<void> }
export interface Kept<T> { at: number; data: T }
const nameOf = (key: string) => `${key.replace(/[^A-Za-z0-9.-]/g, '_').slice(0, 100)}.bin`;

export function createSaved(d: { files: SavedFiles; cipher: Cipher; version: string; now?: () => number }) {
  const now = d.now ?? Date.now;
  let who: string | null = null;
  // each change of person is a new turn: an answer asked for in an earlier one is never kept (it may be somebody else's)
  let turn = 0; let known = false; let tell = () => {};
  const told = new Promise<void>((r) => { tell = r; });
  return {
    /** Whose reads are kept; null (signed out, or an Admin previewing somebody): nothing is kept and nothing is read. */
    as(id: string | null) { if (known && id !== who) turn++; who = id; known = true; tell(); },
    /** Taken before a read is sent; put needs it back. */
    turn: () => turn,
    /** Signing out, or another person: everything goes, and the key with it. */
    async wipe(): Promise<void> { turn++; who = null; d.files.wipe(); await d.cipher.forget(); },
    async put(key: string, data: unknown, asked: number): Promise<void> {
      if (!mayKeep(key)) return;
      await told; // the app is just starting: whose phone it is comes a moment later
      const mine = who;
      if (!mine || asked !== turn) return;
      try {
        const text = JSON.stringify({ key, who: mine, v: d.version, at: now(), data });
        if (text.length > MAX_CHARS) return;
        const b = await d.cipher.seal(text);
        // signed out while it was being encrypted: it is not written
        if (asked === turn) d.files.write(nameOf(key), b);
      } catch { /* storage full: the app works as before, without the copy */ }
    },
    async get<T>(key: string): Promise<Kept<T> | null> {
      if (!mayKeep(key)) return null;
      await told;
      const mine = who; const asked = turn;
      if (!mine) return null;
      try {
        const b = await d.files.read(nameOf(key));
        if (!b) return null;
        const k = JSON.parse(await d.cipher.open(b)) as { key: string; who: string; v: string; at: number; data: T };
        const fresh = k.key === key && k.who === mine && asked === turn && k.v === d.version && now() - k.at < SAVED_DAYS * 86_400_000;
        return fresh ? { at: k.at, data: k.data } : null;
      } catch { return null; }
    }
  };
}
