import { AppState, PermissionsAndroid, Platform } from 'react-native';
import { Call, CallInvite, Voice, type AudioDevice } from '@twilio/voice-react-native-sdk';
import type { usePortalAct } from '@/api/portal';
import { setOnCall } from '@/push/busy';
import { voiceErrorText } from '../../../../../../web/src/features/phone/twilio.ts';

// web/src/features/phone/voice.ts in the app: the staff phone on the CarmaCars number, with Twilio's Voice SDK for React
// Native (CallKit on iPhone). One phone for the app: this module keeps it and its state; VoiceDock shows it, the caller
// pop-up hears when a call starts. The token, the call start and presence come from the website's own handler
// (/api/staff/phone, through portal fns common.phoneRead and common.phonePost), as the signed-in person; no secret is in the app.
// Not here, because the app has one phone and no tabs: the one-tab-rings lead of REQ-763 and the ring of a follower tab.

export type VoicePhase = 'idle' | 'dialing' | 'starting' | 'calling' | 'ringing_in' | 'in_call' | 'problem';
/** The dialer's tabs. */
export type DialTab = 'keypad' | 'contacts' | 'insurance';
export interface VoiceState { phase: VoicePhase; tab?: DialTab; who?: string; number?: string; since?: number; muted?: boolean; held?: boolean; message?: string; ring?: boolean; out?: boolean; min?: boolean; /** the phone lost its line on a call made here: offer it again */ redial?: boolean }
export interface VoiceContact { name: string; number: string; shown: string; lead: string | null; renter: string | null }
type Act = ReturnType<typeof usePortalAct>;
type Answer = { status: number; body: Record<string, unknown> };

let act: Act | null = null;
/** The screen's portal act (the signed-in person); set by VoiceDock. */
export function setVoiceAct(a: Act): void { act = a; }

async function read(p: Record<string, unknown>): Promise<Answer | null> {
  if (!act) return null;
  const r = await act<Answer>('fn', 'common.phoneRead', p).catch(() => null);
  return r?.ok ? r.data : null;
}
async function post(action: string, p: Record<string, unknown>): Promise<Record<string, unknown>> {
  if (!act) return {};
  const r = await act<Answer>('fn', 'common.phonePost', { action, ...p }).catch(() => null);
  return r?.ok ? r.data.body : { ok: false, slow: true, message: 'The server did not answer. Try again in a moment.' };
}
class Refused extends Error {}
/** Whether a read failed because this person may not do it (not because the server or the connection did not answer). */
export const refused = (e: unknown): boolean => e instanceof Refused;
/** The website's phoneRead (features/phone/client.tsx): the answer, or an error with the server's words. */
export async function phoneRead<T>(what: string, p: Record<string, unknown> = {}): Promise<T> {
  const r = await read({ what, ...p });
  if (!r) throw new Error('Could not load');
  if (r.status < 200 || r.status >= 300) throw new (r.status >= 400 && r.status < 500 ? Refused : Error)(typeof r.body.error === 'string' ? r.body.error : 'Could not load');
  return r.body as T;
}
/** The website's phoneDo: the answer, or an error with the server's words. */
export async function phoneDo<T = { ok: boolean }>(action: string, p: Record<string, unknown> = {}): Promise<T> {
  if (!act) throw new Error('Something went wrong');
  const r = await act<Answer>('fn', 'common.phonePost', { action, ...p });
  if (!r.ok) throw new Error(r.message);
  if ((r.data.status < 200 || r.data.status >= 300) && typeof r.data.body.error === 'string') throw new Error(r.data.body.error);
  return r.data.body as T;
}

// ---------------------------------------------------------------- state
const ACTIVE: VoicePhase[] = ['starting', 'calling', 'ringing_in', 'in_call'];
let state: VoiceState = { phase: 'idle' };
let minimized = false;
const subs = new Set<() => void>();
const set = (s: VoiceState) => { state = { ...s, min: minimized }; setOnCall(ACTIVE.includes(s.phase)); busyNow(); for (const f of subs) f(); };
export const voiceState = (): VoiceState => state;
export function subscribeVoice(f: () => void): () => void { subs.add(f); return () => { subs.delete(f); }; }
export function setMinimized(on: boolean): void { minimized = on && state.phase !== 'idle'; set(state); }
/** REQ-563: a call placed here shows its caller card at once (the website's cc-call-started event). */
const started = new Set<() => void>();
export function onCallStarted(f: () => void): () => void { started.add(f); return () => { started.delete(f); }; }

// ---------------------------------------------------------------- the phone
let voice: Voice | null = null;
let current: Call | null = null;
let incoming: CallInvite | null = null;
let ringing = false;
let attempt = 0;
let script: string | null = null;
export const voicemailScript = (): string | null => script;
type TokenAnswer = { ok: true; token: string; ring: boolean; ttl: number; script?: string | null } | { ok: false; message: string; slow?: boolean };
let held: { t: TokenAnswer & { ok: true }; until: number } | null = null;
const RETRY_MS = 1500;
const SOCKET_CODES = new Set([31005, 31009, 53000, 53001]);
const pause = () => new Promise((r) => setTimeout(r, RETRY_MS));

async function tokenOnce(): Promise<TokenAnswer> {
  const r = await read({ what: 'voice_token', push: Platform.OS === 'ios' ? 'ios' : 'android' });
  if (!r) return { ok: false, slow: true, message: 'The phone could not start: the server did not answer. Try again in a moment.' };
  const j = r.body as TokenAnswer | { error?: string };
  if ('ok' in j) { if (j.ok) script = j.script ?? null; return j; }
  return { ok: false, message: (j as { error?: string }).error ?? 'The phone could not start. Reload the page.' };
}
/** The token (an hour), kept until 5 minutes before it ends; a busy server gets one more try (REQ-715). */
async function token(): Promise<TokenAnswer> {
  if (held && held.until > Date.now()) return held.t;
  let t = await tokenOnce();
  if (!t.ok && t.slow) { await pause(); t = await tokenOnce(); }
  if (t.ok) held = { t, until: Date.now() + Math.max(60, t.ttl - 300) * 1000 };
  return t;
}

/** The phone's own words for a refused microphone (the website's name the browser's address bar). */
function problemText(e: unknown): string {
  const x = e as { code?: number; message?: string } | null;
  if (x?.code === 31401 || x?.code === 31402 || /permission|NotAllowed/i.test(x?.message ?? '')) return 'The phone did not allow the microphone. Allow it for CarmaCars in Settings and call again.';
  return voiceErrorText(x);
}
async function micReady(): Promise<boolean> {
  if (Platform.OS !== 'android') return true;
  const r = await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.RECORD_AUDIO).catch(() => 'denied');
  return r === PermissionsAndroid.RESULTS.GRANTED;
}
/** Android rings only with the microphone allowed, so a staff line asks as it starts (Bluetooth: for a headset). */
async function lineReady(): Promise<void> {
  if (Platform.OS !== 'android') return;
  const P = PermissionsAndroid.PERMISSIONS;
  await PermissionsAndroid.requestMultiple(Number(Platform.Version) >= 31 ? [P.RECORD_AUDIO, P.BLUETOOTH_CONNECT] : [P.RECORD_AUDIO]).catch(() => undefined);
}

function watch(c: Call, who: string, number?: string, out?: boolean) {
  c.on(Call.Event.Connected, () => set({ phase: 'in_call', who, number, since: Date.now(), muted: false, held: false, ring: ringing, out }));
  const end = (e?: unknown) => {
    if (current !== c) return;
    current = null;
    if (e) set({ phase: 'problem', message: problemText(e), ring: ringing, redial: !!out && !!lastCall && SOCKET_CODES.has((e as { code?: number }).code ?? 0) });
    else if (state.phase !== 'problem') set({ phase: 'idle', ring: ringing });
  };
  c.on(Call.Event.Disconnected, (e) => end(e));
  c.on(Call.Event.ConnectFailure, (e) => end(e ?? {}));
}

function ensureVoice(): Voice {
  if (voice) return voice;
  const v = new Voice();
  // the SDK's typing names the invite by its own listener type: the listener is cast
  v.on(Voice.Event.CallInvite, ((inv: CallInvite) => {
    // already on a call: the others online take it
    if (current || incoming) { void inv.reject(); return; }
    incoming = inv; minimized = false;
    const who = inv.getCustomParameters()?.who || 'A caller';
    // answered or declined from the phone's own call screen (CallKit) as well as here
    inv.on(CallInvite.Event.Accepted, (c: Call) => { incoming = null; current = c; watch(c, who); set({ phase: 'in_call', who, since: Date.now(), muted: false, held: false, ring: ringing }); });
    const gone = () => { if (incoming === inv) { incoming = null; set({ phase: 'idle', ring: ringing }); } };
    inv.on(CallInvite.Event.Rejected, gone); inv.on(CallInvite.Event.Cancelled, gone);
    set({ phase: 'ringing_in', who, ring: ringing });
  }) as unknown as Voice.Listener.CallInvite);
  voice = v;
  return v;
}

let beat: ReturnType<typeof setInterval> | null = null;
let busySent = false;
const callHere = () => ACTIVE.includes(state.phase) && state.phase !== 'ringing_in';
const presence = () => post('voice_presence', { online: true, busy: callHere() }).catch(() => undefined);
function busyNow(): void { const on = callHere(); if (ringing && on !== busySent) { busySent = on; void presence(); } }

let begun = false;
/** On a staff page: get ready to ring for incoming calls (only the people the database says ring). */
export function startVoice(): void {
  if (begun) return;
  begun = true;
  void token().then(async (t) => {
    if (!t.ok || !t.ring) return;
    await lineReady();
    const v = ensureVoice();
    if (Platform.OS === 'ios') await v.initializePushRegistry().catch(() => undefined);
    await v.register(t.token).catch(() => undefined);
    ringing = true;
    set({ ...state, ring: true });
    beat ??= setInterval(() => { if (AppState.currentState === 'active') void presence(); }, 60_000);
  });
}

interface CallArgs { number: string; booking?: string | null; name?: string | null; lead?: string | null; renter?: string | null }
let lastCall: CallArgs | null = null;
/** The last call made here, again. */
export function redial(): void { if (lastCall) void placeCall(lastCall); }
/** A call to a person with the CarmaCars number as caller ID (the server finds a number masked for Sales). */
export async function placeCall(o: CallArgs): Promise<void> {
  if (current || incoming || state.phase === 'starting' || state.phase === 'calling' || state.phase === 'in_call') return;
  const my = ++attempt;
  lastCall = o;
  // on a phone the call starts as a bar, so the Call helper under it shows (REQ-563, REQ-638)
  minimized = true;
  const shown = o.number;
  set({ phase: 'starting', who: o.name?.trim() || shown || 'the customer', number: shown, ring: ringing });
  const body = { via: 'browser', number: o.number, ...(o.booking ? { booking_number: o.booking } : {}), ...(o.name ? { name: o.name } : {}),
    ...(o.lead ? { lead: o.lead } : {}), ...(o.renter ? { renter: o.renter } : {}) };
  let r = await post('phone_call', body);
  if (r.ok !== true && r.slow === true && my === attempt) { await pause(); if (my !== attempt) return; r = await post('phone_call', body); }
  if (my !== attempt) return;
  if (r.ok !== true || typeof r.id !== 'string' || typeof r.t !== 'string') {
    set({ phase: 'problem', message: String(r.message ?? r.error ?? 'The call did not start. Try again in a moment.'), ring: ringing }); return;
  }
  const who = typeof r.who === 'string' && r.who ? r.who : o.name?.trim() || shown || 'the customer';
  const t = await token();
  if (my !== attempt) return;
  if (!t.ok) { set({ phase: 'problem', message: t.message, ring: ringing }); return; }
  if (!(await micReady())) { set({ phase: 'problem', message: problemText({ code: 31401 }), ring: ringing }); return; }
  const v = ensureVoice();
  const params = { call: r.id, t: r.t };
  try {
    const c = await v.connect(t.token, { params, contactHandle: who }).catch(async (e: unknown) => {
      if (my !== attempt || !SOCKET_CODES.has((e as { code?: number } | null)?.code ?? 0)) throw e;
      await pause();
      if (my !== attempt) throw e;
      return v.connect(t.token, { params, contactHandle: who });
    });
    if (my !== attempt) { void c.disconnect(); return; }
    current = c; watch(c, who, shown, true);
    set({ phase: 'calling', who, number: shown, ring: ringing, out: true });
    for (const f of started) f();
  } catch (e) { if (my === attempt) set({ phase: 'problem', message: problemText(e), ring: ringing }); }
}

export function answer(): void {
  const inv = incoming;
  if (!inv) return;
  void micReady().then(async (ok) => {
    if (!ok) { set({ phase: 'problem', message: problemText({ code: 31401 }), ring: ringing }); return; }
    // the accepted event sets the call on the screen
    await inv.accept().catch((e: unknown) => { if (incoming === inv) { incoming = null; set({ phase: 'problem', message: problemText(e), ring: ringing }); } });
  });
}
export function decline(): void { if (incoming) { void incoming.reject(); incoming = null; set({ phase: 'idle', ring: ringing }); } }
/** End: always ends what is on the screen, also a call still starting (it is dropped as soon as it connects). */
export function hangUp(): void {
  if (current) void current.disconnect().catch(() => undefined);
  if (state.phase === 'starting' || state.phase === 'calling' || state.phase === 'in_call') {
    attempt++;
    current = null;
    set({ phase: 'idle', ring: ringing });
  }
}
export function toggleMute(): void {
  const c = current;
  if (!c || state.held) return;
  const m = !state.muted;
  void c.mute(m).then(() => { if (current === c) set({ ...state, muted: m }); });
}
export function sendDigit(d: string): void { if (current && /^[0-9*#]$/.test(d)) void current.sendDigits(d); }
export function dismiss(): void { minimized = false; if (state.phase === 'problem' || state.phase === 'dialing') set({ phase: 'idle', ring: ringing }); }
/** The dialer, on the keypad or another tab; open already, it goes to that tab. */
export function openDialer(tab: DialTab = 'keypad'): void { if (['idle', 'problem', 'dialing'].includes(state.phase)) set({ phase: 'dialing', tab, ring: ringing }); }

/** Hold: the call stays connected, both voices paused (Twilio's hold; the website's hold music is not played here).
 *  Pressed again: both come back, and the microphone as it was before. */
let mutedBeforeHold = false;
export function toggleHold(): void {
  const c = current;
  if (!c || state.phase !== 'in_call') return;
  const on = !state.held;
  if (on) mutedBeforeHold = !!state.muted;
  void c.hold(on).then(() => { if (current === c) set({ ...state, held: on, muted: on ? true : mutedBeforeHold }); });
}

/** The call screen's contacts: the people called last, or a search (Sales: their own leads, masked). */
export async function voiceContacts(q: string): Promise<VoiceContact[] | null> {
  const r = await read({ what: 'voice_contacts', q: q.trim().slice(0, 60) });
  return r && r.status >= 200 && r.status < 300 && Array.isArray(r.body) ? (r.body as unknown as VoiceContact[]) : null;
}

/** Where the call sound plays: the phone's earpiece, its speaker, or a Bluetooth headset. */
export interface AudioChoice { id: string; label: string }
export interface AudioDevices { outputs: AudioChoice[]; output: string | null; all: AudioDevice[] }
const WORDS: Record<string, string> = { earpiece: 'Phone', speaker: 'Speaker', bluetooth: 'Bluetooth' };
export async function audioDevices(): Promise<AudioDevices | null> {
  const r = await ensureVoice().getAudioDevices().catch(() => null);
  if (!r) return null;
  return { outputs: r.audioDevices.map((d) => ({ id: d.uuid, label: d.type === 'bluetooth' ? d.name || WORDS.bluetooth! : WORDS[d.type] ?? d.name })), output: r.selectedDevice?.uuid ?? null, all: r.audioDevices };
}
export async function chooseSpeaker(a: AudioDevices, id: string): Promise<boolean> {
  const d = a.all.find((x) => x.uuid === id);
  try { if (!d) return false; await d.select(); return true; } catch { return false; }
}
