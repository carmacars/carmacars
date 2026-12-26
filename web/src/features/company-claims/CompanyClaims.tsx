import Link from '@/components/Link';
import { door } from '@/server/door';
import { $, Card, PageHead, Table, Tabs, d } from '@/features/admin/ui';
import { ClaimForm, ClaimItemForm } from './ClaimForms';
import { KINDS, STATUSES, word } from './lists';
import { PartsCard, PartsList } from './Parts';

// REQ-978 (the co-owner doc 2 edit 26): the claims CarmaCars handles itself (repairs, damage), company only: never shown to a renter
// or an owner. The list (open, closed, all), one claim with its estimates, invoices, receipts, costs, recoveries, photos and
// notes, what we paid, what we expect to recover and what we recovered (by renter, insurer and owner), its invoices to anyone
// and New invoice for it. Admin (Damage and claims > Our claims) and Finance and Fleet (Maintenance and expenses > Our claims).
type Row = Record<string, unknown>;
type Claim = Row & { id: string; claim_number: string; status: string; kind: string; description: string; occurred_on: string; vehicle_id: string; vehicle_name: string | null;
  paid_cents: number; estimated_cents: number; recovered_cents: number; expected_recovery_cents: number | null; by_party: Record<string, number>; handler: string | null;
  booking_number: string | null; renter_name: string | null; owner_name: string | null; insurer_claim_number: string | null; insurer_ref: string | null; recover_from: string | null; handler_id: string | null;
  items: Array<Row & { id: string; kind: string; amount_cents: number | null; from_party: string | null; on_date: string; description: string | null; vendor: string | null; document_id: string | null; voided_at: string | null; void_reason: string | null; by: string | null }>;
  invoices: Array<{ id: string; invoice_number: string | null; to_name: string; state: string; total_cents: number; paid_cents: number }> };
type L = { rows: Claim[]; cars: Array<{ id: string; name: string }>; staff: Array<{ id: string; name: string }> };
const ITEM: Record<string, string> = { estimate: 'Estimate', invoice: 'Repair invoice', receipt: 'Receipt', cost: 'Other cost', recovery: 'Recovered', photo: 'Photo', note: 'Note' };

export async function CompanyClaims({ userId, aal, base, sp, financeBase }: { userId: string; aal?: 'aal1' | 'aal2' | null; base: string; sp: Record<string, string | undefined>; financeBase: string | null }) {
  const status = ['open', 'closed', 'all'].includes(sp.status ?? '') ? sp.status! : 'open';
  const [l, one] = await Promise.all([door<L>(userId, 'ops_read', 'company_claims', { status, vehicle_id: sp.car ?? '', booking: sp.booking ?? '' }, aal),
    sp.claim ? door<Claim>(userId, 'ops_read', 'company_claims', { id: sp.claim }, aal).catch(() => null) : null]);
  // REQ-212: the parts of every open claim, or of one insurance claim (it has no page of its own in the staff portal)
  const parts = !sp.claim && (sp.parts === 'all' || /^CL-\d+$/.test(sp.parts ?? '')) ? sp.parts! : null;
  const docs = base.startsWith('/admin') ? '/admin' : '/staff';
  return (<>
    <PageHead title="Our claims" purpose="Repairs and damage CarmaCars handles itself. Company only." />
    <Tabs label="Claims" current={parts ? `${base}?parts=all` : sp.claim === 'new' ? `${base}?claim=new` : one ? '' : `${base}?status=${status}`} items={[[`${base}?status=open`, 'Open'], [`${base}?status=closed`, 'Closed'], [`${base}?status=all`, 'All'], [`${base}?parts=all`, 'Parts to find'], [`${base}?claim=new`, 'New claim']]} />
    {parts ? (parts === 'all' ? <PartsList userId={userId} aal={aal} base={base} /> : <PartsCard userId={userId} aal={aal} claim={parts} refresh={base} />)
      : sp.claim === 'new' ? <Card title="New claim" testId="cc-new"><ClaimForm cars={l.cars} staff={l.staff} base={base} /></Card>
      : one ? (<>
        <Card title={`${one.claim_number} · ${one.vehicle_name ?? ''} · ${word(STATUSES, one.status)}`} testId="cc-one">
          <p>{word(KINDS, one.kind)} on {d(one.occurred_on)}{one.handler ? ` · handled by ${one.handler}` : ''}{one.booking_number ? ` · booking ${one.booking_number}` : ''}{one.renter_name ? ` · renter ${one.renter_name}` : ''}{one.owner_name ? ` · owner ${one.owner_name}` : ''}
            {one.insurer_claim_number ? ` · insurer claim ${one.insurer_claim_number}` : ''}{one.insurer_ref ? ` · insurer ref ${one.insurer_ref}` : ''}</p>
          <p>{one.description}</p>
          <p data-testid="cc-totals">Estimated {$(one.estimated_cents)} · <b>we paid {$(one.paid_cents)}</b> · expect to recover {$(one.expected_recovery_cents ?? 0)} · <b>recovered {$(one.recovered_cents)}</b>
            {' '}(renter {$(one.by_party.renter ?? 0)}, insurer {$(one.by_party.insurer ?? 0)}, owner {$(one.by_party.owner ?? 0)}) · net cost {$(one.paid_cents - one.recovered_cents)}</p>
          <Table list="company-claim-items" rows={one.items} empty="Nothing on this claim yet." cols={[{ key: 'on_date', label: 'Date', render: (r) => d(r.on_date) }, { key: 'kind', label: 'What', render: (r) => ITEM[String(r.kind)] ?? String(r.kind) },
            { key: 'amount_cents', label: 'Amount', num: true, render: (r) => (r.amount_cents != null ? $(r.amount_cents) : '') }, { key: 'description', label: 'Details', render: (r) => [r.vendor, r.from_party ? `from ${String(r.from_party)}` : null, r.description].filter(Boolean).join(' · ') },
            { key: 'document_id', label: 'File', render: (r) => (r.document_id ? <a className="link" href={`${docs}/documents/${String(r.document_id)}`} target="_blank" rel="noopener">Open</a> : '') },
            { key: 'voided_at', label: '', render: (r) => (r.voided_at ? `Void: ${String(r.void_reason ?? '')}` : '') }]} />
          <h3 className="d5">Add</h3>
          <ClaimItemForm claim={one.claim_number} />
          <h3 className="d5">Invoices for this claim</h3>
          {one.invoices.length ? <ul>{one.invoices.map((i) => <li key={i.id}>{financeBase ? <Link prefetch={false} className="link" href={`${financeBase}?tab=invoices&invoice=${i.id}`}>{i.invoice_number ?? 'Draft'}</Link> : i.invoice_number ?? 'Draft'} to {i.to_name}: {$(i.total_cents)} ({i.state}, received {$(i.paid_cents)})</li>)}</ul> : <p className="muted">None yet.</p>}
          {financeBase && <p><Link prefetch={false} className="btn btn--ghost btn--sm" href={`${financeBase}?tab=invoices&new=1&claim=${one.claim_number}`}>New invoice for this claim</Link></p>}
        </Card>
        <PartsCard userId={userId} aal={aal} claim={one.claim_number} refresh={base} />
        <Card title="Change the claim"><ClaimForm c={{ ...one, handler_id: one.handler_id }} cars={l.cars} staff={l.staff} base={base} /></Card>
      </>) : <Card title={`${status === 'open' ? 'Open' : status === 'closed' ? 'Closed' : 'All'} claims`}><Table list="company-claims" rows={l.rows} empty="No claims." cols={[
        { key: 'claim_number', label: 'Claim', render: (r) => <Link prefetch={false} className="link" href={`${base}?claim=${String(r.claim_number)}`}>{String(r.claim_number)}</Link> },
        { key: 'vehicle_name', label: 'Car', className: 'wrap' }, { key: 'occurred_on', label: 'What', render: (r) => <>{word(KINDS, String(r.kind))}<span className="adm-sub">{d(r.occurred_on)}</span></> },
        { key: 'status', label: 'Status', render: (r) => word(STATUSES, String(r.status)) }, { key: 'handler', label: 'Handler' },
        { key: 'paid_cents', label: 'We paid', num: true, render: (r) => $(r.paid_cents) }, { key: 'recovered_cents', label: 'Recovered', num: true, render: (r) => $(r.recovered_cents) }]} /></Card>}
  </>);
}
