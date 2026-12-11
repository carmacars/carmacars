// REQ-154 (Nov 29): the check every lesson video passes before it is stored, and that the academy-videos job runs on every
// stored video: a voice track with speech in it, and the CarmaCars brand in sampled frames (the intro card: the white logo
// and the red bar on the dark stage; a scene: the dark stage and CarmaCars red). Pure: web/scripts/academy-video-check.mjs
// reads the file with ffprobe and ffmpeg and passes the numbers here.
import { BRAND } from './video.ts';

export type Stream = { codec_type?: string; duration?: string | number };
/** quieter than this over a stretch of the voice is silence (ffmpeg volumedetect's mean volume, dB) */
export const SILENT_DB = -50;

/** What is wrong with the sound: no audio stream, a short one, or silence. */
export function voiceProblems(streams: readonly Stream[], seconds: number, meanDb: number | null): string[] {
  const audio = streams.find((s) => s.codec_type === 'audio');
  if (!audio) return ['no audio track'];
  const out: string[] = [];
  const d = Number(audio.duration);
  if (Number.isFinite(d) && seconds > 0 && d < seconds * 0.8) out.push(`the audio is ${d.toFixed(1)} s of ${seconds.toFixed(1)} s`);
  if (meanDb === null || !(meanDb > SILENT_DB)) out.push('the audio is silent');
  return out;
}

const hex = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)) as [number, number, number];
const RED = [hex(BRAND.red), hex(BRAND.redInk)];
const near = (r: number, g: number, b: number, [R, G, B]: readonly number[], tol = 60) => (r - R!) ** 2 + (g - G!) ** 2 + (b - B!) ** 2 <= tol * tol;

/** The share of a frame's pixels (RGB, 3 bytes a pixel) that are the dark stage, white, and CarmaCars red. */
export function frameColours(rgb: Uint8Array): { dark: number; white: number; red: number } {
  let dark = 0, white = 0, red = 0;
  const n = Math.floor(rgb.length / 3);
  for (let i = 0; i < n; i++) {
    const r = rgb[3 * i]!, g = rgb[3 * i + 1]!, b = rgb[3 * i + 2]!;
    if (r < 0x60 && g < 0x40 && b < 0x40) dark++;
    else if (r > 230 && g > 230 && b > 230) white++;
    if (RED.some((c) => near(r, g, b, c))) red++;
  }
  return n ? { dark: dark / n, white: white / n, red: red / n } : { dark: 0, white: 0, red: 0 };
}

/** What is off-brand: the intro frame (sampled in the intro card) and a scene frame (sampled half way). */
export function brandProblems(intro: Uint8Array, scene: Uint8Array): string[] {
  const out: string[] = [];
  const a = frameColours(intro), b = frameColours(scene);
  if (!(a.dark >= 0.6 && a.white >= 0.002 && a.red >= 0.0008)) out.push('no CarmaCars intro card (logo and red bar on the dark stage)');
  if (!(b.dark >= 0.35 && b.red >= 0.0008)) out.push('the scenes are not in the CarmaCars colours');
  return out;
}
