import { useApp } from '@/app-state';
import { usePortalAct, type ActKind, type ActResult } from '@/api/portal';

// REQ-844 slice 5: a portal button, as usePortalAct, except that a named step whose values are too large for portal.act
// (a photo, a PDF, a clip sent as { name, type, b64 }) goes as a form to portal.upload (web/src/server/mobile/portal/upload.ts).
const MAX_JSON = 55_000;

export function useAct() {
  const act = usePortalAct();
  const { api } = useApp();
  return async <T = unknown>(kind: ActKind, action: string, p: Record<string, unknown> = {}, o: { key?: string; extra?: Record<string, unknown> } = {}): Promise<ActResult<T>> => {
    const json = JSON.stringify(p);
    if (kind !== 'fn' || json.length <= MAX_JSON) return act<T>(kind, action, p, o);
    return (await api.form('portal.upload', () => { const f = new FormData(); f.append('action', action); f.append('p', json); return f; })) as unknown as ActResult<T>;
  };
}
