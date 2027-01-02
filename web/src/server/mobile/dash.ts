import 'server-only';
import type { DashReadAnswer } from '@/features/mobile-api/renter-views';
import { fail, ok } from './reply';

// A photo of the dashboard sent by the app as a form (field file), read by the website's own reader (/api/handover/dash-read):
// the renter of the booking, or the holder of its return link. The database decides who may ask.
export async function dashRead(req: Request, who: { booking: string } | { token: string }) {
  const file = (await req.formData()).get('file');
  if (!(file instanceof Blob) || file.size === 0) return fail('invalid', 'Choose the photo.');
  const { POST } = await import('@/app/api/handover/dash-read/route');
  const image = `data:${file.type === 'image/png' ? 'image/png' : 'image/jpeg'};base64,${Buffer.from(await file.arrayBuffer()).toString('base64')}`;
  const r = (await (await POST(new Request(req.url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ...who, image }) }))).json()) as Partial<DashReadAnswer> & { ok: boolean; message?: string };
  return r.ok ? ok<DashReadAnswer>({ odometer_km: r.odometer_km ?? null, fuel_eighths: r.fuel_eighths ?? null, model: r.model ?? null }) : fail('not_read', r.message ?? 'The photo could not be read.');
}
