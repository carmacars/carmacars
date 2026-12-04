// REQ-745: pure helpers for speaking a bug report (no DOM), so they can be tested.
/** Adds spoken text to what is typed: one space between, nothing doubled, capped at the field's length. */
export function joinSpoken(typed: string, spoken: string, max = 4000): string {
  const s = spoken.replace(/\s+/g, ' ').trim();
  if (!s) return typed;
  const base = typed.replace(/\s+$/, '');
  return (base ? `${base} ${s}` : s).slice(0, max);
}

/** The first recording type this browser can make (Chrome and Firefox: WebM or Ogg; Safari: MP4), or '' to let it choose. */
export function pickRecorderType(can: (t: string) => boolean): string {
  return ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus', 'audio/ogg'].find((t) => can(t)) ?? '';
}

/** The longest recording: 5 minutes (about 2.4 MB at 64 kbit/s, far under the 10 MB limit; logs.ts MAX_VOICE_SECONDS). */
export const MAX_RECORD_SECONDS = 300;
