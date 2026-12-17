import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fakeBrowser } from '../../lib/tabs/fake-browser.ts';

// REQ-763 (Dec 4): 50 or more staff tabs in one browser. Two copies of the phone module stand for two tabs of one browser
// (shared Web Locks and BroadcastChannel stand-ins): only the lead registers and beats presence; a call ringing in the
// lead shows in the other tab, whose Answer and End work it; a call placed in the other tab makes the lead turn away
// incoming calls and report busy; closing the lead while another tab waits never marks the person offline.

type Body = Record<string, unknown>;
class FakeCall {
  h: Record<string, Array<(...a: unknown[]) => void>> = {};
  accepted = 0; rejected = 0; ended = 0;
  customParameters = new Map([['who', 'Pat Caller']]);
  on(e: string, f: (...a: unknown[]) => void) { (this.h[e] ||= []).push(f); }
  emit(e: string, ...a: unknown[]) { for (const f of this.h[e] ?? []) f(...a); }
  accept() { this.accepted++; this.emit('accept'); }
  reject() { this.rejected++; this.emit('reject'); }
  disconnect() { this.ended++; this.emit('disconnect'); }
  mute() {}
  isMuted() { return false; }
  sendDigits() {}
}
const devices: FakeDevice[] = [];
class FakeDevice {
  h: Record<string, Array<(...a: unknown[]) => void>> = {};
  registered = 0;
  constructor() { devices.push(this); }
  on(e: string, f: (...a: unknown[]) => void) { (this.h[e] ||= []).push(f); }
  ring(c: FakeCall) { for (const f of this.h.incoming ?? []) f(c); }
  async register() { this.registered++; }
  async unregister() {}
  destroy() {}
  updateToken() {}
  async connect() { return new FakeCall(); }
}

const b = fakeBrowser();
const posts: Body[] = [];
let tokens = 0;
const pagehide: Array<() => void> = [];
const g = globalThis as unknown as Record<string, unknown>;
g.window = globalThis;
g.addEventListener = (ev: string, f: () => void) => { if (ev === 'pagehide') pagehide.push(f); };
g.document = { visibilityState: 'visible', addEventListener: () => undefined };
g.BroadcastChannel = function BC(this: unknown, name: string) { return b.channel(name); };
Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { locks: b.locks, permissions: { query: async () => ({ state: 'granted' }) } } });
g.Twilio = { Device: FakeDevice };
// the beats of a page run forever; here they never keep the test run open
const realEvery = setInterval;
g.setInterval = (f: () => void, ms: number) => realEvery(f, ms).unref();
g.fetch = async (url: string, init?: { body?: string }) => {
  if (String(url).includes('what=voice_token')) { tokens++; return { ok: true, json: async () => ({ ok: true, token: 't', ring: true, ttl: 3600 }) }; }
  const body = JSON.parse(init?.body ?? '{}') as Body;
  posts.push(body);
  if (body.action === 'phone_call') return { ok: true, json: async () => ({ ok: true, id: 'c1', t: 'x', who: 'Sam' }) };
  return { ok: true, json: async () => ({ ok: true }) };
};

// two copies of the module: two tabs
type Voice = typeof import('./voice.ts');
const tab = (q: string) => import(`./voice.ts?tab=${q}`) as Promise<Voice>;
const tabA = await tab('a');
const tabB = await tab('b');
const wait = (ms = 20) => new Promise((r) => setTimeout(r, ms));
const presence = () => posts.filter((p) => p.action === 'voice_presence');

test('one tab of the browser holds the ringing phone; the call shows and is answered in any tab', async () => {
  tabA.startVoice();
  await wait();
  tabB.startVoice();
  await wait();
  assert.equal(tokens, 1, 'one token for the browser, not one per tab');
  assert.equal(devices.length, 1);
  assert.equal(devices[0]!.registered, 1, 'one registration for the browser');

  const call = new FakeCall();
  devices[0]!.ring(call);
  await wait();
  assert.equal(tabA.voiceState().phase, 'ringing_in');
  assert.equal(tabB.voiceState().phase, 'ringing_in');
  assert.equal(tabB.voiceState().remote, true);
  assert.equal(tabB.voiceState().who, 'Pat Caller');

  tabB.answer();
  await wait();
  assert.equal(call.accepted, 1, 'Answer in the other tab answers the call in the lead');
  assert.equal(tabA.voiceState().phase, 'in_call');
  assert.equal(tabB.voiceState().phase, 'in_call');

  tabB.hangUp();
  await wait();
  assert.equal(call.ended, 1, 'End in the other tab ends it');
  assert.equal(tabA.voiceState().phase, 'idle');
  assert.equal(tabB.voiceState().phase, 'idle');
});

test('a call placed in another tab makes the lead turn away incoming calls and report busy', async () => {
  posts.length = 0;
  await tabB.placeCall({ number: '+16475550101' });
  await wait();
  assert.equal(tabB.voiceState().phase, 'calling');
  assert.equal(tabB.voiceState().remote, undefined, 'the tab shows its own call');
  assert.ok(presence().some((p) => p.busy === true), 'the lead tells the database this person is busy');
  const second = new FakeCall();
  devices[0]!.ring(second);
  await wait();
  assert.equal(second.rejected, 1, 'turned away: the others online take it');
  tabB.hangUp();
  await wait();
  assert.ok(presence().at(-1)?.busy === false, 'free again');
});

test('closing the lead while another tab waits does not mark the person offline', async () => {
  posts.length = 0;
  for (const f of pagehide) (f as (e: unknown) => void)({ persisted: false });
  await wait();
  assert.equal(presence().filter((p) => p.online === false).length, 0);
  assert.equal(tabB.voiceState().phase, 'idle');
});
