// Calls in the browser (release 44, migration 2790): staff place and take calls on the CarmaCars number from the staff and
// Admin portals with Twilio's Voice SDK (self-hosted under /vendor, loaded only on a staff page that needs it). Staff abroad
// never use their own international number. The server gives a token (an hour, renewed before it ends), checks every call
// and keeps it; a Sales person never receives a number masked for them (the call goes by its id).
// One phone a page: this module keeps it and its state; VoiceDock shows it, the Call buttons start calls through it.

import { voiceErrorText } from './twilio.ts';
import { startHoldMusic, type HoldMusic } from './hold-music.ts';

export const VOICE_SDK = '/vendor/twilio-voice-sdk-2.18.5/twilio.min.js';

interface TwilioCall {
  on(ev: string, fn: (...a: unknown[]) => void): void;
  accept(): void; reject(): void; disconnect(): void; ignore?(): void;
  mute(m: boolean): void; isMuted(): boolean; sendDigits(d: string): void;
  customParameters?: Map<string, string>;
  _setInputTracksFromStream?(s: MediaStream): Promise<void>;
  getRemoteStream?(): MediaStream | undefined;
}
// r50 hotfix 2: the device's audio (the microphone and, where the browser allows it, the speaker)
interface TwilioAudio {
  availableInputDevices?: Map<string, MediaDeviceInfo>; availableOutputDevices?: Map<string, MediaDeviceInfo>;
  isOutputSelectionSupported?: boolean; inputDevice?: MediaDeviceInfo | null;
  setInputDevice?(id: string): Promise<void>;
  speakerDevices?: { set(ids: string | string[]): Promise<void>; get?(): Set<MediaDeviceInfo> };
}
interface TwilioDevice {
  register(): Promise<void>; unregister(): Promise<void>; destroy(): void; updateToken(t: string): void;
  connect(o: { params: Record<string, string> }): Promise<TwilioCall>;
  on(ev: string, fn: (...a: unknown[]) => void): void;
  audio?: TwilioAudio;
}
type DeviceCtor = new (token: string, o: Record<string, unknown>) => TwilioDevice;

export type VoicePhase = 'idle' | 'dialing' | 'starting' | 'calling' | 'ringing_in' | 'in_call' | 'problem';
/** r50 hotfix 2: number (what the call screen shows under the name), held (on hold: their voice and ours paused) */
export interface VoiceState { phase: VoicePhase; who?: string; number?: string; since?: number; muted?: boolean; held?: boolean; message?: string; ring?: boolean; min?: boolean }

let state: VoiceState = { phase: 'idle' };
const subs = new Set<() => void>();
// REQ-638: the call screen shrinks to a bar so the portal (and the Call helper under it) stays usable during a call
let minimized = false;
const set = (s: VoiceState) => { state = { ...s, min: minimized }; for (const f of subs) f(); };
export function setMinimized(on: boolean): void { minimized = on && state.phase !== 'idle'; set(state); }
export const voiceState = (): VoiceState => state;
export function subscribeVoice(f: () => void): () => void { subs.add(f); return () => { subs.delete(f); }; }

let device: TwilioDevice | null = null;
let deviceP: Promise<TwilioDevice | null> | null = null;
let current: TwilioCall | null = null;
let incoming: TwilioCall | null = null;
let beat: ReturnType<typeof setInterval> | null = null;
let ringing = false;
// r50 hotfix 2: each call placed gets the next number; End adds one, so a call still on its way (the server, the
// microphone prompt or Twilio) that is not the newest stops at its next step and never connects
let attempt = 0;

function loadSdk(): Promise<DeviceCtor> {
  const w = window as unknown as { Twilio?: { Device?: DeviceCtor } };
  if (w.Twilio?.Device) return Promise.resolve(w.Twilio.Device);
  return new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = VOICE_SDK; s.async = true;
    s.onload = () => (w.Twilio?.Device ? resolve(w.Twilio.Device) : reject(new Error('The phone did not load. Reload the page.')));
    s.onerror = () => reject(new Error('The phone did not load. Check your connection and reload the page.'));
    document.head.appendChild(s);
  });
}

type TokenAnswer = { ok: true; token: string; ring: boolean; ttl: number } | { ok: false; message: string; slow?: boolean };
/** REQ-715: a busy server (slow: true) or no answer at all gets one more try after RETRY_MS; the second answer stands. */
export const RETRY_MS = 1500;
const SOCKET_CODES = new Set([31005, 31009, 53000, 53001]);
const pause = () => new Promise((r) => setTimeout(r, RETRY_MS));
async function token(): Promise<TokenAnswer> {
  const first = await tokenOnce();
  if (first.ok || !first.slow) return first;
  await pause();
  return tokenOnce();
}
async function tokenOnce(): Promise<TokenAnswer> {
  try {
    const r = await fetch('/api/staff/phone?what=voice_token', { cache: 'no-store', credentials: 'same-origin', signal: AbortSignal.timeout(15_000) });
    const j = (await r.json().catch(() => null)) as TokenAnswer | { error?: string } | null;
    if (j && 'ok' in j) return j;
    return { ok: false, message: (j as { error?: string } | null)?.error ?? 'The phone could not start. Reload the page.' };
  } catch { return { ok: false, slow: true, message: 'The phone could not start: the server did not answer. Try again in a moment.' }; }
}
async function post(action: string, p: Record<string, unknown>): Promise<Record<string, unknown>> {
  const r = await fetch('/api/staff/phone', { method: 'POST', headers: { 'content-type': 'application/json' }, credentials: 'same-origin', keepalive: true,
    body: JSON.stringify({ action, ...p }), signal: AbortSignal.timeout(20_000) });
  return ((await r.json().catch(() => ({}))) as Record<string, unknown>) ?? {};
}

const whoOf = (c: TwilioCall) => c.customParameters?.get('who') || 'A caller';

function watch(c: TwilioCall, who: string, number?: string) {
  c.on('accept', () => set({ phase: 'in_call', who, number, since: Date.now(), muted: false, held: false, ring: ringing }));
  // only the call on the screen changes the screen (a call that already ended never closes the next one)
  const end = (): boolean => {
    const mine = current === c || incoming === c;
    if (mine) stopHold();
    if (current === c) current = null; if (incoming === c) incoming = null;
    if (mine && state.phase !== 'problem') set({ phase: 'idle', ring: ringing });
    return mine;
  };
  c.on('disconnect', end); c.on('cancel', end); c.on('reject', end);
  c.on('error', (e: unknown) => { if (end()) set({ phase: 'problem', message: problemText(e), ring: ringing }); });
  c.on('mute', (m: unknown) => { if (!state.held) set({ ...state, muted: !!m }); });
}

function problemText(e: unknown): string {
  // r48 CM: the code is named (the Admin's Test call finds the step behind it)
  return voiceErrorText(e as { code?: number; message?: string } | null);
}

/** The phone of this page: made once (and registered for incoming calls when this person rings). */
async function ensureDevice(first?: TokenAnswer): Promise<TwilioDevice | null> {
  if (device) return device;
  deviceP ??= (async () => {
    const t = first ?? await token();
    if (!t.ok) { set({ phase: state.phase === 'starting' ? 'problem' : state.phase, message: t.message }); deviceP = null; return null; }
    let Ctor: DeviceCtor;
    try { Ctor = await loadSdk(); } catch (e) { set({ phase: 'problem', message: e instanceof Error ? e.message : 'The phone did not load.' }); deviceP = null; return null; }
    const d = new Ctor(t.token, { closeProtection: 'A call is on: leaving this page ends it.', codecPreferences: ['opus', 'pcmu'], appName: 'carmacars-staff', tokenRefreshMs: 120_000 });
    d.on('tokenWillExpire', () => { void token().then((n) => { if (n.ok) d.updateToken(n.token); }); });
    d.on('incoming', (c: unknown) => {
      const call = c as TwilioCall;
      if (current || incoming) { call.reject(); return; }  // already on a call: the others online take it
      incoming = call; minimized = false; watch(call, whoOf(call));
      set({ phase: 'ringing_in', who: whoOf(call), ring: ringing });
    });
    d.on('error', (e: unknown) => { if (state.phase === 'starting' || state.phase === 'calling') set({ phase: 'problem', message: problemText(e), ring: ringing }); });
    ringing = t.ring;
    if (t.ring) {
      await d.register().catch(() => undefined);
      beat ??= setInterval(() => { if (document.visibilityState !== 'hidden' || ringing) void post('voice_presence', { online: true }).catch(() => undefined); }, 60_000);
      addEventListener('pagehide', () => { void post('voice_presence', { online: false }).catch(() => undefined); }, { once: true });
    }
    device = d;
    set({ ...state, ring: ringing });
    return d;
  })();
  return deviceP;
}

/** On a staff page: get ready to ring for incoming calls (only the people the database says ring). */
export function startVoice(): void {
  if (typeof window === 'undefined' || device || deviceP) return;
  // the phone itself (the SDK, about 300 KB) loads now only for a person incoming calls ring; the others load it on their
  // first call
  void token().then((t) => { if (t.ok && t.ring) void ensureDevice(t); });
}

/** A call to a person, placed in the browser with the CarmaCars number as caller ID. */
export async function placeCall(o: { number: string; booking?: string | null; name?: string | null; lead?: string | null; renter?: string | null }): Promise<void> {
  // one call at a time: a second tap while one starts, rings or is on does nothing
  if (current || incoming || state.phase === 'starting' || state.phase === 'calling' || state.phase === 'in_call') return;
  const my = ++attempt;
  // on a phone the call starts as a bar, so the Call helper under it shows (REQ-563, REQ-638)
  minimized = typeof matchMedia === 'function' && matchMedia('(max-width: 47.99rem)').matches;
  // the number shown under the name: never a number masked for Sales in full (it stays as given)
  const shown = o.number;
  set({ phase: 'starting', who: o.name?.trim() || shown || 'the customer', number: shown, ring: ringing });
  const body = { via: 'browser', number: o.number, ...(o.booking ? { booking_number: o.booking } : {}), ...(o.name ? { name: o.name } : {}),
    ...(o.lead ? { lead: o.lead } : {}), ...(o.renter ? { renter: o.renter } : {}) };
  // REQ-715: a busy server or no answer: one more try (the call was not started, so it never rings twice)
  const once = () => post('phone_call', body).catch(() => ({ ok: false, slow: true, message: 'The server did not answer. Try again in a moment.' }) as Record<string, unknown>);
  let r = await once();
  if (r.ok !== true && r.slow === true && my === attempt) { await pause(); if (my !== attempt) return; r = await once(); }
  if (my !== attempt) return;
  if (r.ok !== true || typeof r.id !== 'string' || typeof r.t !== 'string') {
    set({ phase: 'problem', message: String(r.message ?? r.error ?? 'The call did not start. Try again in a moment.'), ring: ringing }); return;
  }
  const who = typeof r.who === 'string' && r.who ? r.who : o.name?.trim() || shown || 'the customer';
  const d = await ensureDevice();
  if (!d || my !== attempt) return;
  try {
    // REQ-715: Twilio's socket dropping while the call connects (31005, 31009, 53000, 53001) gets one more connect
    const c = await d.connect({ params: { call: r.id, t: r.t } }).catch(async (e: unknown) => {
      if (my !== attempt || !SOCKET_CODES.has((e as { code?: number } | null)?.code ?? 0)) throw e;
      await pause();
      if (my !== attempt) throw e;
      return d.connect({ params: { call: r.id as string, t: r.t as string } });
    });
    if (my !== attempt) { c.disconnect(); return; }
    current = c; watch(c, who, shown);
    set({ phase: 'calling', who, number: shown, ring: ringing });
    if (typeof window !== 'undefined') window.dispatchEvent?.(new Event('cc-call-started'));
  } catch (e) { if (my === attempt) set({ phase: 'problem', message: problemText(e), ring: ringing }); }
}

export function answer(): void { if (incoming) { current = incoming; incoming = null; current.accept(); } }
export function decline(): void { if (incoming) { incoming.reject(); incoming = null; set({ phase: 'idle', ring: ringing }); } }
/** End: always ends what is on the screen, also a call still starting (it is dropped as soon as it connects). */
export function hangUp(): void {
  const c = current ?? incoming;
  if (c) { try { c.disconnect(); } catch { /* already gone */ } }
  if (state.phase === 'starting' || state.phase === 'calling' || state.phase === 'in_call') {
    attempt++; stopHold();
    current = null; incoming = null;
    set({ phase: 'idle', ring: ringing });
  }
}
// Closing the page ends a call that is not connected yet. A connected call is left alone: on a phone, switching apps
// can fire pagehide, and a page kept for going back (persisted) keeps its call; Twilio's leave warning asks first.
export function onPageHide(e: { persisted?: boolean }): void {
  if (e.persisted || state.phase === 'in_call') return;
  if (state.phase === 'starting' || state.phase === 'calling') hangUp();
}
if (typeof window !== 'undefined') addEventListener('pagehide', (e) => onPageHide(e as PageTransitionEvent));
export function toggleMute(): void { if (current && !state.held) current.mute(!current.isMuted()); }
export function sendDigit(d: string): void { if (current && /^[0-9*#]$/.test(d)) current.sendDigits(d); }
export function dismiss(): void {
  minimized = false; if (state.phase === 'problem' || state.phase === 'dialing') set({ phase: 'idle', ring: ringing }); }

// ================================================================ r50 hotfix 2: the call screen (dialer, hold, audio)
/** r50 hotfix 2 (5092): the call screen's contacts. No search: the people this person called last; a search: renters and
 *  leads (Sales: their own leads, the number masked; the call goes by the lead or renter). */
export interface VoiceContact { name: string; number: string; shown: string; lead: string | null; renter: string | null }
export async function voiceContacts(q: string): Promise<VoiceContact[] | null> {
  try {
    const r = await fetch(`/api/staff/phone?what=voice_contacts&q=${encodeURIComponent(q.trim().slice(0, 60))}`, { cache: 'no-store', credentials: 'same-origin', signal: AbortSignal.timeout(15_000) });
    const j = (await r.json().catch(() => null)) as unknown;
    return r.ok && Array.isArray(j) ? (j as VoiceContact[]) : null;
  } catch { return null; }
}

/** The keypad to call any number (the call screen's dialer). */
export function openDialer(): void { if (state.phase === 'idle' || state.phase === 'problem') set({ phase: 'dialing', ring: ringing }); }

/** Hold: our microphone and their voice are paused in this browser (they hear silence), the call stays connected.
 *  Pressed again: both come back, and the microphone as it was before. */
let mutedBeforeHold = false;
let music: HoldMusic | null = null;
function stopHold(): void { music?.stop(); music = null; }
/** REQ-638: put the music in the call in place of the microphone (not muted, so they hear it); where the SDK does not
 *  allow it, the call is muted instead (silence, the old way). */
function playHoldMusic(c: TwilioCall): void {
  stopHold();
  const m = startHoldMusic();
  if (!m || !c._setInputTracksFromStream) { c.mute(true); return; }
  music = m;
  void c._setInputTracksFromStream(m.stream).then(() => { if (music === m) c.mute(false); }).catch(() => { stopHold(); c.mute(true); });
}
/** The microphone back in the call (the one chosen before, else the default). */
async function restoreMicrophone(c: TwilioCall): Promise<void> {
  stopHold();
  try { await device?.audio?.setInputDevice?.(device.audio.inputDevice?.deviceId ?? 'default'); } catch { /* the next call opens it again */ }
  c.mute(mutedBeforeHold);
}
export function toggleHold(): void {
  if (!current || state.phase !== 'in_call') return;
  const c = current;
  const on = !state.held;
  if (on) { mutedBeforeHold = c.isMuted(); playHoldMusic(c); } else void restoreMicrophone(c);
  for (const t of c.getRemoteStream?.()?.getAudioTracks() ?? []) t.enabled = !on;
  set({ ...state, held: on, muted: on ? true : mutedBeforeHold });
}

export interface AudioChoice { id: string; label: string }
export interface AudioDevices { inputs: AudioChoice[]; outputs: AudioChoice[]; input: string | null; output: string | null; outputSupported: boolean }
const listOf = (m?: Map<string, MediaDeviceInfo>): AudioChoice[] =>
  [...(m?.values() ?? [])].map((d, i) => ({ id: d.deviceId, label: d.label || (d.kind === 'audioinput' ? `Microphone ${i + 1}` : `Speaker ${i + 1}`) }));
/** The microphones and speakers this browser offers for the call (speakers only where the browser lets a page choose). */
export function audioDevices(): AudioDevices {
  const a = device?.audio;
  const out = a?.speakerDevices?.get?.();
  return { inputs: listOf(a?.availableInputDevices), outputs: a?.isOutputSelectionSupported ? listOf(a?.availableOutputDevices) : [],
    input: a?.inputDevice?.deviceId ?? null, output: out ? ([...out][0]?.deviceId ?? null) : null, outputSupported: !!a?.isOutputSelectionSupported };
}
export async function chooseMicrophone(id: string): Promise<boolean> {
  try { await device?.audio?.setInputDevice?.(id); return true; } catch { return false; }
}
export async function chooseSpeaker(id: string): Promise<boolean> {
  try { await device?.audio?.speakerDevices?.set(id); return true; } catch { return false; }
}

// ================================================================ r48 CM: the Admin's test call (Settings > Calls)
export type TestStep = { step: string; ok: boolean; detail: string };

/** A real call through every part (the SDK in this page, the token, Twilio's connection, the TwiML App, our client
 *  webhook), which only plays a short message: each step's result in order, stopping at the first that fails. */
export async function testCall(token: string, t: string, onStep: (s: TestStep) => void): Promise<boolean> {
  let Ctor: DeviceCtor;
  try { Ctor = await loadSdk(); onStep({ step: 'Phone loaded in this page', ok: true, detail: 'Twilio Voice SDK 2.18.5 (self-hosted).' }); }
  catch (e) { onStep({ step: 'Phone loaded in this page', ok: false, detail: e instanceof Error ? e.message : 'The SDK did not load (blocked by the page\'s security policy or the network).' }); return false; }
  const d = new Ctor(token, { codecPreferences: ['opus', 'pcmu'], appName: 'carmacars-test' });
  try {
    const c = await d.connect({ params: { test: '1', t } });
    onStep({ step: 'Connected to Twilio', ok: true, detail: 'The token was accepted and the call started (microphone allowed).' });
    return await new Promise<boolean>((resolve) => {
      let accepted = false;
      const stop = setTimeout(() => { c.disconnect(); onStep({ step: 'Our call handler answered', ok: false, detail: 'Nothing answered in 20 seconds: the TwiML App\'s Voice URL did not reach this site.' }); resolve(false); }, 20_000);
      c.on('accept', () => { accepted = true; onStep({ step: 'Our call handler answered', ok: true, detail: 'You hear the test message; it hangs up by itself.' }); });
      c.on('disconnect', () => { clearTimeout(stop); d.destroy(); if (accepted) onStep({ step: 'Call ended', ok: true, detail: 'The whole path works.' }); resolve(accepted); });
      c.on('error', (e: unknown) => { clearTimeout(stop); d.destroy(); onStep({ step: 'Call', ok: false, detail: voiceErrorText(e as { code?: number; message?: string }) }); resolve(false); });
    });
  } catch (e) {
    d.destroy();
    onStep({ step: 'Connected to Twilio', ok: false, detail: voiceErrorText(e as { code?: number; message?: string }) });
    return false;
  }
}
