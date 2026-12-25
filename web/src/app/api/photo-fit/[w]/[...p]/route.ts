import { photoCopy } from '@/server/photo-copy';
import { parseFit } from '@/lib/photo-fit';

// REQ-1059: the addresses of the copies before REQ-1333, still in pages and apps kept from before
export const dynamic = 'force-dynamic';
export const GET = (_req: Request, { params }: { params: Promise<{ w: string; p: string[] }> }) => photoCopy(params, parseFit);
