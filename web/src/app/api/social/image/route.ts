import { NextResponse } from 'next/server';
import { revalidatePath } from 'next/cache';
import { currentUser } from '@/server/portal/data';
import { door, sessionAal } from '@/server/door';
import { storage } from '@/integrations/storage';
import { IMAGE_MAX_BYTES } from '@/features/social/image';
import { foreignOrigin } from '@/lib/security/same-origin';

// Social rethink (5780, REQ-615): a social picture of a car. GET ?vehicle=&image=<id>: the saved picture (&download=1 as a
// download). POST (form: vehicle, format feed|story, file): the finished JPEG into the public bucket under the car's social
// folder, recorded by the database (who may: app.marketing_may). Never cached by a shared cache.
export const dynamic = 'force-dynamic';
type Kit = { images: Array<{ id: string; path: string }> };
const UUID = /^[0-9a-f-]{36}$/;

async function kit(vehicle: string) {
  const user = await currentUser();
  if (!user) return { error: new NextResponse('Sign in first.', { status: 401 }) } as const;
  const aal = await sessionAal();
  try { return { user, aal, k: await door<Kit>(user.id, 'ops_read', 'social_video_kit', { vehicle }, aal) } as const; }
  catch { return { error: new NextResponse('Not permitted.', { status: 403 }) } as const; }
}

export async function GET(req: Request) {
  const q = new URL(req.url).searchParams;
  const vehicle = q.get('vehicle') ?? '';
  const image = q.get('image') ?? '';
  if (!UUID.test(vehicle) || !UUID.test(image)) return new NextResponse('Unknown picture.', { status: 400 });
  const r = await kit(vehicle);
  if ('error' in r) return r.error;
  const path = r.k.images.find((i) => i.id === image)?.path;
  if (!path) return new NextResponse('Not found.', { status: 404 });
  const st = await storage();
  const body = await st.get('vehicle-public', path).catch(() => null);
  if (!body) return new NextResponse('The file could not be read.', { status: 404 });
  const headers: Record<string, string> = { 'content-type': path.endsWith('.png') ? 'image/png' : 'image/jpeg', 'cache-control': 'private, no-store', 'x-content-type-options': 'nosniff' };
  if (q.get('download')) headers['content-disposition'] = `attachment; filename="carmacars-${vehicle.slice(0, 8)}-${image.slice(0, 8)}.${path.split('.').pop()}"`;
  return new NextResponse(body as unknown as BodyInit, { headers });
}

export async function POST(req: Request) {
  if (foreignOrigin(req.headers.get('origin'), req.headers.get('host'), req.headers.get('sec-fetch-site'))) return NextResponse.json({ ok: false, message: 'Not permitted.' }, { status: 403 });
  const form = await req.formData().catch(() => null);
  const vehicle = String(form?.get('vehicle') ?? '');
  const format = String(form?.get('format') ?? '');
  const file = form?.get('file');
  if (!UUID.test(vehicle) || !(format === 'feed' || format === 'story') || !(file instanceof File)) return NextResponse.json({ ok: false, message: 'The picture is missing.' }, { status: 400 });
  if (file.size === 0 || file.size > IMAGE_MAX_BYTES) return NextResponse.json({ ok: false, message: 'The picture must be under 8 MB.' }, { status: 413 });
  const r = await kit(vehicle);
  if ('error' in r) return NextResponse.json({ ok: false, message: 'Not permitted.' }, { status: 403 });
  const bytes = new Uint8Array(await file.arrayBuffer());
  const jpg = bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  const png = bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47;
  if (!jpg && !png) return NextResponse.json({ ok: false, message: 'The file is not a JPEG or PNG picture.' }, { status: 415 });
  const key = `vehicles/${vehicle}/social/img-${crypto.randomUUID()}.${jpg ? 'jpg' : 'png'}`;
  const st = await storage();
  await st.put('vehicle-public', key, bytes, jpg ? 'image/jpeg' : 'image/png');
  try {
    const data = await door<Record<string, unknown>>(r.user.id, 'ops_do', 'social_image_save', { vehicle, path: key, format, bytes: bytes.length }, r.aal);
    revalidatePath('/admin/marketing/social');
    return NextResponse.json({ ok: true, data });
  } catch (e) {
    await st.remove('vehicle-public', key).catch(() => undefined);
    return NextResponse.json({ ok: false, message: e instanceof Error ? e.message.replace(/^.*?ERROR:\s*/, '') : 'Not saved.' }, { status: 400 });
  }
}
