import 'server-only';
import { cookies } from 'next/headers';
import { rpc } from '@/lib/db/repo';
import { KIOSK_COOKIE } from '@/lib/edge/portal-gate';
import { readToken, signToken } from '@/server/links';
import type { InPersonBoard } from '@/features/kiosk/board';

// Customer tablet mode (REQ-574, REQ-1306). A staff member starts it on a device: the device is signed out and keeps this
// signed cookie, which opens nothing. It says two things only: the device shows the customer's request form and nothing
// else (lib/edge/portal-gate.ts), and a request sent from it was made in the shop. The app sends the same token itself.
export const KIOSK_TTL_S = 30 * 86400;
export interface KioskPass { by: string; device: string; [k: string]: unknown }

export const newKioskPass = (by: string) => signToken('kiosk', { by, device: crypto.randomUUID() }, KIOSK_TTL_S);
export const readKioskPass = (token: string | null | undefined) => readToken<KioskPass>('kiosk', token);

/** This browser's customer tablet pass, or null. */
export async function kioskPass(): Promise<KioskPass | null> {
  try { return await readKioskPass((await cookies()).get(KIOSK_COOKIE)?.value); } catch { return null; }
}

/** What the In person page shows: the tablet's requests and the ones started and not sent, of the last 24 hours (7457). */
export async function inPersonBoard(userId: string): Promise<InPersonBoard> {
  return (await rpc('server_in_person_board' as never, { p_by: userId } as never, { role: 'service_role' })) as unknown as InPersonBoard;
}
