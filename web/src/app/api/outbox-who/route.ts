import { realUser } from '@/server/portal/data';

// REQ-1370: the upload queue on a device asks whose it is now, so one person's photos never go out under another's sign-in.
export const dynamic = 'force-dynamic';

export async function GET(): Promise<Response> {
  const user = await realUser().catch(() => null);
  return Response.json({ id: user?.id ?? 'anon' }, { headers: { 'cache-control': 'no-store' } });
}
