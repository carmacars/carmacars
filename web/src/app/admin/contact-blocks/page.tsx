import { pageMeta } from '@/features/seo/meta';
import { page } from '@/server/admin/api';
import { Card, PageHead, Table, t } from '@/features/admin/ui';
import { rpc } from '@/lib/db/repo';

export const dynamic = 'force-dynamic';
export const metadata = pageMeta({ title: 'Blocked contacts', path: '/admin/contact-blocks', noindex: true, description: 'Phone numbers and email addresses that staff tried to send to a customer.' });

interface Row { at: string; action: 'blocked' | 'removed'; kind: string; channel: string; masked: string | null; who: string | null; detail: string | null }

// REQ-613 (5690, 5693): nobody sends a phone number or email address of anyone else to a customer. Staff attempts are refused
// (blocked); the AI's replies keep going with the contact removed.
export default async function ContactBlocks() {
  const { user } = await page('/admin/contact-blocks');
  const v = (await rpc('server_contact_blocks', { p_user: user.id }, { role: 'service_role' })) as unknown as { rows: Row[]; blocked_30d: number; removed_30d: number };
  return (<>
    <PageHead title="Blocked contacts" purpose="Every phone number or email address that staff tried to send to a customer (refused) or the AI had removed from a reply. The value is masked." />
    <Card title={`${v.blocked_30d} refused and ${v.removed_30d} removed in the last 30 days`} testId="contact-blocks">
      <Table<Row> rows={v.rows} rowKey={(r) => `${r.at}${r.masked}${r.channel}${r.who}`} empty="Nothing blocked yet." cols={[
        { key: 'at', label: 'When', render: (r) => t(r.at) },
        { key: 'action', label: 'What', render: (r) => (r.action === 'blocked' ? 'Refused (staff)' : 'Removed (AI)') },
        { key: 'kind', label: 'Kind', render: (r) => (r.kind === 'email' ? 'Email address' : r.kind === 'phone' ? 'Phone number' : 'Contact') },
        { key: 'masked', label: 'Value', render: (r) => <span className="pt-mono">{r.masked ?? ''}</span> },
        { key: 'channel', label: 'Where', render: (r) => r.channel },
        { key: 'who', label: 'By', render: (r) => r.who ?? 'AI' }
      ]} />
    </Card>
  </>);
}
