import { SortBar, SortedItems } from '@/components/portal-ui/SortedList';
import type { ReactNode } from 'react';
import Link from '@/components/Link';
import { money } from '@/lib/format';
import { day, monthOf } from '@/features/owner/Blocks';
import { DocumentList, DocumentRow, StatCard } from '@/components/portal-ui';
import { PortalTabs } from '@/features/portal-nav/PortalTabs';
import { LEDGER } from '@/features/app-words/owner-money';
import { foldLines, leftOf, moneyLines, moneyNumbers, type MoneyLine, type LedgerHome, type MoneyKind, type MoneyLinks } from './ledger';
import { invoiceStatus, invoiceTitle, type OwnerMonthToDate } from '@/features/owner/types';

const PAY_FIRST = 'invoices to pay first, then the newest';
// REQ-1175: the one owner money view. The owner's Money page and Admin's owner page (tab Money) both render it, so the two
// always show the same three numbers and the same lines.
export function OwnerMoneyView({ home, mtd, links, base, show, nofees = false, children }: {
  home: LedgerHome; mtd: OwnerMonthToDate | null; links: MoneyLinks; base: string; show: MoneyKind | 'all'; nofees?: boolean; children?: ReactNode;
}) {
  const n = moneyNumbers(home, mtd);
  const { first, older } = foldLines(moneyLines(home, links, show).filter((l) => !(nofees && l.kind === 'billed')));
  const lines = [...first, ...older];
  const sep = base.includes('?') ? '&' : '?';
  const kinds = (['all', 'earned', 'billed', 'paid'] as const).filter((k) => !(nofees && k === 'billed'));
  return (
    <>
      <div className={`pu-stats${nofees ? '' : ' pu-stats--3'}`} data-testid="owner-money-numbers">
        <StatCard card label={n.earned.final ? LEDGER.earnedFinal : LEDGER.earned} value={n.earned.cents ?? LEDGER.onStatement} format="cents" testId="money-earned"
          sub={n.earned.cents !== null && !n.earned.final ? LEDGER.provisional : undefined} />
        {!nofees && <StatCard card label={LEDGER.billed} value={n.billed.cents} format="cents" testId="money-billed" sub={LEDGER.open(n.billed.count)} />}
        <StatCard card label={LEDGER.receive} value={n.receive.cents ?? day(n.receive.date)} format="cents" testId="money-receive"
          sub={LEDGER.payout(n.receive.state, day(n.receive.date))} />
      </div>
      {children}
      <PortalTabs label={LEDGER.listLabel} testId="money-show" current={show}
        tabs={kinds.map((k) => ({ key: k, href: k === 'all' ? base : `${base}${sep}show=${k}`, label: LEDGER.show[k] }))} />
      {lines.length ? (
        <><SortBar list="owner-ledger" order={PAY_FIRST} rows={lines} /><DocumentList testId="owner-money-lines" label={LEDGER.listLabel}>
          <SortedItems list="owner-ledger" order={PAY_FIRST} rows={lines} fold={first.length} foldId="owner-money-older">{(l) => <MoneyLineRow key={l.key} l={l} />}</SortedItems></DocumentList></>
      ) : <p className="pt-empty muted">{LEDGER.empty}</p>}
    </>
  );
}

function MoneyLineRow({ l }: { l: MoneyLine }) {
  const left = leftOf(l);
  return (
    <DocumentRow testId={l.invoice ? 'invoice-row' : 'money-line'} dataAttrs={{ 'data-kind': l.kind, ...(l.invoice ? { 'data-invoice': l.number } : {}) }} href={l.href} badge={LEDGER.badge[l.kind]} accent={l.due}
      title={l.kind === 'earned' ? `${l.number} · ${monthOf(l.title)}` : l.invoice ? `${l.number} · ${invoiceTitle({ kind: l.invoice.kind ?? '', period_month: l.invoice.period_month ?? null, title: l.invoice.title }, monthOf)}` : LEDGER.payoutKind[l.title] ?? l.title.replace(/_/g, ' ')}
      meta={<><span>{day(l.date)}</span>{l.invoice && <span>{l.invoice.vehicle_name}</span>}{left !== null && <span data-testid="invoice-left">{LEDGER.left(money(left, { cents: true }))}</span>}</>} amount={`${l.kind === 'billed' ? '-' : ''}${money(l.cents, { cents: true })}`}
      status={l.invoice ? <span className={`badge ${invoiceStatus({ ...l.invoice, pending: !!l.invoice.pending }).badge}`} data-testid="invoice-status">{invoiceStatus({ ...l.invoice, pending: !!l.invoice.pending }).label}</span>
        : <span className={`badge ${l.status === 'paid' ? '' : 'badge--outline'}`}>{LEDGER.status[l.status] ?? l.status.replace(/_/g, ' ')}</span>}
      action={l.due ? <Link className="btn btn--primary btn--sm" href={l.href}>{LEDGER.payNow}</Link> : undefined} />
  );
}
