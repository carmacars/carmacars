import Link from '@/components/Link';
import { door } from '@/server/door';
import { torontoToday } from '@/lib/nav/range';
import { $, Card, PageHead, Table, d } from '@/features/admin/ui';
import { RULE_SHORT, SOURCE_LABEL, lineLabel, monthName, monthOf, shiftMonth, summarize, totals, type AllCars, type CarMonth, type Line } from './model';

// Earnings by car and month (REQ-974, migration 7530), for Admin (Money > Company > Car earnings) and Finance (Money > Car earnings):
// every car for a month sorted by money in, or one car's month line by line with the running total since it was added, each line
// tied to its booking, invoice, expense, repair, claim or ticket. CSV and PDF of either view. The database checks who reads.
type R = Record<string, unknown>;
export async function CarEarnings({ userId, aal, va, sp, base, bookingBase }: {
  userId: string; aal?: 'aal1' | 'aal2' | null; /** a staff member's function (Finance) */ va?: string; sp: Record<string, string | undefined>;
  /** the page's address, with any ?tab= it needs */ base: string; /** where a booking number links */ bookingBase: string;
}) {
  const month = monthOf(sp.month, torontoToday());
  const car = sp.car && /^[0-9a-f-]{36}$/i.test(sp.car) ? sp.car : null;
  const [path, query] = base.split('?') as [string, string | undefined];
  const keep = Object.fromEntries(new URLSearchParams(query ?? ''));
  const href = (p: Record<string, string | null>) => `${path}?${new URLSearchParams(Object.entries({ ...keep, month, ...(car ? { car } : {}), ...p })
    .filter((e): e is [string, string] => !!e[1])).toString()}`;
  const file = (format: 'csv' | 'pdf') => `/api/staff/car-earnings?${new URLSearchParams({ month, format, ...(car ? { car } : {}), ...(va ? { va } : {}) }).toString()}`;
  const bar = (cars: Array<{ vehicle_id: string; name: string; plate: string | null }> | null) => (
    <form className="row" method="get" action={path} data-testid="ce-pick">
      {Object.entries(keep).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
      <Link prefetch={false} className="btn btn--ghost btn--sm" href={href({ month: shiftMonth(month, -1) })} aria-label="Earlier month">Earlier</Link>
      <div className="field"><label className="label" htmlFor="ce-month">Month</label><select className="input" id="ce-month" name="month" defaultValue={month}>
        {[...Array(24).keys()].map((n) => shiftMonth(monthOf(undefined, torontoToday()), -n)).concat(month).filter((m, i, a) => a.indexOf(m) === i).map((m) => <option key={m} value={m}>{monthName(m)}</option>)}</select></div>
      <Link prefetch={false} className="btn btn--ghost btn--sm" href={href({ month: shiftMonth(month, 1) })} aria-label="Later month">Later</Link>
      {cars && <div className="field"><label className="label" htmlFor="ce-car">Car</label>
        <select className="input" id="ce-car" name="car" defaultValue={car ?? ''}><option value="">All cars</option>
          {cars.map((c) => <option key={c.vehicle_id} value={c.vehicle_id}>{c.name}{c.plate ? ` (${c.plate})` : ''}</option>)}</select></div>}
      <button className="btn btn--ghost btn--sm" type="submit">Show</button>
      <a className="btn btn--ghost btn--sm" href={file('csv')} data-testid="ce-csv">CSV</a>
      <a className="btn btn--ghost btn--sm" href={file('pdf')} target="_blank" rel="noreferrer" data-testid="ce-pdf">PDF</a>
    </form>
  );

  if (!car) {
    const x = await door<AllCars>(userId, 'ops_read', 'car_earnings', { month, ...(va ? { _va: va } : {}) }, aal);
    const t = totals(x.cars);
    return (
      <div className="stack" data-testid="car-earnings-all">
        <PageHead title={`Car earnings, ${monthName(month)}`} purpose={RULE_SHORT} />
        {bar(x.cars.map((c) => ({ vehicle_id: c.vehicle_id, name: c.name, plate: c.plate })).sort((a, b) => a.name.localeCompare(b.name)))}
        <Card title="Every car this month, most kept first" testId="ce-all">
          <Table<R> order="most kept first" rows={x.cars as unknown as R[]} rowKey={(r) => String(r.vehicle_id)} empty="No car had money in or out this month." cols={[
            { key: 'name', label: 'Car', render: (r) => <Link prefetch={false} className="link" href={href({ car: String(r.vehicle_id) })}>{String(r.name)}{r.plate ? ` (${String(r.plate)})` : ''}</Link> },
            { key: 'owner_name', label: 'Owner', render: (r) => String(r.owner_name ?? (r.supply_type === 'company' ? 'Company fleet' : '')) },
            { key: 'bookings', label: 'Bookings', num: true }, { key: 'in_cents', label: 'Money in', num: true, render: (r) => $(r.in_cents) },
            { key: 'owner_share_cents', label: "Owner's share", num: true, render: (r) => $(r.owner_share_cents) },
            { key: 'other_costs_cents', label: 'Other costs', num: true, render: (r) => $(r.other_costs_cents) },
            { key: 'kept_cents', label: 'Kept', num: true, render: (r) => <b>{$(r.kept_cents)}</b> }]} />
          <dl className="pt-dl pt-dl--money" data-testid="ce-all-totals">
            <div><dt>All cars: money in ({t.bookings} bookings)</dt><dd>{$(t.in_cents)}</dd></div>
            <div><dt>{"Owners' shares"}</dt><dd>−{$(t.owner_share_cents)}</dd></div><div><dt>Other costs</dt><dd>−{$(t.other_costs_cents)}</dd></div>
            <div><dt><b>What CarmaCars kept</b></dt><dd><b>{$(t.kept_cents)}</b></dd></div>
            <div><dt className="muted">Of which management fees</dt><dd className="muted">{$(t.management_fee_cents)}</dd></div>
          </dl>
        </Card>
      </div>
    );
  }

  const x = await door<CarMonth>(userId, 'ops_read', 'car_earnings', { month, vehicle: car, ...(va ? { _va: va } : {}) }, aal);
  const m = summarize(x.lines), s = summarize(x.since);
  const keys = [...new Set([...m.rows, ...s.rows].map((r) => `${r.kind}:${r.line}`))];
  const ordered = [...s.rows, ...m.rows.filter((r) => !s.rows.some((q) => q.kind === r.kind && q.line === r.line))];
  const val = (v: typeof m, k: string) => v.rows.find((r) => `${r.kind}:${r.line}` === k)?.cents ?? 0;
  const tie = (l: Line) => (l.source === 'booking' || !l.ref ? null : `${SOURCE_LABEL[l.source]} ${l.ref}`);
  const byBooking = x.bookings.map((b) => ({ ...b, lines: x.lines.filter((l) => l.booking_id === b.booking_id && l.source === 'booking') }));
  const others = x.lines.filter((l) => l.source !== 'booking');
  return (
    <div className="stack" data-testid="car-earnings-car">
      <PageHead kicker={<Link prefetch={false} className="link" href={href({ car: null })}>All cars</Link>}
        title={`${x.car.name}${x.car.plate ? ` (${x.car.plate})` : ''}: ${monthName(month)}`}
        purpose={<>{x.car.owner_name ? <>Owner {x.car.owner_name}. </> : x.car.supply_type === 'company' ? 'Company fleet. ' : ''}{RULE_SHORT}</>} />
      {bar(x.cars)}
      <Card title="Every dollar" testId="ce-summary">
        <div className="adm-table-wrap"><table className="adm-table"><thead><tr><th>Line</th><th className="num">{monthName(month)}</th><th className="num">Since {d(x.added_on)}</th></tr></thead>
          <tbody>
            {(['in', 'out'] as const).flatMap((kind) => [
              ...ordered.filter((r) => r.kind === kind).map((r) => (
                <tr key={`${kind}:${r.line}`} data-testid={`ce-line-${r.line}`}><td>{kind === 'out' ? 'Less ' : ''}{lineLabel(r.line)}</td>
                  <td className="num">{$(val(m, `${kind}:${r.line}`))}</td><td className="num">{$(val(s, `${kind}:${r.line}`))}</td></tr>)),
              <tr key={`t-${kind}`}><td><b>{kind === 'in' ? 'Money in' : 'Money out'}</b></td><td className="num"><b>{$(kind === 'in' ? m.in_cents : m.out_cents)}</b></td>
                <td className="num"><b>{$(kind === 'in' ? s.in_cents : s.out_cents)}</b></td></tr>])}
            <tr data-testid="ce-kept"><td><b>What CarmaCars kept</b></td><td className="num"><b>{$(m.kept_cents)}</b></td><td className="num"><b>{$(s.kept_cents)}</b></td></tr>
            {keys.filter((k) => k.startsWith('memo:')).map((k) => (
              <tr key={k} className="muted"><td>{lineLabel(k.slice(5))}</td><td className="num">{$(val(m, k))}</td><td className="num">{$(val(s, k))}</td></tr>))}
          </tbody></table></div>
      </Card>
      <Card title={`Bookings that ended in ${monthName(month)}`} testId="ce-bookings">
        <Table<R> carOf={false} order="one month's bookings of one car, as on its statement" rows={byBooking as unknown as R[]} rowKey={(r) => String(r.booking_id)} empty="No booking ended this month." cols={[
          { key: 'booking_number', label: 'Booking', render: (r) => <><Link prefetch={false} className="link" href={`${bookingBase}/${encodeURIComponent(String(r.booking_number))}`}>{String(r.booking_number)}</Link>
            {r.in_progress ? <span className="muted"> (not ended yet)</span> : null}{r.insurer ? <span className="muted"> (insurer)</span> : null}</> },
          { key: 'return_at', label: 'Dates', render: (r) => `${d(r.pickup_at)} to ${d(r.return_at)}` },
          { key: 'lines', label: 'Lines', className: 'wrap', render: (r) => (r.lines as Line[]).filter((l) => l.kind !== 'memo').map((l) => `${l.kind === 'out' ? 'less ' : ''}${lineLabel(l.line)} ${$(l.cents)}`).join(', ') },
          { key: 'in', label: 'Money in', num: true, render: (r) => $((r.lines as Line[]).filter((l) => l.kind === 'in').reduce((a, l) => a + l.cents, 0)) },
          { key: 'paid', label: 'Paid', num: true, render: (r) => $((r.lines as Line[]).filter((l) => l.line === 'paid' || l.line === 'deposit_applied').reduce((a, l) => a + l.cents, 0)) },
          { key: 'owing', label: 'Still owed', num: true, render: (r) => $((r.lines as Line[]).find((l) => l.line === 'owing')?.cents ?? 0) },
          { key: 'stmt', label: 'Statement', render: (r) => String((r.lines as Line[]).find((l) => l.line === 'owner_share')?.note ?? '') }]} />
      </Card>
      <Card title="Other money in and out this month" testId="ce-others">
        <Table<R> carOf={false} order="one car's money lines, as in the file" rows={others as unknown as R[]} rowKey={(r) => `${String(r.source)}:${String(r.source_id)}:${String(r.line)}`} empty="No other money this month." cols={[
          { key: 'on_date', label: 'Date', render: (r) => d(r.on_date) }, { key: 'line', label: 'Line', render: (r) => `${r.kind === 'out' ? 'Less ' : ''}${lineLabel(String(r.line))}` },
          { key: 'ref', label: 'Tied to', render: (r) => <>{tie(r as unknown as Line)}{r.booking_number ? <>, booking <Link prefetch={false} className="link" href={`${bookingBase}/${encodeURIComponent(String(r.booking_number))}`}>{String(r.booking_number)}</Link></> : null}</> },
          { key: 'note', label: 'Note', className: 'wrap' }, { key: 'cents', label: 'Amount', num: true, render: (r) => $(r.cents) }]} />
      </Card>
    </div>
  );
}

