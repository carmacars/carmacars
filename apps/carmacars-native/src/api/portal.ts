import { failed, wentThrough, worked } from '@/logic/acted';
import { useCallback } from 'react';
import { useApp } from '@/app-state';
import { isSensitive } from '@/logic/lock';
import { sureItIsYou } from '@/native';

// REQ-842: a portal button in the app runs the website button's own server action (portal.act, src/server/mobile/portal).
export type ActKind = 'ops' | 'admin' | 'save' | 'preview' | 'opsread' | 'fn';
export type ActResult<T = unknown> = { ok: true; data: T } | { ok: false; code: string; message: string; fieldErrors?: Record<string, string> };

/** kind ops: opsAct(action, p); admin: adminAct; save: adminSaveRow(action = table, p = values, key, extra); preview: adminPreview;
 *  opsread: opsRead; fn: a named action in web/src/server/mobile/portal/fns*.ts. */
/** A named step whose values are too large for portal.act (a photo, a PDF, a clip sent as { name, type, b64 }) goes as a
 *  form to portal.upload (web/src/server/mobile/portal/upload.ts), so every caller gets it. */
const MAX_JSON = 55_000;
/** Asks that change nothing: a button is never told by one of these that its own work is done (REQ-1427). */
const READS = /read|list|map|people|search|recording|preview|check|find|look/i;
export function usePortalAct() {
  const { api } = useApp();
  // the same function on every render: an effect that names it ran again after each answer, and a list with the car filter
  // stopped the whole app (Dec 25)
  return useCallback(async <T = unknown>(kind: ActKind, action: string, p: Record<string, unknown> = {}, o: { key?: string; extra?: Record<string, unknown> } = {}): Promise<ActResult<T>> => {
    if (isSensitive(action, p) && !(await sureItIsYou('Confirm this money step'))) return { ok: false, code: 'cancelled', message: 'Not confirmed, so nothing was done.' };
    const say = (r: ActResult<T>) => { if (kind !== 'preview' && kind !== 'opsread' && !READS.test(action)) (wentThrough(r) ? worked : failed)(); return r; };
    const json = JSON.stringify(p);
    if (kind === 'fn' && json.length > MAX_JSON) {
      return say((await api.form('portal.upload', () => { const f = new FormData(); f.append('action', action); f.append('p', json); return f; })) as unknown as ActResult<T>);
    }
    return say((await api.call('portal.act', { body: { kind, action, p, key: o.key, extra: o.extra } })) as ActResult<T>);
  }, [api]);
}
