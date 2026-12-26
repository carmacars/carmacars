import { isSigningPage } from '@/features/signing/site-path';

export async function GET(_: Request, { params }: { params: Promise<{ path: string[] }> }): Promise<Response> {
  const page = `/${(await params).path.join('/')}`;
  return isSigningPage(page) ? new Response(null, { status: 307, headers: { location: page, 'cache-control': 'no-store', 'x-robots-tag': 'noindex' } }) : new Response('Not found', { status: 404 });
}
