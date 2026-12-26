'use client';
import { money } from '@/lib/format';

// Bookings by channel (migration 0167): a bar per channel, requests in grey with the bookings inside them, and the
// figures in a table for screen readers and anyone who wants them. No library: CSS widths.
// A client part so the app gets its figures and draws them itself (src/ui/clients/marketing/ChannelChart.tsx).
export interface ChannelRow { channel: string; label: string; requests: number; bookings: number; revenue_cents: number; conversion_bps: number }

export function ChannelChart({ rows }: { rows: ChannelRow[] }) {
  const max = Math.max(1, ...rows.map((r) => r.requests));
  if (!rows.length) return <p className="small muted" data-testid="ads-chart-empty">No requests in these dates yet.</p>;
  return (
    <figure className="channel-chart" data-testid="ads-chart" style={{ margin: 0 }}>
      <ul aria-hidden="true" style={{ listStyle: 'none', margin: 0, padding: 0, display: 'grid', gap: '0.5rem' }}>
        {rows.map((r) => (
          <li key={r.channel} style={{ display: 'grid', gridTemplateColumns: 'minmax(6rem, 11rem) minmax(0, 1fr) 4.5rem', gap: '0.75rem', alignItems: 'center' }}>
            <span className="small" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{r.label}</span>
            <span style={{ position: 'relative', display: 'block', height: '1.4rem', background: 'var(--grey-100)', borderRadius: 'var(--r-1)' }}>
              <span style={{ position: 'absolute', inset: '0 auto 0 0', width: `${(r.requests / max) * 100}%`, background: 'var(--grey-300)', borderRadius: 'var(--r-1)' }} />
              <span style={{ position: 'absolute', inset: '0 auto 0 0', width: `${(r.bookings / max) * 100}%`, background: 'var(--black)', borderRadius: 'var(--r-1)' }} />
            </span>
            {/* beside the bar: on it, the words were black on the black of a full bar */}
            <span className="small num" style={{ whiteSpace: 'nowrap', textAlign: 'right' }}>{r.bookings} of {r.requests}</span>
          </li>))}
      </ul>
      <figcaption className="small muted" style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem 1.25rem', marginTop: '0.5rem' }}>
        <span><i aria-hidden="true" style={{ display: 'inline-block', width: '0.8rem', height: '0.8rem', marginRight: '0.35rem', background: 'var(--grey-300)' }} />Requests</span>
        <span><i aria-hidden="true" style={{ display: 'inline-block', width: '0.8rem', height: '0.8rem', marginRight: '0.35rem', background: 'var(--black)' }} />Bookings</span>
      </figcaption>
      {/* the chart's numbers for a screen reader: hidden in a 1px box (a table grows to its content, so it is not hidden itself) */}
      <div className="vh"><table className="adm-table small" data-testid="ads-chart-table"><caption>Requests and bookings by channel</caption>
        <thead><tr><th scope="col">Channel</th><th scope="col">Requests</th><th scope="col">Bookings</th><th scope="col">Revenue</th></tr></thead>
        <tbody>{rows.map((r) => <tr key={r.channel}><td>{r.label}</td><td>{r.requests}</td><td>{r.bookings}</td><td>{money(r.revenue_cents, { cents: true })}</td></tr>)}</tbody></table></div>
    </figure>
  );
}
