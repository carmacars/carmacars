import Link from '@/components/Link';
import { Fragment, isValidElement, type ReactNode } from 'react';
import { money } from '@/lib/format';
import { when } from '@/features/agreement/model';
import { CarFilterBar } from '@/features/car-picker/CarFilter';
import { carRefs } from '@/features/car-picker/model';
import { LISTS, type ListId } from '@/lib/lists';
import { listFields, sortOptions, valuesOf } from '@/lib/sort';
import { CarRows, SortedBody, SortSelect } from './SortTable';
import { FocusRow } from './FocusRow';

// The admin portal's server-rendered pieces: dense tables, tabs, tiles, badges. Same tokens as the
// portals (portal.css, owner.css, admin.css); money and times exactly as the database stored them.
export type Col<T> = { key: string; label: string; num?: boolean; render?: (r: T) => ReactNode; className?: string };

/** REQ-1336: a table says how it is ordered. `list`: newest first by that list's date (src/lib/lists.ts), with a Sort control
 *  remembered per person. `order`: why the page's own order stays (a ranking, a schedule, line items). Both: it opens in the
 *  page's order and the control still offers the others. */
type Order = { list: ListId; order?: string } | { list?: undefined; order: string };

/** How many characters a cell shows, as far as they can be read before it is drawn (a part that draws itself counts for nothing). */
const chars = (n: ReactNode): number => typeof n === 'string' || typeof n === 'number' ? String(n).length : Array.isArray(n) ? n.reduce((t: number, x: ReactNode) => t + chars(x), 0)
  : isValidElement<{ children?: ReactNode }>(n) && (typeof n.type === 'string' || n.type === Fragment) ? chars(n.props.children) : 0;
/** REQ-1516: a cell with a sentence in it may take a second line, so a long text never pushes the last column (the buttons) out of sight. */
function cell<T extends Record<string, unknown>>(c: Col<T>, r: T) {
  const shown = c.render ? c.render(r) : fmt(r[c.key]);
  const name = [c.num ? 'num' : chars(shown) > 26 ? 'long' : '', c.className ?? '', c.key === 'act' ? 'act' : ''].filter(Boolean).join(' ');
  return <td key={c.key} role="cell" data-label={c.label} className={name || undefined}>{shown}</td>;
}

export function Table<T extends Record<string, unknown>>({ cols, rows, empty = 'Nothing here yet.', caption, rowKey, testId, list, order, focus, carOf, limit }: {
  cols: Array<Col<T>>; rows: T[]; empty?: string; caption?: string; rowKey?: (r: T, i: number) => string; testId?: string;
  /** r48: the key of the row an alert opened (?job=, ?slot=, ...): marked and scrolled into view */
  focus?: string | null;
  /** REQ-1356: the car of a row whose own fields do not say it (carRef reads vehicle_id, the booking or the row's id); false: no car filter */
  carOf?: ((r: T) => string | null) | false;
  /** a long list shows this many rows first, the rest behind Show all */
  limit?: number;
} & Order) {
  if (!rows.length) return <>{carOf === false ? null : <CarFilterBar refs={[]} />}<p className="adm-empty" data-testid={testId ? `${testId}-empty` : undefined}>{empty}</p></>;
  const fields = list && rows.length > 1 ? listFields(rows, LISTS[list]) : null;
  const dated = fields ? sortOptions(fields) : [];
  const options = dated.length && order ? ['usual' as const, ...dated] : dated;
  const def = order ? 'usual' : 'newest';
  const cars = carOf === false ? null : carOf ? rows.map(carOf) : carRefs(rows);
  const keyOf = (r: T, i: number) => (rowKey ? rowKey(r, i) : String(r.id ?? i));
  const mark = (r: T, i: number) => (focus && keyOf(r, i) === focus ? { className: 'is-focus', 'data-focus-row': '' } : {});
  // the row an alert opened must be there to scroll to
  const cut = focus || limit === undefined || rows.length <= limit ? undefined : limit;
  const items = options.length && fields ? rows.map((r, i) => ({ k: keyOf(r, i), v: valuesOf(r, fields), node: (
    <tr role="row" {...mark(r, i)}>
      {cols.map((c) => cell(c, r))}
    </tr>) })) : null;
  const plain = items ? null : rows.map((r, i) => (
          <tr key={keyOf(r, i)} role="row" {...mark(r, i)}>
            {cols.map((c) => cell(c, r))}
          </tr>));
  return (
    <>
    {(items || cars) && <div className="adm-sortbar">{cars && <CarFilterBar refs={cars} />}{items && <SortSelect list={list!} options={options} def={def} />}</div>}
    <div className="table-scroll adm-scroll" tabIndex={0} role="region" aria-label={caption ?? 'Table'}>
      {/* on a phone each row is a card with its column names (admin.css, .adm-table--cards); the roles keep it a table */}
      <table className="adm-table adm-table--dense adm-table--cards" role="table" data-testid={testId}>
        {caption && <caption className="vh">{caption}</caption>}
        <thead role="rowgroup"><tr role="row">{cols.map((c) => <th key={c.key} role="columnheader" scope="col" className={c.num ? 'num' : undefined}>{c.label}</th>)}</tr></thead>
        {items ? <SortedBody items={items} cars={cars} list={list!} options={options} def={def} limit={cut} cols={cols.length} />
          : <tbody role="rowgroup">{plain && (cars || cut) ? <CarRows cars={cars} fold={cut} cols={cols.length}>{plain}</CarRows> : plain}</tbody>}
      </table>
    </div>
    {focus && rows.some((r, i) => keyOf(r, i) === focus) ? <FocusRow /> : null}
    </>
  );
}

export function fmt(v: unknown): ReactNode {
  if (v === null || v === undefined || v === '') return <span className="muted">none</span>;
  if (typeof v === 'boolean') return v ? 'Yes' : 'No';
  if (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(v)) return when(v);
  if (typeof v === 'object') return <span className="pt-mono">{JSON.stringify(v)}</span>;
  return String(v);
}

export const $ = (c: unknown) => (c === null || c === undefined ? '' : money(Number(c), { cents: true }));
export const t = (iso: unknown) => (typeof iso === 'string' ? when(iso) : '');
export const d = (iso: unknown) => (typeof iso === 'string' ? when(iso.length === 10 ? `${iso}T12:00:00Z` : iso, false) : '');
export const label = (s: unknown) => (typeof s === 'string' ? s.replace(/_/g, ' ') : '');
/** 0324: waits in one humane format everywhere ("6 days", "3 h", "12 min") */
export { waitWords as ago } from '@/components/portal-ui/time';

const TONE: Record<string, string> = {
  requested: 'adm-b--wait', offered: 'adm-b--amber', pending_payment: 'adm-b--dark', confirmed: 'adm-b--dark', on_rent: 'adm-b--red',
  returned: 'adm-b--grey', closed: 'adm-b--light', cancelled: 'adm-b--light', expired: 'adm-b--light', declined: 'adm-b--light', no_show: 'adm-b--light',
  failed: 'adm-b--red', succeeded: 'adm-b--dark', paid: 'adm-b--dark', approved: 'adm-b--dark', draft: 'adm-b--wait', sent: 'adm-b--amber',
  pending_approval: 'adm-b--amber', awaiting_signature: 'adm-b--amber', published: 'adm-b--dark', needs_review: 'adm-b--amber', open: 'adm-b--wait', done: 'adm-b--light', hidden: 'adm-b--light'
};
export function Badge({ s, children }: { s: string; children?: ReactNode }) {
  const text = s === 'pending_payment' ? 'accepted, payment due' : label(s);
  return <span className={`adm-b ${TONE[s] ?? ''}`} data-status={s}>{children ?? (text.charAt(0).toUpperCase() + text.slice(1))}</span>;
}

export function Tabs({ items, current, label: aria = 'Sections' }: { items: Array<[string, string, number?]>; current: string; label?: string }) {
  return (
    <nav className="adm-tabs" aria-label={aria}>
      {items.map(([href, text, n]) => (
        <Link prefetch={false} scroll={false} key={href} href={href} aria-current={href === current ? 'page' : undefined}>{text}{n ? <span className="pt__count">{n}</span> : null}</Link>
      ))}
    </nav>
  );
}

export function Tiles({ items }: { items: Array<{ k: string; v: ReactNode; sub?: ReactNode; href?: string; warn?: boolean }> }) {
  return (
    <div className="adm-tiles">
      {items.map((i) => {
        const body = <><span className="adm-tile__k">{i.k}</span><b className="adm-tile__v">{i.v}</b>{i.sub ? <span className="adm-tile__s">{i.sub}</span> : null}</>;
        return i.href ? <Link prefetch={false} key={i.k} href={i.href} className={`adm-tile${i.warn ? ' is-warn' : ''}`}>{body}</Link> : <div key={i.k} className={`adm-tile${i.warn ? ' is-warn' : ''}`}>{body}</div>;
      })}
    </div>
  );
}

export function Card({ title, children, aside, id, testId, tone, guide }: { title: ReactNode; children: ReactNode; aside?: ReactNode; id?: string; testId?: string; tone?: 'next' | 'warn'; /** Guide me's data-guide name */ guide?: string }) {
  const hid = id ?? (typeof title === 'string' ? `c-${title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}` : undefined);
  return (
    <section className={`pt-card adm-card${tone === 'next' ? ' pt-card--next' : tone === 'warn' ? ' adm-card--warn' : ''}`} aria-labelledby={hid} data-testid={testId} data-guide={guide}>
      <div className="pt-card__head"><h2 className="d4" id={hid}>{title}</h2>{aside}</div>
      {children}
    </section>
  );
}

/** The page header: kicker, title, what the page is for in one line (purpose), then the page's actions. */
export function PageHead({ title, kicker, purpose, children, record }: { title: ReactNode; kicker?: ReactNode; purpose?: ReactNode; children?: ReactNode; /** the title names a person, a car or a claim: the app keeps it under its bar, which says only "Renter" */ record?: boolean }) {
  return (
    <header className={`adm-head${record ? ' adm-head--record' : ''}`} data-guide="page-head">
      <div className="adm-head__text">{kicker && <p className="pt-kicker">{kicker}</p>}<h1 className="d3">{title}</h1>{purpose && <p className="small muted adm-head__purpose">{purpose}</p>}</div>
      {children && <div className="adm-head__actions">{children}</div>}
    </header>
  );
}

export function Kv({ rows }: { rows: Array<[string, ReactNode]> }) {
  return <dl className="pt-dl adm-kv">{rows.filter(([, v]) => v !== null && v !== undefined && v !== '').map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>;
}

export const bookingHref = (n: unknown) => `/admin/bookings/${encodeURIComponent(String(n))}`;
export function BookingLink({ n }: { n: unknown }) {
  return n ? <Link prefetch={false} className="link" href={bookingHref(n)}>{String(n)}</Link> : <span className="muted">none</span>;
}

/** Filter links that keep the rest of the query string. */
export function Filters({ base, name, value, options, sp }: { base: string; name: string; value: string; options: Array<[string, string]>; sp?: Record<string, string | undefined> }) {
  const href = (v: string) => {
    // a base may carry its own query (?tab=...): merged, never appended as a second "?" (the hiring filters, 0173)
    const [path = base, own = ''] = base.split('?');
    const q = new URLSearchParams(Object.entries(sp ?? {}).filter(([k, x]) => k !== name && x) as Array<[string, string]>);
    for (const [k, x] of new URLSearchParams(own)) q.set(k, x);
    if (v) q.set(name, v);
    const s = q.toString();
    return s ? `${path}?${s}` : path;
  };
  return (
    <nav className="adm-filters" aria-label={`Filter by ${name.replace(/_/g, ' ')}`}>
      {options.map(([v, l]) => <Link prefetch={false} scroll={false} key={v || 'all'} href={href(v)} aria-current={value === v ? 'page' : undefined}>{l}</Link>)}
    </nav>
  );
}

export function Search({ action, value, placeholder = 'Search' }: { action: string; value?: string; placeholder?: string }) {
  return (
    // an action with its own query (a merged page's tab, r27) keeps it: a GET form drops the action's query
    <form className="adm-search" action={action.split('?')[0]} role="search">
      {[...new URLSearchParams(action.split('?')[1] ?? '')].map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
      <label className="vh" htmlFor="adm-q">{placeholder}</label>
      <input className="input" id="adm-q" name="q" type="search" defaultValue={value} placeholder={placeholder} data-shortcut="/" />
      <button className="btn btn--ghost btn--sm" type="submit">Search</button>
    </form>
  );
}

