import { useApp } from '@/app-state';

// REQ-842: a portal button in the app runs the website button's own server action (portal.act, src/server/mobile/portal).
export type ActKind = 'ops' | 'admin' | 'save' | 'preview' | 'opsread' | 'fn';
export type ActResult<T = unknown> = { ok: true; data: T } | { ok: false; code: string; message: string; fieldErrors?: Record<string, string> };

/** kind ops: opsAct(action, p); admin: adminAct; save: adminSaveRow(action = table, p = values, key, extra); preview: adminPreview;
 *  opsread: opsRead; fn: a named action in web/src/server/mobile/portal/fns*.ts. */
export function usePortalAct() {
  const { api } = useApp();
  return async <T = unknown>(kind: ActKind, action: string, p: Record<string, unknown> = {}, o: { key?: string; extra?: Record<string, unknown> } = {}): Promise<ActResult<T>> =>
    (await api.call('portal.act', { body: { kind, action, p, key: o.key, extra: o.extra } })) as ActResult<T>;
}
