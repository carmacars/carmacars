// The web preview's stand-in for expo-file-system (metro.config.js): the few calls the app makes, over localStorage, so what
// is kept on the phone (typed answers, waiting photos, the reads for no signal) can be tried in a browser. Never in a phone build.
const PRE = 'fs:';
const at = (parts) => /^data:/.test(parts[0]) ? parts[0] : parts.map((p) => (typeof p === 'string' ? p : p.uri)).join('/').replace(/([^:/])\/+/g, '$1/');
const enc = (b) => { let s = ''; for (let i = 0; i < b.length; i += 8192) s += String.fromCharCode(...b.subarray(i, i + 8192)); return btoa(s); };
const dec = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
class Entry { constructor(...parts) { this.uri = at(parts); } get name() { return this.uri.split('/').pop(); } }
export class Directory extends Entry {
  get exists() { return localStorage.getItem(`${PRE}${this.uri}/`) !== null; }
  create() { localStorage.setItem(`${PRE}${this.uri}/`, ''); }
  delete() { for (const k of Object.keys(localStorage)) if (k.startsWith(`${PRE}${this.uri}/`)) localStorage.removeItem(k); }
  list() { return Object.keys(localStorage).filter((k) => k.startsWith(`${PRE}${this.uri}/`) && !k.endsWith('/')).map((k) => new File(k.slice(PRE.length))); }
}
export class File extends Entry {
  get exists() { return localStorage.getItem(PRE + this.uri) !== null; }
  get size() { return dec(localStorage.getItem(PRE + this.uri) ?? '').length; }
  create() { localStorage.setItem(PRE + this.uri, ''); }
  write(x) { localStorage.setItem(PRE + this.uri, enc(typeof x === 'string' ? new TextEncoder().encode(x) : x)); }
  writeSync(x) { this.write(x); }
  moveSync(to) { localStorage.setItem(PRE + to.uri, localStorage.getItem(PRE + this.uri) ?? ''); this.delete(); }
  delete() { localStorage.removeItem(PRE + this.uri); }
  bytesSync() { return dec(localStorage.getItem(PRE + this.uri) ?? ''); }
  async bytes() { return /^(blob|data|https?):/.test(this.uri) ? new Uint8Array(await (await fetch(this.uri)).arrayBuffer()) : dec(localStorage.getItem(PRE + this.uri) ?? ''); }
  async text() { return new TextDecoder().decode(await this.bytes()); }
  async copy(to) { to.write(await this.bytes()); }
}
export const Paths = { document: new Directory('doc'), cache: new Directory('cache') };
