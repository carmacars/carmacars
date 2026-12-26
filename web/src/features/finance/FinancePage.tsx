import { Tabs, PageHead } from '@/features/admin/ui';
import { FinanceOverview } from './FinanceOverview';
import { BankImport } from './BankImport';
import { BankLines } from './BankLines';
import { FeedSync } from './FeedSync';
import { QuickPayment } from './QuickPayment';
import { InvoicesHub } from './InvoicesHub';
import { Unmatched, type UnmatchedView } from './Unmatched';
import { MoneySync, type MoneySyncState } from './MoneySync';
import { GeneralInvoices } from './GeneralInvoices';
import { WalletStrip } from '@/features/payouts/WalletStrip';
import type { BankLinesView, Dashboard } from './model';

// Release 49 (3480): the one Finance page for Admin (Company > Finance) and the Finance role (Money > Finance): the same
// screens, the same database checks (the owner: every Admin upgrade reaches the matching staff portal). REQ-976 to 978
// (the co-owner doc 2 group E): Record a payment with its split and proof, Unmatched payments, invoices to anyone, the monthly sync.
export type FinanceTab = 'overview' | 'bank' | 'record' | 'invoices' | 'unmatched';
export function FinancePage({ tab, dash, lines, base, bookingBase, invoices, unmatched, sync, me, sp, userId, aal }: {
  tab: FinanceTab; invoices?: { owner: Array<Record<string, unknown>>; insurer: Array<Record<string, unknown>> | null } | null; dash: Dashboard | null; lines: BankLinesView | null; base: '/admin' | '/staff'; bookingBase: string;
  unmatched: UnmatchedView | null; sync: MoneySyncState | null; me: string; sp: Record<string, string | undefined>; userId: string; aal?: 'aal1' | 'aal2' | null;
}) {
  const page = `${base}/finance`;
  const open = lines?.counts.unmatched ?? 0;
  const waiting = (unmatched?.counts.manual ?? 0) + (unmatched?.counts.airwallex ?? 0);
  const at = (t: FinanceTab) => (t === 'overview' ? page : `${page}?tab=${t}`);
  return (<>
    <PageHead title="Finance" purpose="Cash, money in and out, HST and the bank lines.">
      {lines && lines.provider !== 'file' ? <FeedSync provider={lines.provider} /> : null}
    </PageHead>
    <Tabs label="Finance" current={at(tab)} items={[[page, 'Overview'], [at('record'), 'Record a payment'], [at('unmatched'), 'Unmatched', waiting], [at('invoices'), 'Invoices'], [at('bank'), 'Bank lines', open]]} />
    {base === '/admin' && tab === 'overview' ? <WalletStrip /> : null}
    {sync && tab === 'overview' ? <MoneySync s={sync} page={page} /> : null}
    {tab === 'record' ? <QuickPayment bookingBase={bookingBase} refresh={page} staff={unmatched?.staff ?? []} me={me} booking={sp.booking} />
      : tab === 'unmatched' && unmatched ? <Unmatched v={unmatched} page={page} admin={base === '/admin'} />
      : tab === 'invoices' ? (<>
        <GeneralInvoices userId={userId} aal={aal} base={`${page}?tab=invoices`} sp={sp} />
        {sp.invoice || sp.new === '1' ? null : <InvoicesHub owner={invoices?.owner ?? []} insurer={invoices?.insurer ?? null} bookingBase={bookingBase} admin={base === '/admin'} />}
      </>) : tab === 'bank' && lines ? (<>
        <BankImport accounts={lines.accounts} refresh={page} />
        <BankLines v={lines} page={page} />
      </>) : dash ? <FinanceOverview d={dash} base={base} bookingBase={bookingBase} /> : null}
  </>);
}
