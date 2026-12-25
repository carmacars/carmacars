import { currentPhoto } from '@/server/photo-now';
import { fileLocation } from '@/lib/http/local-redirect';
import { photoUrl } from '@/lib/photo';

// Asked by Caddy (infra/vps/web/site.caddy) when a public photo is no longer stored: on to the photo that took its place.
export const dynamic = 'force-dynamic';
const AT = 'storage/v1/object/public/vehicle-public/';
export async function GET(_req: Request, { params }: { params: Promise<{ p: string[] }> }) {
  const path = (await params).p.join('/');
  const now = path.startsWith(AT) ? await currentPhoto(path.slice(AT.length)).catch(() => null) : null;
  return now ? new Response(null, { status: 302, headers: { location: fileLocation(photoUrl(now)), 'cache-control': 'public, max-age=300' } })
    : new Response('Not found', { status: 404, headers: { 'cache-control': 'public, max-age=60' } });
}
