import { useLayoutEffect, useState } from 'react';
import { useRoute } from 'expo-router';
import { headOf, setHead } from '@/ui/head';
import { useApp } from '@/app-state';
import { Messenger } from '@/ui/clients/msg/Messenger';
import { SYSTEM_BAR } from '@/ui/system-bar';
import { PullActions } from '@/ui/screen/pull-actions';
import { PULL_LISTS } from '../../../../web/src/features/pull-refresh/lists.ts';

// REQ-982 (the co-owner doc 2 edit 30): the Messages tab. Staff and Admins: every conversation that is theirs (it replaced the
// Inbox of REQ-698); an owner: their conversation with CarmaCars; a renter: one conversation a booking. The same screen
// as the website's Messages page (src/ui/clients/msg/Messenger.tsx). REQ-845: the shared pull-down: pull to refresh, and
// for staff a search and the website's tray (lists.ts: New message), each starting the list again with it.
export default function MessagesTab() {
  const { me, open } = useApp();
  const r = me?.roles;
  const side = r && (r.admin || r.va || r.field) ? 'staff' : r?.owner ? 'owner' : 'renter';
  const base = r?.admin ? '/admin' : side === 'staff' ? '/staff' : side === 'owner' ? '/owner' : '/account';
  const pull = side === 'staff' ? PULL_LISTS[`${base}/messages`] : undefined;
  const [run, setRun] = useState({ n: 0, q: '', isNew: false });
  const [q, setQ] = useState('');
  const again = (next: { q?: string; isNew?: boolean }) => setRun((x) => ({ n: x.n + 1, q: next.q ?? x.q, isNew: !!next.isNew }));
  const head = headOf(useRoute().key);
  useLayoutEffect(() => { setHead(head, { path: `${base}/messages` }); }, [head, base]);
  return (
    <PullActions testID="messages" grouped onRefresh={() => again({})}
      search={pull?.search && !SYSTEM_BAR ? { value: q, onChange: setQ, placeholder: pull.search.placeholder, onSubmit: () => again({ q: q.trim() }) } : undefined}
      actions={(pull?.actions ?? []).filter((a) => a.key === 'new').map((a) => ({ key: a.key, label: a.label, glyph: a.glyph, onPress: () => again({ isNew: true }) }))}>
      <Messenger key={`${side}.${run.n}`} /* the person is known a moment after a cold start: their own side starts afresh */ p={{ side, base, field: !!r && !r.admin && !r.va && !!r.field, initialQ: run.q, initialNew: run.isNew }}
        ctx={{ open, reload: () => undefined, path: `${base}/messages` }} />
    </PullActions>
  );
}
