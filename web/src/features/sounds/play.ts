'use client';
import { DEFAULT_PREFS, prefsKey, readPrefs, TONES, type Prefs, type SoundKind } from './sounds';

// REQ-724: the sounds are made in the browser (Web Audio), so there are no sound files to load. Browsers only allow
// sound after the person clicks or types on the page: unlock() runs on the first click or key press.
type Ctx = AudioContext;
let ctx: Ctx | null = null;

export function unlock(): void {
  if (typeof window === 'undefined') return;
  if (!ctx) {
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    try { ctx = new AC(); } catch { return; }
  }
  // 'interrupted': Safari after a call or another app took the sound
  if (ctx.state !== 'running') void ctx.resume().catch(() => undefined);
}

/** Whether a sound can play now (the page was clicked and the browser let the sound start). */
export const canPlay = (): boolean => ctx?.state === 'running';

/** Plays the kind's sound; nothing before the page was clicked (the browser would refuse it). */
export function playSound(kind: SoundKind): void {
  if (!ctx || ctx.state !== 'running') return;
  const t0 = ctx.currentTime + 0.02;
  for (const [hz, at, len] of TONES[kind]) {
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = 'sine';
    o.frequency.value = hz;
    // a soft start and a fade out, so the note does not click
    g.gain.setValueAtTime(0.0001, t0 + at);
    g.gain.exponentialRampToValueAtTime(0.18, t0 + at + 0.015);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + at + len);
    o.connect(g).connect(ctx.destination);
    o.start(t0 + at);
    o.stop(t0 + at + len + 0.02);
  }
}

/** The person's choices in this browser; a change tells every open part (and other tabs through the storage event). */
export const PREFS_EVENT = 'cc-sounds';
export function loadPrefs(userId: string): Prefs {
  try { return readPrefs(window.localStorage.getItem(prefsKey(userId))); } catch { return { ...DEFAULT_PREFS }; }
}
export function savePrefs(userId: string, p: Prefs): void {
  try { window.localStorage.setItem(prefsKey(userId), JSON.stringify(p)); } catch { /* private mode: this page only */ }
  window.dispatchEvent(new CustomEvent(PREFS_EVENT, { detail: p }));
}
