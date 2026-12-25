import { door } from '@/server/door';
import { Act } from '@/features/admin/Act';
import { Table } from '@/features/admin/ui';
import { SYSTEMS } from './regions';

type Row = { id: string; company: string; contact_name: string; email: string; phone: string | null; website: string | null; country: string; region: string; city: string; fleet_size: number;
  systems: string; wants: string[]; message: string | null; source_path: string | null; status: string; partner_id: string | null; partner_number: string | null; note: string | null; created_at: string };
type Read = { status: string; counts: Record<string, number>; rows: Row[] };

const NOTE = [{ name: 'note', label: 'Note (kept on the application)', type: 'textarea' as const }];

// REQ-825 (6190): Admin > Partners > Sign-ups: the rental companies that applied on the website. Approve makes the partner
// (Admin > Partners) and sends the welcome email; Decline sends a polite no; both close the Sales task.
export async function PartnerSignups({ userId }: { userId: string }) {
  const v = await door<Read>(userId, 'admin_read', 'partner_signups', {});
  const open = (v.counts.new ?? 0) + (v.counts.contacted ?? 0);
  return (
    <section className="stack" data-testid="partner-signups" aria-labelledby="h-partner-signups">
      <h2 className="d3" id="h-partner-signups">Sign-ups from the website ({open} open)</h2>
      <p className="small muted">Rental companies that applied on the partner pages. Read the application, reply, then approve or decline it. Approving adds the partner and emails them the next steps. Then set up the rate sheet, feed or CRM link on the partner&apos;s page.</p>
      <Table<Row> list="partner-signups" testId="partner-signups-table" rows={v.rows} rowKey={(r) => r.id} empty="No open sign-ups." cols={[
        { key: 'company', label: 'Company', render: (r) => <><b>{r.company}</b><br /><span className="small muted">{r.contact_name}, {r.email}{r.phone ? `, ${r.phone}` : ''}</span></> },
        { key: 'city', label: 'Where', render: (r) => `${r.city}, ${r.region} (${r.country})` },
        { key: 'fleet_size', label: 'Cars', num: true },
        { key: 'systems', label: 'System', render: (r) => SYSTEMS.find(([k]) => k === r.systems)?.[1] ?? r.systems },
        { key: 'wants', label: 'Wants', render: (r) => r.wants.join(' and ') },
        { key: 'message', label: 'Message', render: (r) => <span className="small">{r.message ?? ''}{r.website ? ` ${r.website}` : ''}</span> },
        { key: 'status', label: 'Status', render: (r) => r.status },
        { key: 'id', label: '', render: (r) => (r.status === 'new' || r.status === 'contacted') ? (
          <span className="row">
            {r.status === 'new' && <Act action="partner_signup_decide" payload={{ id: r.id, action: 'contacted' }} label="Mark contacted" fields={NOTE} refresh={['/admin/partners']} />}
            <Act action="partner_signup_decide" payload={{ id: r.id, action: 'approve' }} label="Approve" variant="primary" fields={NOTE} refresh={['/admin/partners']} confirm={`Approve ${r.company} as a partner? They get the welcome email.`} />
            <Act action="partner_signup_decide" payload={{ id: r.id, action: 'decline' }} label="Decline" variant="danger" fields={NOTE} refresh={['/admin/partners']} confirm={`Decline ${r.company}? They get a polite email.`} />
            <Act action="partner_signup_decide" payload={{ id: r.id, action: 'spam' }} label="Spam" variant="quiet" refresh={['/admin/partners']} />
          </span>) : (r.partner_number ?? '') }]} />
    </section>
  );
}
