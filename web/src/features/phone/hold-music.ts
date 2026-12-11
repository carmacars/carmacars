// REQ-638: hold music. When staff put a call on hold, the caller hears a soft looping tune instead of silence. The tune is
// made in the browser (a slow arpeggio of soft sine notes, no audio file, nothing to license) and sent into the call in
// place of the microphone (voice.ts toggleHold). The notes are plain data so a test checks the loop.

/** Frequencies (Hz) of the loop: C major pentatonic, up and down, one note every NOTE_MS. */
export const HOLD_NOTES: readonly number[] = [261.63, 329.63, 392.0, 523.25, 659.25, 523.25, 392.0, 329.63];
export const NOTE_MS = 650;
/** Loudness of one note (0 to 1): quiet enough to sit under a voice if staff speak by mistake. */
export const HOLD_GAIN = 0.12;

/** The note played at step i (the loop never ends). */
export const noteAt = (i: number): number => HOLD_NOTES[((i % HOLD_NOTES.length) + HOLD_NOTES.length) % HOLD_NOTES.length]!;

export interface HoldMusic { stream: MediaStream; stop(): void }

/** Start the tune. Null where the browser has no Web Audio (the call is then simply silent on hold). */
export function startHoldMusic(): HoldMusic | null {
  const Ctx = (globalThis as unknown as { AudioContext?: typeof AudioContext; webkitAudioContext?: typeof AudioContext }).AudioContext
    ?? (globalThis as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctx) return null;
  try {
    const ctx = new Ctx();
    const dest = ctx.createMediaStreamDestination();
    let step = 0;
    let stopped = false;
    const play = () => {
      if (stopped) return;
      const t = ctx.currentTime;
      const osc = ctx.createOscillator();
      const env = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.value = noteAt(step++);
      env.gain.setValueAtTime(0, t);
      env.gain.linearRampToValueAtTime(HOLD_GAIN, t + 0.05);
      env.gain.exponentialRampToValueAtTime(0.0008, t + (NOTE_MS * 1.6) / 1000);
      osc.connect(env); env.connect(dest);
      osc.start(t); osc.stop(t + (NOTE_MS * 1.7) / 1000);
    };
    void ctx.resume?.();
    play();
    const timer = setInterval(play, NOTE_MS);
    return { stream: dest.stream, stop() { stopped = true; clearInterval(timer); void ctx.close?.().catch?.(() => undefined); } };
  } catch { return null; }
}
