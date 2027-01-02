import 'server-only';
import { coverFit, scaleDown } from '@/integrations/photos/local';
import { alphaOf, compose, stroke, studioPlan, type Brush } from '@/features/listing/cutout-edit';
import { boxesForSave, decidePlate } from '@/features/listing/plate-auto';
import type { NBox } from '@/features/listing/plate-cover';
import { blurPlates } from '@/features/listing/r45';
import { decodeImage, encodeJpeg } from '@/features/listing/showroom';
import { SHOWROOM_FIT, encodePng, type Rgba } from '@/features/listing/subject-frame';
import { findPlates } from '@/server/plates';
import { Refused, formOf } from './portal/form';

// REQ-844: the plate editor and the cut-out editor of a listing photo in the app. A browser draws the pixels on a canvas; the
// app sends only what the person drew (boxes, brush strokes, the move and size) and the pixels are made here with the same
// pure code. Each file is read and saved through the website's own routes (/api/listing/plate, /api/listing/cutout), as the
// signed-in person: those check the right on every call, so nothing here opens a photo by itself.
type Answer = { ok: boolean; message?: string } & Record<string, unknown>;
const json = async (r: Response): Promise<Answer> => (await r.json().catch(() => ({ ok: false, message: 'The server did not answer.' }))) as Answer;
const uuid = (v: unknown) => { const s = String(v ?? ''); if (!/^[0-9a-f-]{36}$/.test(s)) throw new Refused('Unknown photo.'); return s; };
const num = (v: unknown, d = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : d);

async function read(route: 'plate' | 'cutout', photo: string, part?: string): Promise<Response> {
  const { GET } = route === 'plate' ? await import('@/app/api/listing/plate/route') : await import('@/app/api/listing/cutout/route');
  return GET(new Request(`https://app.local/api/listing/${route}?photo=${photo}${part ? `&part=${part}` : ''}`));
}
async function send(route: 'plate' | 'cutout', body: FormData): Promise<Answer> {
  const { POST } = route === 'plate' ? await import('@/app/api/listing/plate/route') : await import('@/app/api/listing/cutout/route');
  return json(await POST(new Request(`https://app.local/api/listing/${route}`, { method: 'POST', body })));
}
/** The bytes of a route's file, or its refusal in its own words. */
async function bytes(r: Response): Promise<Uint8Array> {
  if (r.ok) return new Uint8Array(await r.arrayBuffer());
  const t = await r.text();
  let said = t;
  try { said = (JSON.parse(t) as { message?: string }).message ?? t; } catch { /* plain words already */ }
  throw new Refused(said || 'The photo could not be read.');
}
async function picture(r: Response): Promise<Rgba> {
  const img = await decodeImage(await bytes(r)).catch(() => null);
  if (!img) throw new Refused('The photo could not be read.');
  return img;
}

const boxesOf = (v: unknown): NBox[] => boxesForSave((Array.isArray(v) ? v : []).slice(0, 12).map((b: Partial<NBox>) => ({ x: num(b?.x), y: num(b?.y), w: num(b?.w), h: num(b?.h) })).filter((b) => b.w > 0 && b.h > 0));

/** The boxes our own plate finder (REQ-1393) sees on the photo as it is now. */
export async function plateSuggest(p: Record<string, unknown>) {
  const found = await findPlates(await bytes(await read('plate', uuid(p.photo))));
  if (!found) return { ok: false, message: 'The plate finder did not answer.' };
  return { ok: true, data: { boxes: boxesForSave(decidePlate(found.plates).boxes) } };
}
/** Each box blurred so no character can be read, the smaller sizes the photo had made again, and saved as the website saves it. */
export async function plateCover(p: Record<string, unknown>) {
  const photo = uuid(p.photo), boxes = boxesOf(p.boxes);
  if (!boxes.length) throw new Refused('Draw a box over the plate first');
  const img = scaleDown(await picture(await read('plate', photo)), 3000, 3000);
  blurPlates(img, boxes, { cap: false });
  const jpeg = (i: Rgba, q: number) => new File([encodeJpeg(i, q) as BlobPart], 'covered.jpg', { type: 'image/jpeg' });
  const widths = [...new Set((Array.isArray(p.widths) ? p.widths : []).map((w) => num(w)))].filter((w) => w >= 10 && w < img.width).sort((a, b) => b - a).slice(0, 6);
  return send('plate', formOf({ photo, style: 'blur', boxes, width: img.width, height: img.height, file: jpeg(img, 90),
    ...Object.fromEntries(widths.map((w) => [`variant:${Math.round(w)}`, jpeg(scaleDown(img, w), 86)])) }));
}

/** One brush stroke: its points as fractions of the cut-out, its radius as a fraction of the cut-out's width. */
interface Drawn { mode: Brush; r: number; pts: Array<[number, number]> }
/** The car after the strokes, in order, on the cut-out as last edited (or the automatic one, after Reset). */
async function edited(p: Record<string, unknown>): Promise<Rgba> {
  const photo = uuid(p.photo);
  const [orig, cut] = await Promise.all([picture(await read('cutout', photo, 'original')), picture(await read('cutout', photo, p.auto ? 'automask' : 'mask'))]);
  const W = cut.width, H = cut.height, mask = alphaOf(cut);
  let points = 0;
  for (const s of (Array.isArray(p.strokes) ? p.strokes : []) as Drawn[]) {
    const pts = Array.isArray(s?.pts) ? s.pts : [];
    if ((points += pts.length) > 20_000) throw new Refused('There are too many brush strokes. Save, then go on.');
    const r = Math.min(0.25, Math.max(0.001, num(s.r))) * W, mode: Brush = s.mode === 'restore' ? 'restore' : 'erase';
    pts.forEach((to, i) => { const a = pts[i - 1] ?? to; stroke(mask, W, H, num(a[0]) * W, num(a[1]) * H, num(to[0]) * W, num(to[1]) * H, r, mode); });
  }
  const o = orig.width === W && orig.height === H ? orig : coverFit(orig, W, H);
  return { width: W, height: H, data: compose(o.data, mask, W, H) };
}
export async function cutoutInfo(p: Record<string, unknown>) { return json(await read('cutout', uuid(p.photo), 'info')); }
export async function cutoutMask(p: Record<string, unknown>) { return send('cutout', formOf({ photo: uuid(p.photo), action: 'mask' })); }
/** One file of the editor (the photo as taken, the cut-out, the automatic cut-out, the studio), at most 1400 wide. */
export async function cutoutPart(p: Record<string, unknown>) {
  const part = ['original', 'mask', 'automask', 'backdrop'].find((x) => x === p.part);
  if (!part) throw new Refused('Unknown photo.');
  const img = scaleDown(await picture(await read('cutout', uuid(p.photo), part)), 1400, 1400);
  const clear = part === 'mask' || part === 'automask';
  return { ok: true, data: { uri: `data:image/${clear ? 'png' : 'jpeg'};base64,${Buffer.from(clear ? await encodePng(img) : encodeJpeg(img, 82)).toString('base64')}`, width: img.width, height: img.height } };
}
/** The car as it stands on the studio (the worker's own framing), for the move and size view. */
export async function cutoutStudio(p: Record<string, unknown>) {
  const plan = studioPlan(await edited(p), null, 1800, 1200, p.scene === 'showroom' ? SHOWROOM_FIT : undefined);
  if (!plan) throw new Refused('No car is left in the cut-out. Restore it, or Reset.');
  const png = await encodePng(scaleDown(plan.framed, 1400, 1400));
  return { ok: true, data: { uri: `data:image/png;base64,${Buffer.from(png).toString('base64')}`, place: plan.base } };
}
export async function cutoutSave(p: Record<string, unknown>) {
  const car = await edited(p), a = (p.adjust ?? {}) as { dx?: number; dy?: number; scale?: number };
  if (!studioPlan(car, null)) throw new Refused('No car is left in the cut-out. Restore it, or Reset.');
  return send('cutout', formOf({ photo: uuid(p.photo), action: 'save', file: new File([await encodePng(car) as BlobPart], 'cutout.png', { type: 'image/png' }),
    dx: num(a.dx).toFixed(4), dy: num(a.dy).toFixed(4), scale: num(a.scale, 1).toFixed(4) }));
}
