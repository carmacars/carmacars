import Link from '@/components/Link';
import { InfoTip } from '@/components/InfoTip';
import type { ReactNode } from 'react';
import { money } from '@/lib/format';
import { AWAITING_SIGNATURE, STATUS } from './status';
import type { BookingStatus, Line, OfferLine } from './types';
import { deliveryWords, type LegDetail } from '@/features/delivery/words';

// Server-rendered pieces of the portal. Money is shown exactly as the database stored it.
export function StatusBadge({ s, awaiting = false }: { s: BookingStatus; awaiting?: boolean }) {
  // a rental staff added by hand is confirmed before the renter signs (0051): awaiting signature until then
  if (awaiting && s === 'confirmed') return <span className="badge badge--red" data-testid="status-badge">{AWAITING_SIGNATURE.label}</span>;
  return <span className={`badge ${STATUS[s].badge}`} data-testid="status-badge">{STATUS[s].label}</span>;
}

export function Back({ href, children }: { href: string; children: ReactNode }) {
  return <Link className="pt-back" href={href}><span aria-hidden="true">←</span> {children}</Link>;
}

type AnyLine = Pick<Line, 'charge_type' | 'description' | 'amount_cents'> | OfferLine;
const baseLabel = (l: AnyLine) => String(('description' in l && l.description) || ('label' in l && l.label) || l.charge_type.replace(/_/g, ' ')).replace(/\s*\((daily|the daily)[^)]*\)$/, '');
// 1403: a delivery or pickup line says its distance and what the base includes
export const priceLabel = (l: AnyLine) => {
  const words = (l.charge_type === 'delivery' || l.charge_type === 'pickup') && 'detail' in l ? deliveryWords((l as { detail?: LegDetail | null }).detail) : undefined;
  return words ? `${baseLabel(l)} (${words})` : baseLabel(l);
};

/** The charges, then what comes off them: a discount never stands above the price it lowers. */
export const chargesFirst = <T extends { amount_cents: number }>(lines: T[]): T[] => [...lines.filter((l) => l.amount_cents >= 0), ...lines.filter((l) => l.amount_cents < 0)];

export function PriceBreakdown({ lines, hst, total, totalLabel = 'Total due now', insurer, deposit, depositNote }: { lines: AnyLine[]; hst: number; total: number; totalLabel?: string; insurer?: number; deposit?: number; depositNote?: string }) {
  return (
    <div className="stack">
      <dl className="pt-dl pt-dl--money" data-testid="price-breakdown">
        {chargesFirst(lines).map((l, i) => <div key={i}><dt>{priceLabel(l)}</dt><dd>{money(l.amount_cents, { cents: true })}</dd></div>)}
        <div><dt>HST</dt><dd>{money(hst, { cents: true })}</dd></div>
        {insurer ? <div><dt>Billed to your insurer</dt><dd>{money(-insurer, { cents: true })}</dd></div> : null}
        <div><dt><b>{totalLabel}</b></dt><dd className="pt-total" data-testid="total-due">{money(total, { cents: true })}</dd></div>
      </dl>
      {depositNote ? <p className="small muted">{depositNote}</p>
        : deposit ? <p className="small muted">Refundable deposit of {money(deposit)} is a hold on the day of pickup, not today.</p> : null}
    </div>
  );
}

// a row's third value (Release 21b): the key of its "i" (src/features/info/text.ts)
export function Dl({ rows }: { rows: Array<[string, ReactNode] | [string, ReactNode, string]> }) {
  return <dl className="pt-dl">{rows.filter(([, v]) => v !== null && v !== undefined && v !== '').map(([k, v, info]) => <div key={k}><dt>{k}{info && <InfoTip k={info} topic={k} />}</dt><dd>{v}</dd></div>)}</dl>;
}

export const placeText = (place: string | null, method: string, pickup: boolean) =>
  `${place ?? 'Our location'}${pickup ? (method === 'delivered' ? ' (we deliver)' : '') : (method === 'picked_up' ? ' (we collect)' : '')}`;
