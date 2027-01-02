import 'server-only';
import { rpc } from '@/lib/db/repo';
import { inTurn, once } from '@/features/uploads/once';

// REQ-1370: the keys of saves and uploads already done, each person's own (handover_saves, migration 7634).
const SR = { role: 'service_role' as const, skipViewAs: true };
export const savesOf = (user: string) => ({
  seen: async (key: string) => (await rpc('server_save_seen' as never, { p_user: user, p_key: key } as never, SR)) as unknown as { result: unknown } | null,
  record: async (key: string, result: unknown) => { await rpc('server_save_record' as never, { p_user: user, p_key: key, p_result: result ?? {} } as never, SR); }
});
/** Runs it, unless this person's same key already went through: then the answer of that time. */
export const onceFor = <T extends { ok: boolean }>(user: string, key: unknown, run: () => Promise<T>): Promise<T> => once(savesOf(user), key, run);
/** One try of the same key at a time (the caller keeps the answer itself). */
export const inTurnFor = <T extends { ok: boolean }>(user: string, key: unknown, run: () => Promise<T>): Promise<T> => inTurn(savesOf(user), key, run);
