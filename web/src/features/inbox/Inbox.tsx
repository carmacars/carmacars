import Link from '@/components/Link';
import { Card, Table, t } from '@/features/admin/ui';
import { rpc } from '@/lib/db/repo';
import { channelWord, inboxHref, SCOPE_WORDS, type InboxData, type InboxRow } from './model';

const SR = { role: 'service_role' as const };

// REQ-698 (migration 5692): one inbox for every way a customer gets in touch, filtered in the database by who the person is.
export async function Inbox({ userId, base }: { userId: string; base: '/admin' | '/staff' }) {
  const v = (await rpc('server_inbox', { p_user: userId }, SR)) as unknown as InboxData;
  return (<>
    <p className="small muted" data-testid="inbox-scope">{SCOPE_WORDS[v.scope]} The last 30 days, newest first.</p>
    <Card title={`${v.rows.length} in your inbox`} testId="inbox">
      <Table<InboxRow> rows={v.rows} rowKey={(r) => r.key} empty="Nothing waiting. New contact appears here as it comes in." cols={[
        { key: 'who', label: 'Who', render: (r) => <>{r.who}{r.ref ? <span className="muted small"> · {r.ref}</span> : null}</> },
        { key: 'channel', label: 'By', render: (r) => channelWord(r.channel) },
        { key: 'preview', label: 'Said', render: (r) => <span className="small">{r.preview}</span> },
        { key: 'at', label: 'When', render: (r) => t(r.at) },
        { key: 'href', label: '', render: (r) => { const h = inboxHref(r, base, v.scope); return h ? <Link prefetch={false} className="btn btn--sm btn--primary" href={h}>Open</Link> : null; } }
      ]} />
    </Card>
  </>);
}
