import { NextResponse } from 'next/server';
import { currentUser } from '@/server/portal/data';
import { door, sessionAal } from '@/server/door';
import { storage } from '@/integrations/storage';
import { foreignOrigin } from '@/lib/security/same-origin';
import { decodeImage, encodeJpeg } from '@/features/listing/showroom';
import { scaleDown } from '@/integrations/photos/local';
import { cleanAdjust, platesInFrame, recomposePlain, recomposeStudio } from '@/features/listing/recompose';
import { coverName } from '@/features/car/studio';
import { COVER_SHOT, r48CoverRoomPath } from '@/features/listing/r48';
import type { FBox } from '@/features/listing/studio-gate';
import type { Adjust } from '@/features/listing/subject-frame';

// REQ-251, REQ-445 (migration 5811): a listing photo drawn again on our server, no image service and no paid call.
// Body: { photo, adjust?: {dx, dy, scale}, enhance_off?: boolean }. Who edits listing photos (an Admin, Fleet, customer
// service) is checked by the database (app.photo_recompose_get). A studio view or extra is drawn from its keyed car (moved
// and sized as asked); any other photo the image model made from its plain file. A photo made before these files were kept
// switches its touch-up the old way (made again by the worker); it cannot be moved until it is made again.
export const dynamic = 'force-dynamic';
const WIDTHS = [480, 800, 1200] as const;

type Got = { photo: string; vehicle_id: string; shot: string; file_base: string; key: string | null; plain: string | null; key_plates: FBox[] | null;
  adjust: Adjust | null; enhance_off: boolean; enhance_setting: boolean;
  is_cover?: boolean; lettering?: { override: string | null; model: string | null; trim: string | null } };

export async function POST(req: Request) {
  if (foreignOrigin(req.headers.get('origin'), req.headers.get('host'), req.headers.get('sec-fetch-site'))) return NextResponse.json({ ok: false, message: 'Not permitted.' }, { status: 403 });
  const user = await currentUser();
  if (!user) return NextResponse.json({ ok: false, message: 'Sign in first.' }, { status: 401 });
  const aal = await sessionAal();
  const b = (await req.json().catch(() => null)) as { photo?: unknown; adjust?: Partial<Adjust> | null; enhance_off?: unknown; reset?: unknown } | null;
  const photo = typeof b?.photo === 'string' && /^[0-9a-f-]{36}$/.test(b.photo) ? b.photo : null;
  if (!photo) return NextResponse.json({ ok: false, message: 'Unknown photo.' }, { status: 400 });
  let g: Got;
  try { g = await door<Got>(user.id, 'ops_read', 'photo_recompose_get', { photo }, aal); }
  catch (e) { return NextResponse.json({ ok: false, message: e instanceof Error ? e.message.replace(/^.*?ERROR:\s*/, '') : 'Not permitted.' }, { status: 403 }); }
  const enhanceOff = typeof b?.enhance_off === 'boolean' ? b.enhance_off : g.enhance_off;
  const moving = b?.adjust !== undefined || b?.reset === true;
  const adjust = b?.reset === true ? null : b?.adjust !== undefined ? cleanAdjust(b.adjust) : g.adjust;
  // made before the kept files: only the touch-up switch, the old way (the worker makes the photo again)
  if (!g.key && !g.plain) {
    if (moving) return NextResponse.json({ ok: false, message: 'This photo was made before it could be moved here. Press Make again on its view first.' }, { status: 409 });
    try { await door(user.id, 'ops_do', 'photo_enhance_set', { photo, off: enhanceOff }, aal); return NextResponse.json({ ok: true, queued: true }); }
    catch (e) { return NextResponse.json({ ok: false, message: e instanceof Error ? e.message.replace(/^.*?ERROR:\s*/, '') : 'The photo was not changed.' }, { status: 422 }); }
  }
  if (moving && !g.key) return NextResponse.json({ ok: false, message: 'Only a studio view or a photo cut out on the studio can be moved.' }, { status: 409 });
  const s = await storage();
  const bytes = await s.get('vehicle-originals', (g.key ?? g.plain)!).catch(() => null);
  const src = bytes ? await decodeImage(bytes).catch(() => null) : null;
  if (!src) return NextResponse.json({ ok: false, message: 'The kept file of this photo could not be read. Press Make again on its view.' }, { status: 409 });
  const enhance = g.enhance_setting && !enhanceOff;
  let img, values, car: FBox | null = null, named: string | null = null, background: string | null = null;
  if (g.key) {
    // REQ-446: the cover keeps its model's name, and its own room (the cards' plate) is drawn again with it
    const word = g.is_cover && g.shot === COVER_SHOT && g.lettering ? coverName(g.lettering) : null;
    const c = recomposeStudio(src, g.shot, { adjust, enhance, model: word || null });
    if (!c) return NextResponse.json({ ok: false, message: 'The car could not be placed. Try a smaller move.' }, { status: 422 });
    img = c.img; values = c.values; car = c.car;
    if (word) { named = word; background = r48CoverRoomPath(g.vehicle_id); await s.put('vehicle-public', background, encodeJpeg(c.backdrop, 88), 'image/jpeg'); }
  } else ({ img, values } = recomposePlain(src, { enhance }));
  const tag = crypto.randomUUID().replace(/-/g, '').slice(0, 6);
  const path = `vehicles/${g.vehicle_id}/${g.file_base}-rc${tag}.jpg`;
  await s.put('vehicle-public', path, encodeJpeg(img, 88), 'image/jpeg');
  const variants: Array<{ width: number; format: string; path: string }> = [];
  for (const w of WIDTHS) {
    if (w >= img.width) continue;
    const vp = `vehicles/${g.vehicle_id}/${g.file_base}-rc${tag}-${w}.jpg`;
    await s.put('vehicle-public', vp, encodeJpeg(scaleDown(img, w), 84), 'image/jpeg');
    variants.push({ width: w, format: 'jpg', path: vp });
  }
  const r4 = (v: number) => +v.toFixed(4);
  try {
    const r = await door<{ photo: string; processed_path: string }>(user.id, 'ops_do', 'photo_recompose_save', { photo, processed_path: path, variants, width: img.width, height: img.height,
      enhance: values, enhance_off: enhanceOff, adjust, ...(named ? { named, background } : {}), ...(car ? { car: { x: r4(car.x), y: r4(car.y), w: r4(car.w), h: r4(car.h) }, plates: platesInFrame(g.key_plates ?? [], car) } : {}) }, aal);
    return NextResponse.json({ ok: true, ...r });
  } catch (e) {
    await Promise.all([path, ...variants.map((v) => v.path)].map((p) => s.remove('vehicle-public', p).catch(() => undefined)));
    return NextResponse.json({ ok: false, message: e instanceof Error ? e.message.replace(/^.*?ERROR:\s*/, '') : 'The photo was not saved.' }, { status: 422 });
  }
}
