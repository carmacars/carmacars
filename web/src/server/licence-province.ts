import 'server-only';
import { env } from '@/lib/env';
import { rpc } from '@/lib/db/repo';
import { askVerifik, type FetchLike } from '@/integrations/verifik';

// REQ-1527 (8028): the licences due for a check with their province. The database says which and writes the ask down first
// (public.server_licence_province_claim), so none is paid for twice; the answer goes back to it and it decides what follows.
const SR = { role: 'service_role' as const };

/** One run, from the five-minute tick: at most five licences, one after another. Without the key nobody is asked. */
export async function runLicenceProvince(): Promise<Record<string, number | boolean>> {
  const token = env().VERIFIK_TOKEN;
  if (!token) return { on: false };
  const out: Record<string, number | boolean> = { on: true };
  for (let n = 0; n < 5; n++) {
    const [a] = ((await rpc('server_licence_province_claim' as never, { p_source: 'Verifik', p_limit: 1 } as never, SR)) ?? []) as unknown as { ask: string; number: string; province: string }[];
    if (!a) break;
    const r = await askVerifik(token, a.province, a.number, fetch as unknown as FetchLike);
    await rpc('server_licence_province_answer' as never, { p: { ask: a.ask, ...r } } as never, SR);
    out[r.result] = Number(out[r.result] ?? 0) + 1;
    if (r.result === 'failed') break;   // the next would fail too; the next tick tries another
  }
  return out;
}
