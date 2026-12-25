// Draws the website's social picture and short video with Skia: web/src/features/social/video.ts (drawFrame) and image.ts
// (drawSocialImage). The maths (kenBurns, slideAt, wrap, coverCrop, sizes, FPS, BITRATE, MAX_BYTES) is the website's own file.
import { Skia, ImageFormat as SkiaFormat, TileMode, matchFont, type SkCanvas, type SkFont, type SkImage, type SkPaint } from '@shopify/react-native-skia';
import { File, Paths } from 'expo-file-system';
import { Platform } from 'react-native';
import { FPS, VIDEO_H, VIDEO_W, kenBurns, slideAt, wrap, type VideoKit } from '../../../../../../web/src/features/social/video.ts';
import { IMAGE_SIZES, coverCrop, type ImageFormat, type ImageKit } from '../../../../../../web/src/features/social/image.ts';

type Op = { k: 'rect'; x: number; y: number; w: number; h: number; paint: SkPaint } | { k: 'text'; s: string; x: number; y: number; paint: SkPaint; font: SkFont };
export type Layer = { i: number; sx: number; sy: number; sw: number; sh: number; a: number };

const fill = (c: string) => { const p = Skia.Paint(); p.setColor(Skia.Color(c)); return p; };
const gradient = (y0: number, y1: number, c0: string, c1: string) => {
  const p = Skia.Paint();
  p.setShader(Skia.Shader.MakeLinearGradient({ x: 0, y: y0 }, { x: 0, y: y1 }, [Skia.Color(c0), Skia.Color(c1)], null, TileMode.Clamp));
  return p;
};
const face = Platform.select({ ios: 'Helvetica Neue', default: 'sans-serif' });
export const font = (weight: '600' | '700' | '800', size: number) => matchFont({ fontFamily: face, fontSize: size, fontWeight: weight });
const centred = (f: SkFont, w: number, s: string) => w / 2 - f.getTextWidth(s) / 2;

/** The words and bands over the photo of one frame: the website's drawFrame, after its photos. */
function videoOps(kit: VideoKit): Op[] {
  const W = VIDEO_W, H = VIDEO_H;
  const white = fill('#FFFFFF');
  const brand = font('800', 46), nameF = font('700', 52), ctaF = font('600', 36);
  const ops: Op[] = [
    { k: 'rect', x: 0, y: 0, w: W, h: 220, paint: gradient(0, 220, 'rgba(0,0,0,0.65)', 'rgba(0,0,0,0)') },
    { k: 'rect', x: 0, y: H - 460, w: W, h: 460, paint: gradient(H - 460, H, 'rgba(0,0,0,0)', 'rgba(0,0,0,0.85)') },
    { k: 'text', s: kit.brand, x: centred(brand, W, kit.brand), y: 110, paint: white, font: brand },
    { k: 'rect', x: W / 2 - 40, y: 132, w: 80, h: 6, paint: fill('#E10600') }
  ];
  const nameLines = wrap(kit.name, W - 96, (x) => nameF.getTextWidth(x));
  let y = H - 250 - (nameLines.length - 1) * 60;
  for (const l of nameLines) { ops.push({ k: 'text', s: l, x: centred(nameF, W, l), y, paint: white, font: nameF }); y += 60; }
  for (const l of wrap(kit.cta, W - 96, (x) => ctaF.getTextWidth(x))) { ops.push({ k: 'text', s: l, x: centred(ctaF, W, l), y: y + 30, paint: white, font: ctaF }); y += 46; }
  return ops;
}

/** The words and bands of a social picture: the website's drawSocialImage, after its photo. */
function pictureOps(kit: ImageKit, fmt: ImageFormat): Op[] {
  const { w, h } = IMAGE_SIZES[fmt];
  const white = fill('#FFFFFF');
  const brand = font('800', 64), nameF = font('700', 72), ctaF = font('600', 46);
  const bh = fmt === 'story' ? 700 : 560;
  const name = kit.name.length > 28 ? `${kit.name.slice(0, 27)}…` : kit.name;
  const ops: Op[] = [
    { k: 'rect', x: 0, y: 0, w, h: 260, paint: gradient(0, 260, 'rgba(0,0,0,0.65)', 'rgba(0,0,0,0)') },
    { k: 'rect', x: 0, y: h - bh, w, h: bh, paint: gradient(h - bh, h, 'rgba(0,0,0,0)', 'rgba(0,0,0,0.88)') },
    { k: 'text', s: kit.brand, x: centred(brand, w, kit.brand), y: 130, paint: white, font: brand },
    { k: 'rect', x: w / 2 - 60, y: 160, w: 120, h: 8, paint: fill('#E10600') }
  ];
  const y = h - (fmt === 'story' ? 330 : 200);
  ops.push({ k: 'text', s: name, x: centred(nameF, w, name), y, paint: white, font: nameF });
  if (kit.cta) { const c = kit.cta.length > 44 ? `${kit.cta.slice(0, 43)}…` : kit.cta; ops.push({ k: 'text', s: c, x: centred(ctaF, w, c), y: y + 78, paint: white, font: ctaF }); }
  return ops;
}

function paintOps(canvas: SkCanvas, ops: Op[]) {
  'worklet';
  for (const o of ops) {
    if (o.k === 'rect') canvas.drawRect(Skia.XYWHRect(o.x, o.y, o.w, o.h), o.paint);
    else canvas.drawText(o.s, o.x, o.y, o.paint, o.font);
  }
}

/** A photo, from its address. */
export async function loadSkImage(url: string): Promise<SkImage> {
  const data = await Skia.Data.fromURI(url);
  const img = Skia.Image.MakeImageFromEncoded(data);
  if (!img) throw new Error('A photo could not be loaded');
  return img;
}

/** The picture of one format as a JPEG file in the cache, drawn like the website's drawSocialImage. */
export function drawSocialPicture(img: SkImage, kit: ImageKit, fmt: ImageFormat): File {
  const { w, h } = IMAGE_SIZES[fmt];
  const surface = Skia.Surface.MakeOffscreen(w, h);
  if (!surface) throw new Error('This phone cannot draw the picture.');
  const canvas = surface.getCanvas();
  const c = coverCrop(img.width(), img.height(), w, h);
  canvas.drawRect(Skia.XYWHRect(0, 0, w, h), fill('#0B0B0C'));
  canvas.drawImageRect(img, Skia.XYWHRect(c.sx, c.sy, c.sw, c.sh), Skia.XYWHRect(0, 0, w, h), Skia.Paint());
  paintOps(canvas, pictureOps(kit, fmt));
  surface.flush();
  const b64 = surface.makeImageSnapshot().encodeToBase64(SkiaFormat.JPEG, 88);
  const f = new File(Paths.cache, `picture-${fmt}-${Date.now()}.jpg`);
  f.create({ overwrite: true });
  f.write(b64, { encoding: 'base64' });
  return f;
}

/** What each frame shows: the photo and its crop, the next one fading in (the website's slideAt and kenBurns). */
export function videoPlan(sizes: Array<{ w: number; h: number }>, per: number, seconds: number, fps: number): Layer[][] {
  const out: Layer[][] = [];
  for (let n = 0; n < Math.ceil(seconds * fps) + 1; n++) {
    const s = slideAt(Math.min(n / fps, seconds - 0.001), sizes.length, per);
    const a = sizes[s.index];
    const layers: Layer[] = [];
    if (a) layers.push({ i: s.index, ...kenBurns(a.w, a.h, s.t, s.index), a: 1 });
    const b = s.next === null ? undefined : sizes[s.next];
    if (b && s.next !== null) layers.push({ i: s.next, ...kenBurns(b.w, b.h, 0, s.next), a: s.mix });
    out.push(layers);
  }
  return out;
}

/** The frame drawer for exportVideoComposition: draws the plan's photos, then the words, at the website's 720 x 1280 scale. */
export function videoDrawer(images: SkImage[], plan: Layer[][], kit: VideoKit, fps: number) {
  const ops = videoOps(kit);
  const bg = fill('#0B0B0C');
  const photo = Skia.Paint();
  return ({ canvas, currentTime, width, height }: { canvas: SkCanvas; currentTime: number; width: number; height: number }) => {
    'worklet';
    const layers = plan[Math.min(plan.length - 1, Math.round(currentTime * fps))] ?? [];
    canvas.save();
    canvas.scale(width / VIDEO_W, height / VIDEO_H);
    canvas.drawRect(Skia.XYWHRect(0, 0, VIDEO_W, VIDEO_H), bg);
    for (const l of layers) {
      const img = images[l.i];
      if (!img) continue;
      photo.setAlphaf(l.a);
      canvas.drawImageRect(img, Skia.XYWHRect(l.sx, l.sy, l.sw, l.sh), Skia.XYWHRect(0, 0, VIDEO_W, VIDEO_H), photo);
    }
    paintOps(canvas, ops);
    canvas.restore();
  };
}
export { FPS };
