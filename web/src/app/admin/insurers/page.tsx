import Link from '@/components/Link';
import { pageMeta } from '@/features/seo/meta';
import { page } from '@/server/admin/api';
import { Act } from '@/features/admin/Act';
import { $, Card, PageHead, Table, d } from '@/features/admin/ui';
import { rateFields, removeFields } from '@/features/insurers/fields';
import { rateLine, type SheetRate } from '@/features/insurers/rates';
import { tabOf } from '@/features/admin/hubs';
import { InsurerInvoices } from './Invoices';
import { byInsurer, type ByInsurer } from '@/features/insurers/by-insurer';

export const dynamic = 'force-dynamic';
export const metadata = pageMeta({ title: 'Insurers', path: '/admin/insurers', noindex: true, description: 'What each insurer pays a day for a replacement car of each class, and the invoices sent to insurers.' });

type Rate = SheetRate & { id: string; effective_from: string };
type Ins = { id: string; name: string; is_active: boolean; rates: Record<string, { now: Rate | null; next: Rate | null }>; open_bookings: number; billed_cents: number; outstanding_cents: number };
type Billed = Record<string, unknown> & { insurer_id: string; insurer: string; class_code: string; class_label: string | null; bookings: number; days: number; average_rate_cents: number | null;
  rental_cents: number; fees_cents: number; hst_cents: number; share_cents: number; billed_cents: number; paid_cents: number; outstanding_cents: number };
type Sheet = { today: string; classes: Array<{ code: string; label: string }>; insurers: Ins[]; billed?: Billed[]; by_adjuster?: Array<Record<string, unknown> & { insurer_id: string; insurer: string; adjuster_id: string | null; adjuster: string; bookings: number; days: number; average_rate_cents: number | null; billed_cents: number; paid_cents: number; outstanding_cents: number }> };

// The insurance-replacement rate sheet (migration 0163): one row per insurer, one column per car class. Each cell is the
// rate today (with the next one already saved); Set or Change adds a rate from a date, the earlier one stays in the
// insurer's history. On a phone each insurer is a card with its classes. r27: Money > Insurers, two tabs: Rates (this) and
// Invoices (was /admin/insurer-invoices, which redirects here).
export default async function Insurers({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const [ctx, sp] = await Promise.all([page('/admin/insurers'), searchParams]);
  if (tabOf(['rates', 'invoices'] as const, sp.tab) === 'invoices') return <InsurerInvoices ctx={ctx} sp={sp} />;
  const { read } = ctx;
  const s = await read<Sheet>('insurer_rate_sheet');
  const R = ['/admin/insurers'];
  const cell = (i: Ins, c: { code: string; label: string }) => {
    const x = i.rates[c.code];
    const now = x?.now ?? null; const next = x?.next ?? null;
    return (
      <span className="stack ir-cell" data-testid={`ir-cell-${i.id}-${c.code}`}>
        {now ? <b title={rateLine(now)}>{$(now.daily_rate_cents)}</b> : <span className="muted">none</span>}
        {now && rateLine(now).includes(', ') ? <span className="small muted">{rateLine(now).split(', ').slice(1).join(', ')}</span> : null}
        {next && <span className="small">from {d(next.effective_from)}: {next.daily_rate_cents == null ? 'no rate' : $(next.daily_rate_cents)}</span>}
        <span className="row">
          <Act action="insurer_rate_set" payload={{ insurer_id: i.id, class_code: c.code }} label={now ? 'Change' : 'Set'} variant="quiet" title={`${i.name}: ${c.label}`}
            fields={rateFields(now, s.today)} refresh={R} testId={`ir-set-${i.id}-${c.code}`} done="Rate saved. The earlier rate stays in the history." submitLabel="Save the rate" />
          {now && <Act action="insurer_rate_set" payload={{ insurer_id: i.id, class_code: c.code, remove: true }} label="End" variant="quiet" title={`${i.name}: no ${c.label} rate`}
            fields={removeFields(s.today)} refresh={R} testId={`ir-end-${i.id}-${c.code}`} done="The rate ends on that date." submitLabel="End the rate" />}
        </span>
      </span>
    );
  };
  const active = s.insurers.filter((i) => i.is_active);
  return (<>
    <PageHead title="Insurer rates" kicker="Insurance replacements" purpose="What each insurer pays a day for each class of car.">
      <Link prefetch={false} className="btn btn--ghost btn--sm" href="/admin/settings/insurers">Insurers&apos; contacts</Link>
      <a className="btn btn--ghost btn--sm" href="/admin/insurers/quo-contacts" download data-testid="insurers-quo">Download for Quo</a>
    </PageHead>
    <Card title="Rate sheet" testId="ir-sheet" aside={<span className="small muted">today {d(s.today)}</span>}>
      <p className="small">A change is saved from a date and never overwrites the rate before it: open an insurer for its history. A car takes the rate of its pricing class, else of its other classes in the list&apos;s order.</p>
      <Table<Ins & Record<string, unknown>> order="rate table by insurer" testId="ir-grid" caption="Rates by insurer and class" rows={active as Array<Ins & Record<string, unknown>>}
        empty="No insurer yet. Add one in Settings > Insurers."
        cols={[{ key: 'name', label: 'Insurer', render: (i) => <Link prefetch={false} className="link" href={`/admin/insurers/${i.id}`} data-testid={`ir-open-${i.id}`}>{i.name}</Link> },
          ...s.classes.map((c) => ({ key: `c_${c.code}`, label: c.label, render: (i: Ins) => cell(i, c) }))]} />
    </Card>
    <Card title="Billed by insurer and class" testId="ir-billed">
      <p className="small">Bookings billed to an insurer. Open an insurer for each car and adjuster.</p>
      <Table<Billed> order="totals by insurer and class" rows={s.billed ?? []} rowKey={(b) => `${b.insurer_id}-${b.class_code}`} empty="Nothing billed to an insurer yet."
        cols={[{ key: 'insurer', label: 'Insurer', render: (b) => <Link prefetch={false} className="link" href={`/admin/insurers/${b.insurer_id}`}>{b.insurer}</Link> },
          { key: 'class_label', label: 'Class', render: (b) => b.class_label ?? b.class_code }, { key: 'bookings', label: 'Bookings', num: true }, { key: 'days', label: 'Days', num: true },
          { key: 'average_rate_cents', label: 'Average daily rate', num: true, render: (b) => (b.average_rate_cents == null ? '' : $(b.average_rate_cents)) },
          { key: 'rental_cents', label: 'Rental', num: true, render: (b) => $(b.rental_cents) }, { key: 'fees_cents', label: 'Charges (VLF, LDW...)', num: true, render: (b) => $(b.fees_cents) },
          { key: 'hst_cents', label: 'HST', num: true, render: (b) => $(b.hst_cents) }, { key: 'share_cents', label: 'Insurer total', num: true, render: (b) => $(b.share_cents) },
          { key: 'billed_cents', label: 'Billed', num: true, render: (b) => $(b.billed_cents) }, { key: 'paid_cents', label: 'Paid', num: true, render: (b) => $(b.paid_cents ?? 0) },
          { key: 'outstanding_cents', label: 'Outstanding', num: true, render: (b) => $(b.outstanding_cents) }]} />
    </Card>
    <Card title="By insurer: rates charged and paid" testId="ir-by-insurer">
      <p className="small">Each insurer over all its bookings: the average daily rate charged, what it was billed, what it paid and what it still owes. Open an insurer for the same by adjuster.</p>
      <Table<ByInsurer> order="totals, most billed first" rows={byInsurer(s.billed ?? [])} rowKey={(b) => b.insurer_id} empty="Nothing billed to an insurer yet."
        cols={[{ key: 'insurer', label: 'Insurer', render: (b) => <Link prefetch={false} className="link" href={`/admin/insurers/${b.insurer_id}`}>{b.insurer}</Link> },
          { key: 'bookings', label: 'Bookings', num: true }, { key: 'days', label: 'Days', num: true },
          { key: 'average_rate_cents', label: 'Average daily rate', num: true, render: (b) => (b.average_rate_cents == null ? '' : $(b.average_rate_cents)) },
          { key: 'billed_cents', label: 'Billed', num: true, render: (b) => $(b.billed_cents) }, { key: 'paid_cents', label: 'Paid', num: true, render: (b) => $(b.paid_cents) },
          { key: 'outstanding_cents', label: 'Outstanding', num: true, render: (b) => $(b.outstanding_cents) }]} />
    </Card>
    <Card title="By adjuster: rates charged and paid" testId="ir-by-adjuster">
      <p className="small">Every adjuster at every insurer: the average daily rate charged on their bookings, what was billed, what they paid and what is still owed.</p>
      <Table<NonNullable<Sheet['by_adjuster']>[number]> order="totals by adjuster" rows={s.by_adjuster ?? []} rowKey={(b) => `${b.insurer_id}-${b.adjuster_id ?? 'none'}`} empty="Nothing billed to an insurer yet."
        cols={[{ key: 'adjuster', label: 'Adjuster' }, { key: 'insurer', label: 'Insurer', render: (b) => <Link prefetch={false} className="link" href={`/admin/insurers/${b.insurer_id}`}>{b.insurer}</Link> },
          { key: 'bookings', label: 'Bookings', num: true }, { key: 'days', label: 'Days', num: true },
          { key: 'average_rate_cents', label: 'Average daily rate', num: true, render: (b) => (b.average_rate_cents == null ? '' : $(b.average_rate_cents)) },
          { key: 'billed_cents', label: 'Billed', num: true, render: (b) => $(b.billed_cents) }, { key: 'paid_cents', label: 'Paid', num: true, render: (b) => $(b.paid_cents) },
          { key: 'outstanding_cents', label: 'Outstanding', num: true, render: (b) => $(b.outstanding_cents) }]} />
    </Card>
    <Card title="What each insurer owes" testId="ir-owed">
      <Table<Ins & Record<string, unknown>> order="insurers by name, with totals" rows={s.insurers as Array<Ins & Record<string, unknown>>} empty="No insurer yet."
        cols={[{ key: 'name', label: 'Insurer', render: (i) => <Link prefetch={false} className="link" href={`/admin/insurers/${i.id}`}>{i.name}{i.is_active ? '' : ' (inactive)'}</Link> },
          { key: 'open_bookings', label: 'Open bookings', num: true },
          { key: 'billed_cents', label: 'Billed', num: true, render: (i) => $(i.billed_cents) },
          { key: 'outstanding_cents', label: 'Outstanding', num: true, render: (i) => $(i.outstanding_cents) }]} />
    </Card>
  </>);
}
