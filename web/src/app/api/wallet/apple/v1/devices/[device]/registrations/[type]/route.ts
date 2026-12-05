import { NextResponse } from 'next/server';
import { rpc } from '@/lib/db/repo';
import { env } from '@/lib/env';
import { walletReady } from '@/server/wallet';

// Apple's pass web service (queue 240), "which cards on this phone changed since my last tag?". The phone sends no
// token here (only the pass calls carry one), so the answer holds nothing but serial numbers and a tag.
export const dynamic = 'force-dynamic';
export async function GET(req: Request, { params }: { params: Promise<{ device: string; type: string }> }) {
  const { device, type } = await params;
  if (!walletReady() || type !== env().WALLET_PASS_TYPE_ID) return new NextResponse('Not found', { status: 404 });
  const since = Number(new URL(req.url).searchParams.get('passesUpdatedSince') ?? 0);
  const r = (await rpc('server_wallet_serials', { p_device: device.slice(0, 80), p_type: type, p_since: Number.isFinite(since) ? Math.floor(since) : 0 }, { role: 'service_role' })) as { serialNumbers: string[]; lastUpdated: string } | null;
  if (!r) return new NextResponse(null, { status: 204 });
  return NextResponse.json(r, { headers: { 'cache-control': 'no-store' } });
}
