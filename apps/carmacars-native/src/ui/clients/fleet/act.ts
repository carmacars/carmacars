// The fleet counterparts' portal button. The website's server actions answer { ok, data } or { ok: false, message }; the
// app's envelope (web/src/features/mobile-api/respond.ts answerOf) strips that to its data, so the counterparts would read
// "ok" of the data. This puts the answer back as the action gave it: r.data is { ok: true, data } for a named step.
import { useAct as useBase } from '../act';
import type { ActKind, ActResult } from '@/api/portal';

export function useAct() {
  const act = useBase();
  return async <T = unknown>(kind: ActKind, action: string, p: Record<string, unknown> = {}, o: { key?: string; extra?: Record<string, unknown> } = {}): Promise<ActResult<T>> => {
    const r = await act<unknown>(kind, action, p, o);
    return (r.ok && kind === 'fn' ? { ok: true, data: { ok: true, data: r.data } } : r) as ActResult<T>;
  };
}
