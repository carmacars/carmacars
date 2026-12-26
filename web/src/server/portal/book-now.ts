import 'server-only';
import { cache } from 'react';
import { rpc } from '@/lib/db/repo';
import type { InstantPath } from '@/features/booking/book-now';

/** REQ-1420: what is left before this renter's open request turns into an offer by itself (7790). null: not theirs, or the read failed. */
export const instantPath = cache(async (number: string, userId: string | null, token?: string | null, visitor?: string | null): Promise<InstantPath | null> =>
  (await rpc('server_request_instant_path', { p_number: number, p_user: userId ?? undefined, p_token: token ?? undefined, p_visitor: visitor ?? undefined }, { role: 'service_role' }).catch(() => null)) as unknown as InstantPath | null);
