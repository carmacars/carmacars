import { personPages, roleLabel } from '@/features/live-map/roles';
import Link from '@/components/Link';
import { Badge, Card, Table, t } from '@/features/admin/ui';
import { ContactButtons } from '@/features/phone/QuoButtons';

// Contact capture (migration 0090), staff side: the name, email and phone typed into a form on the site, sent or not,
// with the account's state. Only what the person typed; no marketing without their consent.
export type CapturedRow = { id: string; form: string; name: string | null; email: string | null; phone: string | null; at: string; first_at: string; done: boolean;
  done_reason: string | null; state: string | null; renter_id: string | null; lead_id: string | null; task_id: string | null; email_confirmed: boolean | null; roles?: string[]; owner_id?: string | null;
  on_site: boolean; continue_sent: string | null };
export interface CapturedData { open: number; rows: CapturedRow[] }

export function CapturedContacts({ d, renterBase }: { d: CapturedData; renterBase?: string }) {
  return (
    <Card title={`Typed into forms (${d.open} not sent)`} testId="captured-contacts">
      <p className="small muted">Contact details typed into the booking request, contact, owner and game forms or the chat, saved as they were typed. Call or email to help them finish; no offers without their consent.</p>
      <Table list="captured-contacts" rows={d.rows} rowKey={(r) => r.id} empty="Nothing typed in the last 30 days." cols={[
        { key: 'at', label: 'When', render: (r) => t(r.at) },
        { key: 'name', label: 'Name', render: (r) => <span>{r.name ?? 'No name'}{r.on_site && <> <span className="adm-b adm-b--dark">On the site now</span></>}</span> },
        { key: 'email', label: 'Email', render: (r) => (r.email ? <span>{r.lead_id ? <Link prefetch={false} className="link" href={`${renterBase?.startsWith('/admin') ? '/admin' : '/staff'}/sales-leads/${r.lead_id}`}>{r.email}</Link> : r.email}{r.email_confirmed === false && <> <span className="adm-b adm-b--amber">Email not confirmed</span></>}</span> : '') },
        { key: 'phone', label: 'Phone', render: (r) => (r.phone ? <ContactButtons phone={r.phone} name={r.name} look="link" testId="cc-num">{r.phone}</ContactButtons> : '') },
        { key: 'form', label: 'Form', render: (r) => <span>{r.form}{roleLabel(r.roles) && <> <span className="adm-b adm-b--dark">{roleLabel(r.roles)}</span></>}</span> },
        { key: 'done', label: 'Status', render: (r) => <Badge s={r.done ? 'done' : 'open'}>{r.done ? (r.done_reason ?? 'Sent') : 'Not sent'}</Badge> },
        { key: 'renter_id', label: '', render: (r) => (renterBase ? <>{personPages(r).map((x) => <Link key={x.href} prefetch={false} className="link small" href={x.href.replace('/admin/renters', renterBase)}>{x.label.replace(' page', '')}</Link>)}</> : '') }]} />
    </Card>
  );
}
