import { test } from 'node:test';
import assert from 'node:assert/strict';

// r50 hotfix 2: the browser phone's call flow with a stand-in Twilio SDK and server. An ended call never connects after
// a new call starts; a double tap places one call; pagehide leaves a connected call alone and ends one still starting.

type Body = Record<string, unknown>;
interface Deferred<T> { promise: Promise<T>; resolve(v: T): void }
const deferred = <T>(): Deferred<T> => { let resolve!: (v: T) => void; const promise = new Promise<T>((r) => { resolve = r; }); return { promise, resolve }; };

class FakeCall {
  muteLog: boolean[] = [];
  streams = 0;
  async _setInputTracksFromStream() { this.streams++; }
  h: Record<string, Array<(...a: unknown[]) => void>> = {};
  disconnects = 0;
  readonly id: string;
  constructor(id: string) { this.id = id; }
  on(e: string, f: (...a: unknown[]) => void) { (this.h[e] ||= []).push(f); }
  emit(e: string, ...a: unknown[]) { for (const f of this.h[e] ?? []) f(...a); }
  accept() { this.emit('accept'); }
  reject() { this.emit('reject'); }
  disconnect() { this.disconnects++; this.emit('disconnect'); }
  mute(m: boolean) { this.muteLog.push(m); }
  isMuted() { return false; }
  sendDigits() {}
}
const calls: FakeCall[] = [];
let holdConnect: Deferred<void> | null = null;
let options: Record<string, unknown> = {};
class FakeDevice {
  constructor(_token: string, o: Record<string, unknown>) { options = o; }
  on() {}
  async register() {}
  async unregister() {}
  destroy() {}
  updateToken() {}
  async connect(o: { params: Record<string, string> }) {
    if (holdConnect) await holdConnect.promise;
    const c = new FakeCall(o.params.call ?? ''); calls.push(c); return c;
  }
}

// the server: each phone_call waits until the test answers it
const posts: Body[] = [];
const answers: Array<Deferred<Body>> = [];
const g = globalThis as unknown as Record<string, unknown>;
g.window = globalThis;
g.addEventListener = () => undefined;
g.Twilio = { Device: FakeDevice };
g.fetch = async (url: string, init?: { body?: string }) => {
  if (String(url).includes('what=voice_token')) return { ok: true, json: async () => ({ ok: true, token: 'fake-token', ring: false, ttl: 3600 }) };
  const b = JSON.parse(init?.body ?? '{}') as Body;
  posts.push(b);
  if (b.action !== 'phone_call') return { ok: true, json: async () => ({ ok: true }) };
  const d = deferred<Body>(); answers.push(d);
  const j = await d.promise;
  // REQ-715: an answer with _http is an HTTP error; with _page its body is not JSON (a proxy's 502 or 504 page)
  if (typeof j._http === 'number') return { ok: false, status: j._http, json: async () => { if (j._page) throw new Error('not JSON'); return j; } };
  return { ok: true, json: async () => j };
};

const voice = await import('./voice.ts');
const at = <T>(a: T[], i: number): T => { const v = a[i]; assert.ok(v, `item ${i}`); return v; };
const phoneCalls = () => posts.filter((p) => p.action === 'phone_call');
const tick = () => new Promise((r) => setTimeout(r, 0));
const reset = () => { voice.hangUp(); voice.dismiss(); calls.length = 0; posts.length = 0; answers.length = 0; holdConnect = null; };

test('a call ended while the server answers never connects after the next call starts', async () => {
  reset();
  const first = voice.placeCall({ number: '+16475550101' });
  assert.equal(voice.voiceState().phase, 'starting');
  voice.hangUp();
  assert.equal(voice.voiceState().phase, 'idle');
  const second = voice.placeCall({ number: '+16475550102' });
  await tick();
  assert.equal(answers.length, 2);
  at(answers, 0).resolve({ ok: true, id: 'call-1', t: 't1' });
  await first;
  at(answers, 1).resolve({ ok: true, id: 'call-2', t: 't2' });
  await second;
  assert.deepEqual(calls.map((c) => c.id), ['call-2']);
  assert.equal(voice.voiceState().phase, 'calling');
  assert.equal(voice.voiceState().number, '+16475550102');
});

test('a call ended while Twilio connects is dropped, and the next call stays on the screen', async () => {
  reset();
  holdConnect = deferred<void>();
  const first = voice.placeCall({ number: '+16475550103' });
  await tick();
  at(answers, 0).resolve({ ok: true, id: 'call-3', t: 't3' });
  await tick(); await tick();
  voice.hangUp();
  const second = voice.placeCall({ number: '+16475550104' });
  await tick();
  at(answers, 1).resolve({ ok: true, id: 'call-4', t: 't4' });
  holdConnect.resolve();
  await first; await second;
  const c3 = calls.find((c) => c.id === 'call-3');
  assert.equal(c3?.disconnects, 1, 'the ended call is hung up as soon as it connects');
  assert.equal(voice.voiceState().phase, 'calling', 'its disconnect does not close the new call');
  assert.equal(voice.voiceState().number, '+16475550104');
});

test('a double tap places one call', async () => {
  reset();
  const a = voice.placeCall({ number: '+16475550105' });
  const b = voice.placeCall({ number: '+16475550105' });
  await tick();
  assert.equal(phoneCalls().length, 1);
  at(answers, 0).resolve({ ok: true, id: 'call-5', t: 't5' });
  await a; await b;
  await voice.placeCall({ number: '+16475550106' });
  assert.equal(phoneCalls().length, 1, 'no second call while one rings');
  assert.equal(calls.length, 1);
});

test('pagehide: a connected call stays on; a call still starting ends unless the page is kept', async () => {
  reset();
  const p = voice.placeCall({ number: '+16475550107' });
  await tick();
  at(answers, 0).resolve({ ok: true, id: 'call-7', t: 't7' });
  await p;
  at(calls, 0).emit('accept');
  assert.equal(voice.voiceState().phase, 'in_call');
  voice.onPageHide({ persisted: false });
  assert.equal(voice.voiceState().phase, 'in_call');
  assert.equal(at(calls, 0).disconnects, 0);
  voice.hangUp();
  assert.equal(at(calls, 0).disconnects, 1);

  void voice.placeCall({ number: '+16475550108' });
  assert.equal(voice.voiceState().phase, 'starting');
  voice.onPageHide({ persisted: true });
  assert.equal(voice.voiceState().phase, 'starting', 'a page kept for going back keeps its call');
  voice.onPageHide({ persisted: false });
  assert.equal(voice.voiceState().phase, 'idle');
  await tick();
  answers.at(-1)?.resolve({ ok: true, id: 'call-8', t: 't8' });
  await tick(); await tick();
  assert.equal(calls.length, 1, 'the call ended on pagehide never connects');
});

test('REQ-715: a busy server gets one more try; a second busy answer shows its plain reason', async () => {
  reset();
  const p = voice.placeCall({ number: '+16475550109' });
  await tick();
  at(answers, 0).resolve({ ok: false, slow: true, message: 'The server is busy right now and the call did not start. Try again in a moment.' });
  while (answers.length < 2) await new Promise((r) => setTimeout(r, 50));
  at(answers, 1).resolve({ ok: true, id: 'call-9', t: 't9' });
  await p;
  assert.equal(phoneCalls().length, 2);
  assert.deepEqual(calls.map((c) => c.id), ['call-9']);
  assert.equal(voice.voiceState().phase, 'calling');

  reset();
  const q = voice.placeCall({ number: '+16475550110' });
  await tick();
  at(answers, 0).resolve({ ok: false, slow: true, message: 'The server is busy right now and the call did not start. Try again in a moment.' });
  while (answers.length < 2) await new Promise((r) => setTimeout(r, 50));
  at(answers, 1).resolve({ ok: false, slow: true, message: 'The server is busy right now and the call did not start. Try again in a moment.' });
  await q;
  assert.equal(phoneCalls().length, 2, 'one retry only');
  assert.equal(voice.voiceState().phase, 'problem');
  assert.match(String(voice.voiceState().message), /busy right now/);

  reset();
  const n = voice.placeCall({ number: '+16475550111' });
  await tick();
  at(answers, 0).resolve({ ok: false, message: 'This number is not one of your leads' });
  await n;
  assert.equal(phoneCalls().length, 1, 'a refusal is not tried again');
});

test('REQ-638: a call minimizes to a bar and opens again; a new call starts open', async () => {
  reset();
  const p = voice.placeCall({ number: '+16475550201' });
  await tick();
  at(answers, 0).resolve({ ok: true, id: 'call-21', t: 't21' });
  await p;
  at(calls, 0).emit('accept');
  assert.equal(voice.voiceState().min, false);
  voice.setMinimized(true);
  assert.equal(voice.voiceState().min, true);
  assert.equal(voice.voiceState().phase, 'in_call', 'the call goes on');
  voice.hangUp();
  voice.dismiss();
  voice.setMinimized(true);
  assert.equal(voice.voiceState().min, false, 'nothing to minimize without a call');
});

test('REQ-638: hold without Web Audio mutes (silence) and resume restores the earlier mute', async () => {
  reset();
  const p = voice.placeCall({ number: '+16475550202' });
  await tick();
  at(answers, 0).resolve({ ok: true, id: 'call-22', t: 't22' });
  await p;
  const c = at(calls, 0);
  c.emit('accept');
  voice.toggleHold();
  assert.equal(voice.voiceState().held, true);
  assert.deepEqual(c.muteLog, [true], 'no AudioContext in this runtime: the caller hears silence');
  voice.toggleHold();
  await tick();
  assert.equal(voice.voiceState().held, false);
  assert.deepEqual(c.muteLog, [true, false]);
});

test('REQ-715: an HTTP error (504 page, 403) gets one more try and a plain reason with its code', async () => {
  reset();
  const p = voice.placeCall({ number: '+16475550112' });
  await tick();
  at(answers, 0).resolve({ _http: 504, _page: true });
  while (answers.length < 2) await new Promise((r) => setTimeout(r, 50));
  at(answers, 1).resolve({ _http: 504, _page: true });
  await p;
  assert.equal(phoneCalls().length, 2, 'one retry only');
  assert.equal(voice.voiceState().phase, 'problem');
  assert.match(String(voice.voiceState().message), /busy or down \(504\)/);

  reset();
  const q = voice.placeCall({ number: '+16475550113' });
  await tick();
  at(answers, 0).resolve({ _http: 403, error: 'Not permitted' });
  while (answers.length < 2) await new Promise((r) => setTimeout(r, 50));
  at(answers, 1).resolve({ ok: true, id: 'call-10', t: 't10' });
  await q;
  assert.equal(voice.voiceState().phase, 'calling', 'the second try connects');

  reset();
  const n = voice.placeCall({ number: '+16475550114' });
  await tick();
  at(answers, 0).resolve({ _http: 400, error: 'Unknown action' });
  while (answers.length < 2) await new Promise((r) => setTimeout(r, 50));
  at(answers, 1).resolve({ _http: 400, error: 'Unknown action' });
  await n;
  assert.match(String(voice.voiceState().message), /Unknown action \(400\)/);
});

test('REQ-715: a socket drop while connecting (31005) is tried once more, then the reason shows', async () => {
  reset();
  let n = 0;
  const orig = FakeDevice.prototype.connect;
  FakeDevice.prototype.connect = async function (this: FakeDevice, o: { params: Record<string, string> }) {
    n++;
    if (n === 1) throw Object.assign(new Error('socket'), { code: 31005 });
    return orig.call(this, o);
  };
  voice.dismiss();
  const p = voice.placeCall({ number: '+16475550301' });
  await tick();
  at(answers, 0).resolve({ ok: true, id: 'call-31', t: 't31' });
  await p;
  FakeDevice.prototype.connect = orig;
  assert.equal(n, 2, 'one retry');
  assert.equal(voice.voiceState().phase, 'calling');
});

// REQ-1172: a staff member's call check hides server keys and fixes; the log keeps the failed steps. node --test
import { failedText, staffSteps } from './self-check-view.ts';

const steps = [
  { step: 'Keys on this server', ok: true, detail: 'Account AC1234..., API key SK5678...' },
  { step: 'Balance', ok: false, detail: 'Balance is $0.00', fix: 'Add funds in Twilio' }
];
test('staff see steps without keys or fixes', () => {
  const v = staffSteps(steps);
  assert.equal(JSON.stringify(v).includes('AC1234'), false);
  assert.equal(JSON.stringify(v).includes('Twilio'), false);
  assert.deepEqual(v.map((s) => s.ok), [true, false]);
});
test('the log text names the failed step in full, nothing when all pass', () => {
  assert.match(failedText(steps)!, /Balance: Balance is \$0\.00/);
  assert.equal(failedText([steps[0]!]), null);
});

test('REQ-1172: a tab opened on a page whose policy blocks calls reloads once, a portal or sign-in tab never', () => {
  const kept = new Map<string, string>();
  const w = globalThis as unknown as Record<string, unknown>;
  let reloads = 0;
  const entries = performance.getEntriesByType;
  w.sessionStorage = { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => { kept.set(k, v); } };
  w.location = { reload: () => { reloads++; } };
  const from = (path: string | null) => { performance.getEntriesByType = (() => (path ? [{ name: 'https://carmacars.ca' + path }] : [])) as unknown as typeof entries; return voice.reloadForCalls(); };
  try {
    assert.equal(from('/sign-in?next=/staff'), false);
    assert.equal(from('/staff/leads'), false);
    assert.equal(from(null), false);
    assert.equal(reloads, 0);
    assert.equal(from('/account'), true);
    assert.equal(from('/account'), false, 'never a loop');
    assert.equal(reloads, 1);
  } finally { performance.getEntriesByType = entries; delete w.sessionStorage; delete w.location; }
});

test('REQ-1059: a microphone the browser opens only after a tap is opened at the next tap, and never after the call', async () => {
  reset();
  const taps = new Set<() => void>();
  const doc = g.document;
  const nav = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  let asked = 0, tapped = false;
  g.document = { visibilityState: 'visible', addEventListener: (k: string, f: () => void) => { if (k === 'click') taps.add(f); }, removeEventListener: (_k: string, f: () => void) => { taps.delete(f); } };
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { mediaDevices: { getUserMedia: async () => {
    asked++;
    if (!tapped) throw Object.assign(new Error('A user gesture is required'), { name: 'InvalidAccessError' });
    return 'stream';
  } } } });
  const tap = () => { for (const f of [...taps]) f(); };
  try {
    const open = options.getUserMedia as (c: unknown) => Promise<unknown>;
    const p = voice.placeCall({ number: '+16475550120' });
    await tick();
    at(answers, 0).resolve({ ok: true, id: 'call-20', t: 't20' });
    await p;
    at(calls, 0).emit('accept');
    const mic = open({ audio: true });
    await tick();
    assert.equal(voice.voiceState().tapMic, true);
    tap(); await tick();
    assert.equal(voice.voiceState().tapMic, true, 'a tap the browser does not count asks again');
    tapped = true; tap();
    assert.equal(await mic, 'stream');
    assert.equal(voice.voiceState().tapMic, false);
    assert.equal(voice.voiceState().phase, 'in_call');

    tapped = false;
    const late = open({ audio: true });
    const gone = assert.rejects(late, /cancelled/);
    await tick();
    voice.hangUp();
    const before = asked; tapped = true; tap();
    await gone;
    assert.equal(asked, before, 'no microphone without a call');
  } finally { g.document = doc; if (nav) Object.defineProperty(globalThis, 'navigator', nav); }
});
