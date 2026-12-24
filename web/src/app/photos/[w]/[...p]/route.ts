import { photoCopy } from '@/server/photo-copy';
import { parsePhoto } from '@/lib/photo-fit';

// REQ-1333: /photos/<width>/<stored photo>/<what it shows>.webp, the public address of every stored photo (src/lib/photo-fit.ts)
export const dynamic = 'force-dynamic';
export const GET = (_req: Request, { params }: { params: Promise<{ w: string; p: string[] }> }) => photoCopy(params, parsePhoto);
