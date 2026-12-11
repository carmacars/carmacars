// Release 37 (2301): an academy lesson as a real video file. Since r50 hotfix 2 (5260, REQ-154) the academy-videos job draws
// every frame with drawLesson in headless Chromium and encodes an MP4 with ffmpeg; since REQ-154 (Nov 29) every video opens
// on the CarmaCars intro card (the logo, the red bar) and carries the voice: each scene's words read aloud (Kokoro,
// web/scripts/academy-voice.py), each scene as long as its voice. Timeline and layout maths are pure (tested).
import { sceneMs, shotSrc, words, type Scene } from './model.ts';
import { wrap } from '../social/video.ts';

export const LESSON_W = 1280;
export const LESSON_H = 720;
/** REQ-154: the CarmaCars intro card before the first scene, and the quiet after each scene's voice (seconds). */
export const INTRO_S = 2;
export const SCENE_PAUSE_S = 0.6;
/** The largest file the site keeps (the upload route refuses more). */
export const LESSON_MAX_BYTES = 80 * 1024 * 1024;
/** Each item of a list, step or chat arrives this long after the one before (the player's --i stagger). */
export const STAGGER_S = 0.35;

/** Where each scene starts and how long it lasts, in seconds, after the intro card. `voice`: the seconds of each scene's
 *  voice with its pause (academy-voice.py); without it, the player's captions-only timing. */
export function timeline(scenes: readonly Scene[], voice?: readonly number[]): { starts: number[]; durations: number[]; total: number } {
  const durations = scenes.map((s, i) => (voice?.[i] !== undefined ? voice[i]! : sceneMs(s) / 1000));
  const starts: number[] = [];
  let t = INTRO_S;
  for (const d of durations) { starts.push(t); t += d; }
  return { starts, durations, total: Math.round(t * 10) / 10 };
}

/** The scene showing at a time and how far into it (seconds). Past the end: the last scene. */
export function sceneAt(tl: { starts: number[]; durations: number[] }, time: number): { index: number; into: number } {
  if (!tl.starts.length) return { index: 0, into: 0 };
  let i = tl.starts.length - 1;
  while (i > 0 && tl.starts[i]! > time) i--;
  return { index: i, into: Math.max(0, time - tl.starts[i]!) };
}

/** How visible the item n of a scene is at `into` seconds (0..1): each fades in over 0.4 s after its stagger. */
export const itemAlpha = (n: number, into: number) => Math.min(1, Math.max(0, (into - 0.2 - n * STAGGER_S) / 0.4));

/** r50 hotfix 2 (REQ-154, owner Nov 28 12:09: "the Academy videos don't follow the same design kit"): the CarmaCars brand
 *  of web/src/styles/tokens.css, as the slideshow player shows it: a black stage with a red glow, white ink, CarmaCars red
 *  (#D0111B; #FF4D52 for red text on black), grey-300 secondary text, the success and warning colours on ink, 12 px cards,
 *  Inter Display for headings and Inter for text, and the white CarmaCars logo. */
export const BRAND = { bg: '#111111', glow: 'rgba(208,17,27,0.35)', panel: 'rgba(255,255,255,0.06)', ink: '#FFFFFF', muted: '#C9C9C9', dim: '#A3A3A3',
  red: '#D0111B', redInk: '#FF4D52', ok: '#5BD08A', warn: '#F5B94A', them: 'rgba(255,255,255,0.12)', band: '#000000', track: '#2B2B2B', radius: 12 } as const;
export const LESSON_FONTS = { display: '"Inter Display", Inter, "Helvetica Neue", Helvetica, Arial, sans-serif', text: 'Inter, "Helvetica Neue", Helvetica, Arial, sans-serif' };
export const LESSON_LOGO = '/brand/carma-logo-white.svg';
/** The look of the videos the server job makes: a video made with an older look is made again (5260 render_version;
 *  3: the intro card and the voice, REQ-154). The database offers only videos of this look (5393 app.academy_video_look). */
export const LESSON_RENDER_VERSION = 3;
/** The logo's width over its height (the SVG's viewBox, 857.4 by 151.5). */
const LOGO_RATIO = 857.4 / 151.5;
const C = { bg: BRAND.bg, panel: BRAND.panel, ink: BRAND.ink, muted: BRAND.muted, ok: BRAND.ok, warn: BRAND.warn, you: BRAND.red, them: BRAND.them, bar: BRAND.redInk };

/** 2990: the guide screenshots a lesson shows (their addresses), to load before it is recorded. */
export const lessonImages = (scenes: readonly Scene[]): string[] => [...new Set([LESSON_LOGO, ...scenes.flatMap((s) => {
  const v = s.visual;
  if (v.kind === 'shot' && v.img) return [shotSrc(v.img)];
  if (v.kind === 'pic') return [v.src];
  if (v.kind === 'compare') return [v.good.src, v.bad.src]; // 4200: the pictures of the See it lesson
  return [];
})])];

/** 2990: a picture fitted inside a box, keeping its shape, at the box's top left. */
export function fitBox(w: number, h: number, boxW: number, boxH: number): { w: number; h: number } {
  if (!(w > 0 && h > 0)) return { w: 0, h: 0 };
  const k = Math.min(boxW / w, boxH / h);
  return { w: Math.round(w * k), h: Math.round(h * k) };
}

type Img = CanvasImageSource & { width: number; height: number };
/** Draws the lesson at a time: the CarmaCars intro card first (INTRO_S), then the scenes, the captions and the progress bar. A shot scene
 *  draws its screenshot from `images` (by address) when it was loaded, else its heading and line only. */
export function drawLesson(ctx: CanvasRenderingContext2D, title: string, scenes: readonly Scene[], tl: ReturnType<typeof timeline>, time: number, images?: ReadonlyMap<string, Img>,
  fonts: { display: string; text: string } = LESSON_FONTS): void {
  const W = LESSON_W, H = LESSON_H;
  ctx.fillStyle = C.bg; ctx.fillRect(0, 0, W, H);
  // the slideshow's red glow (academy.css .ac-stage::before)
  const glow = ctx.createRadialGradient(W * 0.3, H * 0.3, 0, W * 0.3, H * 0.3, W * 0.55);
  glow.addColorStop(0, BRAND.glow); glow.addColorStop(1, 'rgba(208,17,27,0)');
  ctx.fillStyle = glow; ctx.fillRect(0, 0, W, H);
  ctx.textBaseline = 'top';
  const logo = images?.get(LESSON_LOGO);
  if (time < INTRO_S) {
    // REQ-154: the intro card: the white logo, the CarmaCars red bar, the lesson's name (the frame the brand check samples)
    const a = Math.min(1, time / 0.3);
    ctx.globalAlpha = a;
    const lw = 520, lh = lw / LOGO_RATIO, ly = H / 2 - lh - 40;
    if (logo) ctx.drawImage(logo, (W - lw) / 2, ly, lw, lh);
    ctx.fillStyle = BRAND.red; ctx.fillRect((W - 160) / 2, H / 2 - 8, 160, 8);
    ctx.fillStyle = BRAND.ink; ctx.font = `700 40px ${fonts.display}`;
    const t = wrap(title, W - 256, (s) => ctx.measureText(s).width, 2);
    t.forEach((l, k) => ctx.fillText(l, (W - ctx.measureText(l).width) / 2, H / 2 + 32 + k * 50));
    ctx.fillStyle = BRAND.redInk; ctx.font = `600 22px ${fonts.text}`;
    const kick = 'ACADEMY';
    ctx.fillText(kick, (W - ctx.measureText(kick).width) / 2, H / 2 + 48 + t.length * 50);
    ctx.globalAlpha = 1;
    return;
  }
  const card = (x: number, y: number, w: number, h: number, fill: string) => { ctx.fillStyle = fill; ctx.beginPath(); ctx.roundRect(x, y, w, h, BRAND.radius); ctx.fill(); };
  const spacing = (px: number) => { (ctx as unknown as { letterSpacing?: string }).letterSpacing = `${px}px`; };
  const { index, into } = sceneAt(tl, time);
  const scene = scenes[index];
  if (!scene) return;
  const m = (s: string) => ctx.measureText(s).width;
  const text = (s: string, x: number, y: number, size: number, color: string = C.ink, weight = 400, maxW = W - 2 * x, lines = 3, alpha = 1) => {
    ctx.globalAlpha = alpha; ctx.fillStyle = color; ctx.font = `${weight} ${size}px ${weight >= 700 ? fonts.display : fonts.text}`;
    const out = wrap(s, maxW, m, lines);
    out.forEach((l, k) => ctx.fillText(l, x, y + k * size * 1.25));
    ctx.globalAlpha = 1;
    return y + out.length * size * 1.25;
  };
  // the lesson's name, the logo, and the scene's caption as the red kicker (uppercase, spaced, as the slideshow's)
  if (logo) ctx.drawImage(logo, W - 64 - 28 * LOGO_RATIO, 40, 28 * LOGO_RATIO, 28);
  text(title, 64, 40, 22, BRAND.dim, 600, W - 128 - 28 * LOGO_RATIO - 32, 1);
  spacing(3);
  let y = text(scene.caption.toUpperCase(), 64, 92, 22, BRAND.redInk, 600, W - 128, 1) + 28;
  spacing(0);
  const v = scene.visual;
  const fadeIn = Math.min(1, into / 0.35);
  if (v.kind === 'title') {
    y = text(v.heading, 64, 220, 64, C.ink, 700, W - 128, 2, fadeIn) + 16;
    if (v.text) text(v.text, 64, y, 32, C.muted, 400, W - 128, 3, fadeIn);
  } else if (v.kind === 'rule') {
    ctx.globalAlpha = fadeIn; card(64, y, W - 128, 300, C.panel);
    ctx.fillStyle = v.tone === 'warn' ? C.warn : C.ok; ctx.fillRect(64, y + BRAND.radius, 6, 300 - 2 * BRAND.radius); ctx.globalAlpha = 1;
    const y2 = text(v.heading, 104, y + 32, 40, C.ink, 700, W - 208, 2, fadeIn) + 12;
    text(v.text, 104, y2, 30, C.ink, 400, W - 208, 4, fadeIn);
  } else if (v.kind === 'list' || v.kind === 'steps') {
    y = text(v.heading, 64, y, 40, C.ink, 700, W - 128, 1) + 20;
    v.items.slice(0, 6).forEach((it, n) => {
      const a = itemAlpha(n, into);
      const mark = v.kind === 'steps' ? `${n + 1}.` : '•';
      text(mark, 72, y, 30, C.bar, 700, 48, 1, a);
      y = text(it, 124, y, 30, C.ink, 400, W - 200, 2, a) + 14;
    });
  } else if (v.kind === 'money') {
    y = text(v.heading, 64, y, 40, C.ink, 700, W - 128, 1) + 24;
    const rows: Array<[string, string, boolean]> = [...v.rows.map(([k, x]) => [k, x, false] as [string, string, boolean]), ...(v.total ? [[v.total[0], v.total[1], true] as [string, string, boolean]] : [])];
    rows.slice(0, 7).forEach(([k, x, total], n) => {
      const a = itemAlpha(n, into);
      ctx.globalAlpha = a; ctx.font = `${total ? 700 : 400} 30px ${fonts.text}`; ctx.fillStyle = C.ink;
      ctx.fillText(k, 96, y); const w = m(x); ctx.fillText(x, W - 96 - w, y);
      ctx.globalAlpha = a * 0.3; ctx.fillRect(96, y + 44, W - 192, 2); ctx.globalAlpha = 1;
      y += 56;
    });
  } else if (v.kind === 'shot') {
    y = text(v.heading, 64, y, 40, C.ink, 700, W - 128, 1, fadeIn) + 12;
    const img = v.img ? images?.get(shotSrc(v.img)) : undefined;
    const boxH = H - 128 - 56 - y;
    if (img) {
      const f = fitBox(img.width, img.height, W - 128, boxH);
      ctx.globalAlpha = fadeIn; ctx.fillStyle = '#FFFFFF'; ctx.fillRect(64, y, f.w, f.h); ctx.drawImage(img, 64, y, f.w, f.h); ctx.globalAlpha = 1;
      y += f.h + 10;
    }
    text(v.text || 'In the guide', 64, Math.min(y, H - 128 - 40), 24, C.muted, 400, W - 128, 1, fadeIn);
  } else if (v.kind === 'pic') {
    // 4200: a screen or photo, with its legend under it
    y = text(v.heading, 64, y, 40, C.ink, 700, W - 128, 1, fadeIn) + 12;
    const img = images?.get(v.src);
    const legend = [...(v.pins ?? []).map((p) => `${p.n}. ${p.label}`), ...(v.text ? [v.text] : [])].join('   ');
    const boxH = H - 128 - 56 - y;
    if (img) {
      const f = fitBox(img.width, img.height, W - 128, boxH);
      ctx.globalAlpha = fadeIn; ctx.fillStyle = '#FFFFFF'; ctx.fillRect(64, y, f.w, f.h); ctx.drawImage(img, 64, y, f.w, f.h);
      ctx.fillStyle = BRAND.red;
      for (const p of v.pins ?? []) { const px = 64 + (f.w * p.x) / 100, py = y + (f.h * p.y) / 100; ctx.beginPath(); ctx.arc(px, py, 13, 0, Math.PI * 2); ctx.fill(); ctx.fillStyle = '#FFFFFF'; ctx.font = `700 16px ${fonts.text}`; ctx.fillText(String(p.n), px - 5, py - 9); ctx.fillStyle = BRAND.red; }
      ctx.globalAlpha = 1;
      y += f.h + 10;
    }
    text(legend || v.alt, 64, Math.min(y, H - 128 - 40), 24, C.muted, 400, W - 128, 1, fadeIn);
  } else if (v.kind === 'compare') {
    y = text(v.heading, 64, y, 40, C.ink, 700, W - 128, 1, fadeIn) + 12;
    const boxW = (W - 128 - 32) / 2, boxH = H - 128 - 90 - y;
    ([['Good', v.good, BRAND.ok], ['Not good', v.bad, BRAND.redInk]] as const).forEach(([label, p, color], n) => {
      const x = 64 + n * (boxW + 32);
      const img = images?.get(p.src);
      const f = img ? fitBox(img.width, img.height, boxW, boxH) : { w: 0, h: 0 };
      ctx.globalAlpha = fadeIn;
      if (img) { ctx.drawImage(img, x, y, f.w, f.h); ctx.strokeStyle = color; ctx.lineWidth = 5; ctx.strokeRect(x, y, f.w, f.h); }
      ctx.fillStyle = color; ctx.font = `700 22px ${fonts.display}`; ctx.fillText(label, x, y + f.h + 8);
      ctx.globalAlpha = 1;
      text(p.text, x, y + f.h + 36, 20, C.muted, 400, boxW, 2, fadeIn);
    });
  } else if (v.kind === 'flow') {
    y = text(v.heading, 64, y, 40, C.ink, 700, W - 128, 1, fadeIn) + 20;
    v.steps.slice(0, 7).forEach((st, n) => {
      const a = itemAlpha(n, into);
      text(`${n + 1}.`, 72, y, 30, C.bar, 700, 48, 1, a);
      y = text(st.label, 124, y, 30, C.ink, 400, W - 200, 2, a) + 12;
    });
  } else if (v.kind === 'dodont') {
    y = text(v.heading, 64, y, 40, C.ink, 700, W - 128, 1, fadeIn) + 16;
    v.pairs.slice(0, 3).forEach((p, n) => {
      const a = itemAlpha(n, into);
      y = text(`Do: ${p.do}`, 72, y, 28, C.ok, 600, W - 144, 2, a) + 6;
      y = text(`Do not: ${p.dont}`, 72, y, 28, C.warn, 600, W - 144, 2, a) + 18;
    });
  } else if (v.kind === 'icons') {
    y = text(v.heading, 64, y, 40, C.ink, 700, W - 128, 1, fadeIn) + 20;
    v.items.slice(0, 6).forEach((it, n) => {
      const a = itemAlpha(n, into);
      text('•', 72, y, 30, C.bar, 700, 48, 1, a);
      y = text(it.text, 124, y, 30, C.ink, 400, W - 200, 2, a) + 14;
    });
  } else if (v.kind === 'chat') {
    v.lines.slice(0, 5).forEach((l, n) => {
      const a = itemAlpha(n, into);
      const you = l.who === 'you';
      ctx.font = `400 26px ${fonts.text}`;
      const lines = wrap(l.text, 640, m, 3);
      const bw = Math.min(700, Math.max(...lines.map(m)) + 48), bh = lines.length * 33 + 54;
      const x = you ? W - 64 - bw : 64;
      ctx.globalAlpha = a; card(x, y, bw, bh, you ? C.you : C.them);
      ctx.fillStyle = you ? C.ink : C.muted; ctx.font = `600 18px ${fonts.text}`; ctx.fillText(you ? 'You' : l.who.charAt(0).toUpperCase() + l.who.slice(1), x + 24, y + 12);
      ctx.fillStyle = C.ink; ctx.font = `400 26px ${fonts.text}`; lines.forEach((s, k) => ctx.fillText(s, x + 24, y + 40 + k * 33));
      ctx.globalAlpha = 1;
      y += bh + 14;
    });
  }
  // the captions: the scene's words, on a band at the bottom
  ctx.fillStyle = BRAND.band; ctx.fillRect(0, H - 128, W, 120);
  text(words(scene), 64, H - 112, 26, C.ink, 400, W - 128, 3);
  ctx.fillStyle = BRAND.track; ctx.fillRect(0, H - 8, W, 8);
  ctx.fillStyle = BRAND.red; ctx.fillRect(0, H - 8, W * Math.min(1, time / Math.max(0.1, tl.total)), 8);
}

/** r50 hotfix 2 (REQ-154): a lesson video counts as watched when it reached its end and most of it was played (the
 *  played ranges, in seconds); seeking to the end does not count. */
export function playedEnough(ranges: ReadonlyArray<readonly [number, number]>, duration: number, share = 0.8): boolean {
  if (!(duration > 0)) return false;
  const seen = ranges.reduce((s, [a, b]) => s + Math.max(0, b - a), 0);
  return seen >= share * duration;
}
