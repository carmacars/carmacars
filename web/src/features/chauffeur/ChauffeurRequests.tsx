import { Act } from '@/features/admin/Act';
import { ContactButtons } from '@/features/phone/QuoButtons';
import { $, Badge, Card, Table, Tabs, d } from '@/features/admin/ui';
import { CarBar, CarItems } from '@/components/portal-ui/SortedList';

type Row = Record<string, unknown> & { id: string; reference: string; status: string; service_date: string; start_time: string; hours: number; vehicle: string; chauffeur_vehicle_id: string;
  name: string; email: string | null; phone: string | null; pickup_address: string; dropoff_address: string | null; passengers: number; occasion: string | null; notes: string | null;
  rate_cents: number; renter_cents: number; hst_cents: number; total_cents: number; sheet_cents: number; cut_bps: number; partner_payout_cents: number; carmacars_keep_cents: number;
  quote_note: string | null; staff_note: string | null; line: string };
export type ChauffeurData = { rows: Row[]; counts: Record<string, number>; today: Array<{ reference: string; start_time: string; vehicle: string; name: string; hours: number }>; vehicles: Array<{ id: string; name: string }> };
export const STATUSES = ['new', 'quoted', 'confirmed', 'completed', 'cancelled', 'declined'];

// The chauffeur requests (migration 0093), for Admin > Chauffeur and the assistants' Chauffeur (customer service and
// Sales): every request with its quote line (the hours at the 2-hour or 3+ hour rate, marked up, with HST) and what the
// partner is owed. Staff check the vehicle and the driver with the partner, send the quote (by email or phone, noted
// here), confirm it, and close it. The actions go through the staff door (ops_do).
export function ChauffeurRequests({ data, base, status, canBill = false }: { data: ChauffeurData; base: string; status?: string; canBill?: boolean }) {
  // the base may carry its own query (Admin > Requests and offers > Chauffeur is /admin/requests?tab=chauffeur, Release 26)
  const at = (q: string) => `${base}${base.includes('?') ? '&' : '?'}${q}`;
  const refresh = [base.split('?')[0]!, '/admin', '/staff'];
  const vehicles: Array<[string, string]> = data.vehicles.map((v) => [v.id, v.name]);
  return (
    <>
      <Tabs label="Status" current={status ? at(`status=${status}`) : base}
        items={[[base, 'All'], ...STATUSES.map((s): [string, string, number] => [at(`status=${s}`), s.charAt(0).toUpperCase() + s.slice(1), data.counts[s] ?? 0])]} />
      <div className="adm-cols adm-cols--2">
        <Card title={`Chauffeur today (${data.today.length})`} testId="chauffeur-today">
          {data.today.length ? <><CarBar rows={data.today} /><ul className="adm-list">{<CarItems rows={data.today}>{(r) => <li key={r.reference}><span>{r.start_time} {r.reference} {r.name}</span><span className="adm-sub">{r.vehicle}, {r.hours} hours</span></li>}</CarItems>}</ul></>
            : <p className="small muted">No confirmed chauffeur bookings today.</p>}
        </Card>
        <Card title="How it works">
          <p className="small">A request is a quote waiting: check the vehicle and the driver with the partner, then send the quote line below by email or phone and mark it Quoted. No licence, ID or date of birth: we drive.{canBill ? ' Card link emails the client an invoice they pay by card; the booking confirms itself when paid.' : ''}</p>
          {canBill && <Act ops action="chauffeur_bill" label="New booking with card link" variant="primary" testId="chauffeur-new" refresh={refresh} done="Sent."
            fields={[{ name: 'vehicle_id', label: 'Vehicle', type: 'select', options: vehicles, required: true }, { name: 'name', label: 'Client name', required: true }, { name: 'email', label: 'Email', type: 'email', required: true },
              { name: 'phone', label: 'Phone', type: 'tel' }, { name: 'date', label: 'Date of the drive', type: 'date', required: true }, { name: 'start_time', label: 'Pickup time (24 hour, 00:30)', required: true },
              { name: 'hours', label: 'Hours (2 or more)', type: 'number', min: 2, max: 24, value: 2 }, { name: 'passengers', label: 'Passengers', type: 'number', min: 1, max: 20, value: 2 },
              { name: 'pickup_address', label: 'Pickup address', type: 'address', required: true, wide: true }, { name: 'dropoff_address', label: 'Drop-off address', type: 'address', wide: true }, { name: 'amount_cents', label: 'Price before HST', type: 'money', required: true }]} />}
        </Card>
      </div>
      <Card title={`Requests (${data.rows.length})`} testId="chauffeur-requests">
        <Table list="chauffeur-requests" order="To do: open requests first, the soonest date first" rows={data.rows} empty="No chauffeur requests yet." rowKey={(r) => r.id} cols={[
          { key: 'reference', label: 'Request', render: (r) => <span data-testid={`ch-row-${r.reference}`}><b>{r.reference}</b><br /><Badge s={r.status} /></span> },
          { key: 'service_date', label: 'When', render: (r) => `${d(r.service_date)}, ${r.start_time.slice(0, 5)}, ${r.hours} hours` },
          { key: 'vehicle', label: 'Vehicle and trip', render: (r) => <>{r.vehicle}<br /><span className="small muted">{r.pickup_address}{r.dropoff_address ? ` to ${r.dropoff_address}` : ''}, {r.passengers} passengers{r.occasion ? `, ${r.occasion}` : ''}</span>{r.notes && <><br /><span className="small">{r.notes}</span></>}</> },
          { key: 'name', label: 'Client', render: (r) => <>{r.name}<br /><span className="small">{r.email}{r.email && r.phone ? ', ' : ''}{r.phone ? <ContactButtons phone={r.phone} name={r.name} look="link" testId="chauffeur-phone">{r.phone}</ContactButtons> : null}</span></> },
          { key: 'total_cents', label: 'Quote', num: true, render: (r) => <span title={r.line}>{$(r.renter_cents)} + HST {$(r.hst_cents)} = <b>{$(r.total_cents)}</b><br /><span className="small muted">{r.line}</span></span> },
          { key: 'partner_payout_cents', label: 'Payout and keep', num: true, render: (r) => <span className="small">Sheet {$(r.sheet_cents)}, partner {$(r.partner_payout_cents)}<br />CarmaCars keeps {$(r.carmacars_keep_cents)} ({r.cut_bps / 100}% cut plus markup)</span> },
          { key: 'id', label: '', render: (r) => (
            <div className="adm-actions">
              {canBill && ['new', 'quoted', 'confirmed'].includes(r.status) && <Act ops action="chauffeur_bill" payload={{ request: r.id }} label="Card link" testId={`ch-bill-${r.reference}`} refresh={refresh} done="Sent."
                fields={[{ name: 'email', label: 'Send to', type: 'email', required: true, value: r.email ?? '' }, { name: 'amount_cents', label: 'Price before HST', type: 'money', required: true, value: r.renter_cents }]} />}
              {r.status === 'new' && <Act ops action="chauffeur_request_update" payload={{ id: r.id, status: 'quoted' }} label="Quoted" testId={`ch-quote-${r.reference}`} refresh={refresh}
                fields={[{ name: 'quote_note', label: 'How the quote was sent', value: 'Emailed the quote', required: true }]} />}
              {['new', 'quoted'].includes(r.status) && <Act ops action="chauffeur_request_update" payload={{ id: r.id, status: 'confirmed' }} label="Confirm" variant="primary" testId={`ch-confirm-${r.reference}`} refresh={refresh}
                fields={[{ name: 'staff_note', label: 'How it is paid (payment link, at pickup)', value: r.staff_note ?? '' }]} />}
              {['new', 'quoted'].includes(r.status) && <Act ops action="chauffeur_request_update" payload={{ id: r.id }} label="Change" refresh={refresh}
                fields={[{ name: 'vehicle_id', label: 'Vehicle', type: 'select', options: vehicles, value: r.chauffeur_vehicle_id }, { name: 'hours', label: 'Hours (2 or more)', type: 'number', min: 2, max: 24, value: r.hours }, { name: 'staff_note', label: 'Note', value: r.staff_note ?? '' }]} />}
              {r.status === 'confirmed' && <Act ops action="chauffeur_request_update" payload={{ id: r.id, status: 'completed' }} label="Completed" refresh={refresh} />}
              {['new', 'quoted', 'confirmed'].includes(r.status) && <Act ops action="chauffeur_request_update" payload={{ id: r.id, status: r.status === 'new' ? 'declined' : 'cancelled' }} label={r.status === 'new' ? 'Decline' : 'Cancel'} variant="quiet" refresh={refresh}
                fields={[{ name: 'staff_note', label: 'Why', required: true }]} />}
            </div>) }]} />
      </Card>
    </>
  );
}
