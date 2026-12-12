import { useApp, useLoad } from '@/app-state';
import type { SNode } from '@/shared';

// REQ-844, REQ-1039: the staff rail's townhall line ("Townhall Wed 6:30 p.m.") for the native More list. The rest of the
// website's rail is native in the app (hubs are tabs, tools are Help rows), so only this one fact is read from it.
const text = (n: SNode): string => (n.t === 'text' ? n.v : 'kids' in n ? (n.kids ?? []).map(text).join('') : '');
function find(ns: SNode[], id: string): SNode | null {
  for (const n of ns) {
    if (n.t === 'el' && n.a?.['data-testid'] === id) return n;
    const got = n.t !== 'text' && 'kids' in n && n.kids ? find(n.kids, id) : null;
    if (got) return got;
  }
  return null;
}
/** "Wed 6:30 p.m.", or null while loading or when there is no townhall. */
export function useStaffMenu(home: string): string | null {
  const { api } = useApp();
  const doc = useLoad(`screen:${home}`, () => api.call('screen', { query: { path: home } }));
  const n = find(doc.data?.menu ?? [], 'townhall-link');
  const first = n && n.t === 'el' ? n.kids[0] : null;
  const w = first ? text(first).replace(/^\s*Townhall\s*/i, '').trim() : '';
  return w || null;
}
