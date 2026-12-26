import Link from '@/components/Link';
import { Act } from '@/features/admin/Act';
import { Table, d } from '@/features/admin/ui';

// REQ-977 (6463, the co-owner doc 2 edit 20): receipt photos sent in by email (receipts@in.carmacars.ca) or by text or WhatsApp, waiting
// to be logged. Log it opens the capture with the photo, read like a taken one; Discard drops one that is not a receipt.
export type ReceiptInboxRow = { id: string; person: string; source: 'email' | 'text' | 'whatsapp'; subject: string | null; received_at: string; mine: boolean };
const SOURCE = { email: 'Email', text: 'Text', whatsapp: 'WhatsApp' } as const;

export function ReceiptInbox({ rows, base }: { rows: ReceiptInboxRow[]; base: '/admin' | '/staff' }) {
  return (
    <section className="pt-card adm-card stack" aria-labelledby="rin-h" data-testid="receipt-inbox">
      <h2 className="d4" id="rin-h">Receipts sent in ({rows.length})</h2>
      <p className="small muted">Forward a receipt photo from your own email to receipts@in.carmacars.ca (photos up to 25 MB in all), or send it by text or WhatsApp to the CarmaCars number. It waits here until it is logged.</p>
      {rows.length > 0 && <Table<ReceiptInboxRow> list="receipt-inbox" testId="receipt-inbox-rows" rows={rows} cols={[
        { key: 'received_at', label: 'Sent', render: (r) => d(r.received_at) },
        { key: 'person', label: 'From', render: (r) => (r.mine ? 'You' : r.person) },
        { key: 'source', label: 'How', render: (r) => SOURCE[r.source] },
        { key: 'subject', label: 'Subject', className: 'wrap', render: (r) => r.subject ?? '' },
        { key: 'id', label: '', render: (r) => (<div className="row">
          <Link prefetch={false} className="btn btn--primary btn--sm" href={`${base}/expenses?inbox=${r.id}#ex-cap-h`} data-testid={`receipt-inbox-log-${r.id}`}>Log it</Link>
          <Act ops action="receipt_inbox_done" payload={{ id: r.id, discard: true }} label="Discard" variant="quiet" confirm="Discard this photo? It is not logged as an expense." refresh={[`${base}/expenses`]} done="Discarded." testId={`receipt-inbox-discard-${r.id}`} />
        </div>) }]} />}
    </section>);
}
