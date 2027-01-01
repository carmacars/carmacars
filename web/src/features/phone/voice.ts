// Calls in the browser (release 44, migration 2790): staff place and take calls on the CarmaCars number from the staff and
// Admin portals with Twilio's Voice SDK (self-hosted under /vendor, loaded only on a staff page that needs it). Staff abroad
// never use their own international number. The server gives a token (an hour, renewed before it ends), checks every call
// and keeps it; a Sales person never receives a number masked for them (the call goes by its id).
// One phone a page: this module keeps it and its state; VoiceDock shows it, the Call buttons start calls through it.

import { httpReason, voiceErrorText } from './twilio.ts';
import { startHoldMusic, type HoldMusic } from './hold-music.ts';
import { desktopNotice } from '../sounds/desktop.ts';
import { tabLead, type LeadMsg, type TabLead } from '../../lib/tabs/lead.ts';
import { voicePage } from '../../lib/security/csp.ts';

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

export type DialTab = 'keypad' | 'contacts' | 'insurance';
export type VoicePhase = 'idle' | 'dialing' | 'starting' | 'calling' | 'ringing_in' | 'in_call' | 'problem';
/** r50 hotfix 2: number (what the call screen shows under the name), held (on hold: their voice and ours paused) */
export interface VoiceState { phase: VoicePhase; who?: string; number?: string; since?: number; muted?: boolean; held?: boolean; message?: string; ring?: boolean; out?: boolean;
  /** REQ-763: the call is in another tab of this browser (the tab that rings); this tab shows it and its buttons work it there */
  remote?: boolean;
  /** REQ-638: the call screen is shrunk to a bar */
  min?: boolean;
  /** REQ-1324: the dialer's tab */
  tab?: DialTab;
  /** REQ-715: an outgoing call dropped on the phone service's socket: one tap calls the same person again */
  redial?: boolean;
  /** REQ-1059: the browser opens the microphone only after a tap, so the other person hears nothing until then */
  tapMic?: boolean }

// REQ-763 (Dec 4): 50 or more staff tabs open at once. Only one tab of a browser holds the phone that rings (the lead,
// lib/tabs/lead.ts): one Twilio registration and one presence beat per browser instead of one per tab, so a ring is one
// ring, Twilio's limit on registrations per person is never reached, and closing a tab never marks the person offline
// while other tabs stay open. The lead tells every tab about its call; any tab shows it, and Answer, Decline, Mute, Hold,
// the keypad and End pressed in any tab work the call in the lead. Calls placed from a tab stay in that tab.
const ACTIVE: VoicePhase[] = ['starting', 'calling', 'ringing_in', 'in_call'];
let state: VoiceState = { phase: 'idle' };
let remote: VoiceState | null = null;
let onScreen: VoiceState = state;
const subs = new Set<() => void>();
const publish = () => {
  onScreen = state.phase === 'idle' && remote && ACTIVE.includes(remote.phase) ? { ...remote, remote: true } : state;
  for (const f of subs) f();
};
// REQ-638: the call screen shrinks to a bar so the portal (and the Call helper under it) stays usable during a call
let minimized = false;
const set = (s: VoiceState) => {
  state = { ...s, min: minimized };
  if (lead?.role() === 'lead') lead.post({ t: 'state', s, hidden: typeof document !== 'undefined' && document.visibilityState === 'hidden' });
  busyNow();
  publish();
};
export const voiceState = (): VoiceState => onScreen;
export function setMinimized(on: boolean): void { minimized = on && state.phase !== 'idle'; set(state); }
export function subscribeVoice(f: () => void): () => void { subs.add(f); return () => { subs.delete(f); }; }

let device: TwilioDevice | null = null;
let deviceP: Promise<TwilioDevice | null> | null = null;
let current: TwilioCall | null = null;
let incoming: TwilioCall | null = null;
let beat: ReturnType<typeof setInterval> | null = null;
let ringing = false;
let lead: TabLead | null = null;
const TAB = Math.random().toString(36).slice(2, 10);
// the lead: other tabs of this browser on a call of their own (tab -> when it last said so)
const busyTabs = new Map<string, number>();
export const BUSY_EVERY_MS = 30_000;
export const BUSY_STALE_MS = 150_000;
let busySent = false;
let busyBeat: ReturnType<typeof setInterval> | null = null;
let remoteHidden = false;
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

type TokenAnswer = { ok: true; token: string; ring: boolean; ttl: number; script?: string | null } | { ok: false; message: string; slow?: boolean };
/** REQ-715: a busy server (slow: true) or no answer at all gets one more try after RETRY_MS; the second answer stands. */
export const RETRY_MS = 1500;
const SOCKET_CODES = new Set([31005, 31009, 53000, 53001]);
const pause = () => new Promise((r) => setTimeout(r, RETRY_MS));
// 5521 (REQ-547): what to say on a voicemail when an outbound call is not answered (from the token; null: no extension yet)
let script: string | null = null;
export const voicemailScript = (): string | null => script;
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
    if (j && 'ok' in j && r.ok) { if (j.ok) script = j.script ?? null; return j; }
    // REQ-715: an HTTP error (400, 403, 502, 504, ...) gets one more try and a plain reason with its code
    const said = (j as { message?: string; error?: string } | null);
    const why = said?.message ?? said?.error;
    if (!r.ok) return { ok: false, slow: true, message: why ? `${why} (${r.status})` : httpReason(r.status, 'The phone could not start') };
    return { ok: false, message: why ?? 'The phone could not start. Reload the page.' };
  } catch { return { ok: false, slow: true, message: 'The phone could not start: the server did not answer. Try again in a moment.' }; }
}
async function post(action: string, p: Record<string, unknown>): Promise<Record<string, unknown>> {
  const r = await fetch('/api/staff/phone', { method: 'POST', headers: { 'content-type': 'application/json' }, credentials: 'same-origin', keepalive: true,
    body: JSON.stringify({ action, ...p }), signal: AbortSignal.timeout(20_000) });
  const j = ((await r.json().catch(() => ({}))) as Record<string, unknown>) ?? {};
  if (r.ok) return j;
  // REQ-715: an HTTP error gets one more try (slow) and a plain reason with its code
  const why = typeof j.message === 'string' ? j.message : typeof j.error === 'string' ? j.error : null;
  return { ...j, ok: false, slow: true, message: why ? `${why} (${r.status})` : httpReason(r.status, 'The call did not start') };
}

const whoOf = (c: TwilioCall) => c.customParameters?.get('who') || 'A caller';

function watch(c: TwilioCall, who: string, number?: string, out?: boolean) {
  c.on('accept', () => set({ phase: 'in_call', who, number, since: Date.now(), muted: false, held: false, ring: ringing, out }));
  // only the call on the screen changes the screen (a call that already ended never closes the next one)
  const end = (): boolean => {
    const mine = current === c || incoming === c;
    if (mine) stopHold();
    if (current === c) current = null; if (incoming === c) incoming = null;
    if (mine && state.phase !== 'problem') set({ phase: 'idle', ring: ringing });
    return mine;
  };
  c.on('disconnect', end); c.on('cancel', end); c.on('reject', end);
  c.on('error', (e: unknown) => { if (end()) set({ phase: 'problem', message: problemText(e), ring: ringing, redial: !!out && !!lastCall && SOCKET_CODES.has((e as { code?: number } | null)?.code ?? 0) }); });
  c.on('mute', (m: unknown) => { if (!state.held) set({ ...state, muted: !!m }); });
}

function problemText(e: unknown): string {
  // r48 CM: the code is named (the Admin's Test call finds the step behind it)
  return voiceErrorText(e as { code?: number; message?: string } | null);
}

/** REQ-1059 (Jan 1: "A user gesture is required" on an iPhone): when a headset comes or goes, the SDK stops the microphone and asks
 *  for it again by itself. Safari may allow that only after a tap, and the call went on in silence. The request now waits for the
 *  next tap, and the call screen says so; a tap after the call ended opens nothing. */
const needsTap = (e: unknown): boolean => (e as { name?: string } | null)?.name === 'InvalidAccessError';
const nextTap = () => new Promise<void>((resolve) => {
  const on = () => { for (const k of ['click', 'touchend', 'keydown']) document.removeEventListener(k, on, true); resolve(); };
  for (const k of ['click', 'touchend', 'keydown']) document.addEventListener(k, on, true);
});
async function openMicrophone(c: MediaStreamConstraints): Promise<MediaStream> {
  const onCall = () => !!(current || incoming) || state.phase === 'starting';
  for (;;) {
    try {
      const s = await navigator.mediaDevices.getUserMedia(c);
      if (state.tapMic) set({ ...state, tapMic: false });
      return s;
    } catch (e) { if (!needsTap(e)) throw e; }
    if (onCall()) { set({ ...state, tapMic: true }); await nextTap(); }
    // noise.ts leaves a cancelled request out of the error list
    if (!onCall()) throw new DOMException('The microphone request was cancelled: no call is on', 'AbortError');
  }
}

/** The phone of this page: made once (and registered for incoming calls when this person rings). */
async function ensureDevice(first?: TokenAnswer): Promise<TwilioDevice | null> {
  if (device) return device;
  deviceP ??= (async () => {
    const t = first ?? await token();
    if (!t.ok) { set({ phase: state.phase === 'starting' ? 'problem' : state.phase, message: t.message }); deviceP = null; return null; }
    let Ctor: DeviceCtor;
    try { Ctor = await loadSdk(); } catch (e) { set({ phase: 'problem', message: e instanceof Error ? e.message : 'The phone did not load.' }); deviceP = null; return null; }
    const d = new Ctor(t.token, { getUserMedia: openMicrophone, closeProtection: 'A call is on: leaving this page ends it.', codecPreferences: ['opus', 'pcmu'], appName: 'carmacars-staff', tokenRefreshMs: 120_000 });
    d.on('tokenWillExpire', () => { void token().then((n) => { if (n.ok) d.updateToken(n.token); }); });
    d.on('incoming', (c: unknown) => {
      const call = c as TwilioCall;
      // already on a call (here or in another tab of this browser): the others online take it
      if (current || incoming || othersBusy()) { call.reject(); return; }
      incoming = call; minimized = false; watch(call, whoOf(call));
      set({ phase: 'ringing_in', who: whoOf(call), ring: ringing });
      // REQ-1192: a ring in a tab behind other windows also shows on the computer
      if (document.visibilityState === 'hidden') void desktopNotice(`Incoming call: ${whoOf(call)}`, 'cc-incoming-call');
    });
    d.on('error', (e: unknown) => { if (state.phase === 'starting' || state.phase === 'calling') set({ phase: 'problem', message: problemText(e), ring: ringing }); });
    device = d;
    if (t.ring && lead?.role() !== 'follow') await ringHere(d, true);
    set({ ...state, ring: ringing });
    return d;
  })();
  return deviceP;
}

/** REQ-763: this tab rings for the browser: register for incoming calls and beat presence (with busy) every minute.
 *  On close, offline only when no other tab of the browser waits to take over. */
let offlineOnClose = false;
async function ringHere(d: TwilioDevice, ring: boolean): Promise<void> {
  ringing = ring;
  if (!ring) return;
  await d.register().catch(() => undefined);
  beat ??= setInterval(() => { void presence(); }, 60_000);
  if (offlineOnClose) return;
  offlineOnClose = true;
  addEventListener('pagehide', () => {
    lead?.post({ t: 'bye' });
    if (!lead?.others()) void post('voice_presence', { online: false }).catch(() => undefined);
  }, { once: true });
}
const callHere = () => ACTIVE.includes(state.phase) && state.phase !== 'ringing_in';
const presence = () => post('voice_presence', { online: true, busy: callHere() || othersBusy() }).catch(() => undefined);
function othersBusy(): boolean {
  const now = Date.now();
  for (const [k, at] of busyTabs) if (now - at > BUSY_STALE_MS) busyTabs.delete(k);
  return busyTabs.size > 0;
}

/** A tab with a call of its own tells the lead (and again every 30 s while it lasts), so the lead turns away incoming
 *  calls and the database rings this person last (5900). */
function busyNow(): void {
  const on = callHere();
  if (lead?.role() === 'follow' && on !== busySent) {
    busySent = on;
    lead.post({ t: 'busy', id: TAB, on });
    if (on) busyBeat ??= setInterval(() => lead?.post({ t: 'busy', id: TAB, on: true }), BUSY_EVERY_MS);
    else if (busyBeat) { clearInterval(busyBeat); busyBeat = null; }
  }
  if (lead?.role() !== 'follow' && ringing && on !== busySent) { busySent = on; void presence(); }
}

function onMsg(m: LeadMsg): void {
  const r = lead?.role();
  if (r === 'follow') {
    if (m.t === 'state') { remote = (m.s as VoiceState) ?? null; remoteHidden = m.hidden === true; publish(); ringer(); }
    // a new lead asks: a tab on a call says so at once
    else if (m.t === 'hello' && busySent) lead?.post({ t: 'busy', id: TAB, on: true });
    else if (m.t === 'bye') { remote = null; publish(); ringer(); }
    return;
  }
  if (r !== 'lead') return;
  if (m.t === 'hello') lead?.post({ t: 'state', s: state, hidden: document.visibilityState === 'hidden' });
  else if (m.t === 'busy' && typeof m.id === 'string') {
    const before = othersBusy();
    if (m.on) busyTabs.set(m.id, Date.now()); else busyTabs.delete(m.id);
    if (ringing && before !== othersBusy()) void presence();
  } else if (m.t === 'cmd') {
    const c = m.c;
    if (c === 'answer') answer(); else if (c === 'decline') decline(); else if (c === 'hangup') hangUp();
    else if (c === 'mute') toggleMute(); else if (c === 'hold') toggleHold(); else if (c === 'digit' && typeof m.d === 'string') sendDigit(m.d);
  }
}

function onRole(r: 'lead' | 'follow' | 'solo'): void {
  if (r === 'follow') {
    lead?.post({ t: 'hello' });
    addEventListener('pagehide', () => { if (lead?.role() === 'follow') lead.post({ t: 'gone' }); }, { once: true });
    return;
  }
  remote = null; publish(); ringer();
  // promoted from follower: its busy reports end; the other tabs say whether they are on a call
  if (busyBeat) { clearInterval(busyBeat); busyBeat = null; }
  busySent = false;
  lead?.post({ t: 'hello' });
  if (typeof document !== 'undefined') document.addEventListener('visibilitychange', () => lead?.post({ t: 'state', s: state, hidden: document.visibilityState === 'hidden' }));
  lead?.post({ t: 'state', s: state, hidden: typeof document !== 'undefined' && document.visibilityState === 'hidden' });
  // the phone itself (the SDK, about 300 KB) loads now only for a person incoming calls ring; the others load it on their
  // first call. A tab that takes over the lead with a phone already made for its own call registers that one.
  void token().then((t) => {
    if (!t.ok || !t.ring) return;
    if (device) { device.updateToken(t.token); void ringHere(device, true); } else void ensureDevice(t);
  });
}

/** REQ-1172: true when the tab was opened on a page whose policy blocks calls (a public page or an account page) and moved to the
 *  portal without a new document: one reload gives the portal's own policy. Never twice within a minute. */
export function reloadForCalls(): boolean {
  try {
    const opened = performance.getEntriesByType('navigation')[0]?.name;
    if (!opened || voicePage(new URL(opened).pathname)) return false;
    const last = Number(sessionStorage.getItem('cc-voice-reload') ?? 0);
    if (Date.now() - last < 60_000) return false;
    sessionStorage.setItem('cc-voice-reload', String(Date.now()));
    window.location.reload();
    return true;
  } catch { return false; }
}

type Nav = { locks?: unknown };
/** On a staff page: get ready to ring for incoming calls (only the people the database says ring), in one tab of the
 *  browser (REQ-763). */
export function startVoice(): void {
  if (typeof window === 'undefined' || lead) return;
  if (reloadForCalls()) return;
  const nav = (typeof navigator !== 'undefined' ? navigator : {}) as Nav;
  lead = tabLead('cc-voice', {
    locks: (nav.locks ?? null) as Parameters<typeof tabLead>[1]['locks'],
    channel: typeof BroadcastChannel !== 'undefined' ? (n) => new BroadcastChannel(n) as unknown as ReturnType<NonNullable<Parameters<typeof tabLead>[1]['channel']>> : null
  }, onRole, onMsg);
}

/** A button pressed on a call shown from another tab: sent to that tab. */
const toLead = (c: string, d?: string): boolean => {
  if (!onScreen.remote || !lead) return false;
  lead.post({ t: 'cmd', c, ...(d ? { d } : {}) });
  return true;
};

/** REQ-763: a follower tab the person looks at rings too while the lead tab is hidden (a browser may keep a tab nobody
 *  touched silent), with the North American ring: 2 s on, 4 s off. */
let ringCtx: AudioContext | null = null;
let ringTimer: ReturnType<typeof setInterval> | null = null;
let tones: OscillatorNode[] = [];
function ringer(): void {
  const want = !!onScreen.remote && onScreen.phase === 'ringing_in' && remoteHidden && typeof document !== 'undefined' && document.visibilityState === 'visible';
  if (!want) {
    if (ringTimer) { clearInterval(ringTimer); ringTimer = null; }
    for (const o of tones) { try { o.stop(); } catch { /* ended */ } }
    tones = [];
    return;
  }
  if (ringTimer || typeof AudioContext === 'undefined') return;
  const burst = () => {
    try {
      ringCtx ??= new AudioContext();
      void ringCtx.resume().catch(() => undefined);
      const g = ringCtx.createGain(); g.gain.value = 0.08; g.connect(ringCtx.destination);
      tones = [440, 480].map((f) => { const o = ringCtx!.createOscillator(); o.frequency.value = f; o.connect(g); o.start(); o.stop(ringCtx!.currentTime + 2); return o; });
    } catch { /* no sound: the screen still shows the call */ }
  };
  burst();
  ringTimer = setInterval(burst, 6000);
}
if (typeof document !== 'undefined') document.addEventListener?.('visibilitychange', () => ringer());

/** A call to a person, placed in the browser with the CarmaCars number as caller ID. */
type CallArgs = { number: string; booking?: string | null; name?: string | null; lead?: string | null; renter?: string | null };
let lastCall: CallArgs | null = null;
/** REQ-715: the same call again, after an outgoing call dropped on the phone service's socket */
export function redial(): void { if (lastCall) void placeCall(lastCall); }
export async function placeCall(o: CallArgs): Promise<void> {
  // one call at a time: a second tap while one starts, rings or is on does nothing
  if (current || incoming || state.phase === 'starting' || state.phase === 'calling' || state.phase === 'in_call' || onScreen.remote) return;
  lastCall = o;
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
    current = c; watch(c, who, shown, true);
    set({ phase: 'calling', who, number: shown, ring: ringing, out: true });
    if (typeof window !== 'undefined') window.dispatchEvent?.(new Event('cc-call-started'));
  } catch (e) { if (my === attempt) set({ phase: 'problem', message: problemText(e), ring: ringing }); }
}

export function answer(): void {
  if (onScreen.remote) { void micReady().then(() => toLead('answer')); return; }
  if (incoming) { current = incoming; incoming = null; current.accept(); }
}
/** Before a call shown from another tab is answered: the microphone is allowed here, where the person sees the prompt
 *  (the lead tab may be hidden). The permission is the site's, so the lead uses it. */
async function micReady(): Promise<void> {
  try { if ((await navigator.permissions?.query({ name: 'microphone' as PermissionName }))?.state === 'granted') return; } catch { /* not every browser answers */ }
  try { for (const tr of (await navigator.mediaDevices.getUserMedia({ audio: true })).getTracks()) tr.stop(); } catch { /* the lead asks itself */ }
}
export function decline(): void { if (toLead('decline')) return; if (incoming) { incoming.reject(); incoming = null; set({ phase: 'idle', ring: ringing }); } }
/** End: always ends what is on the screen, also a call still starting (it is dropped as soon as it connects). */
export function hangUp(): void {
  if (toLead('hangup')) return;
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
export function toggleMute(): void { if (toLead('mute')) return; if (current && !state.held) current.mute(!current.isMuted()); }
export function sendDigit(d: string): void { if (toLead('digit', d)) return; if (current && /^[0-9*#]$/.test(d)) current.sendDigits(d); }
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

/** The call screen's dialer, on the keypad or another tab (open already: it changes tab). */
export function openDialer(tab: DialTab = 'keypad'): void {
  if (state.phase === 'idle' || state.phase === 'problem' || state.phase === 'dialing') set({ phase: 'dialing', tab, ring: ringing });
}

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
  if (toLead('hold')) return;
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
