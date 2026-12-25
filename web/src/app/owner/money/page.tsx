import { pageMeta } from '@/features/seo/meta';
import { More, ChromePageHeader } from '@/features/portal/Chrome';
import { ownerMonthToDate, requireOwner } from '@/server/owner/data';
import { FleetLeaseCard } from '@/features/owner/FleetLeaseCard';
import { MONEY, LEDGER } from '@/features/app-words/owner-money';
import { OwnerMoneyView } from '@/features/owner-money/OwnerMoneyView';
import { OWNER_LINKS, showOf } from '@/features/owner-money/ledger';
import { payoutWaitingOn } from '@/features/owner/insights';
import { PayoutWaiting } from '@/features/owner/PayoutWaiting';
import { PayoutChoiceCard } from '@/features/owner/PayoutChoice';
import { CombineMyInvoices } from '@/features/owner/CombineInvoices';
import { MonthToDate } from '@/features/owner/MonthToDate';
import { OwnerExtras } from '@/features/profit-extras/OwnerExtras';

export const dynamic = 'force-dynamic';
export const metadata = pageMeta({ title: 'Money', path: '/owner/money', noindex: true, description: 'What you earned, what we billed and what you receive.' });

// REQ-1175 (Dec 18): one money page. Three numbers (earned this month, billed and still open, what you receive next) and
// one list of every statement, invoice and payout (features/owner-money). The old tabs (?tab=statements, payouts,
// invoices) open the list filtered; /owner/statements, /owner/payouts and /owner/invoices redirect here (OWNER_MOVED).
// A partner rental company and a fleet supplier (0710) pay no fees, so they have no billed number or lines.
export default async function OwnerMoney({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const [ctx, sp] = await Promise.all([requireOwner('/owner/money'), searchParams]);
  const { user, home } = ctx;
  const nofees = home.kind === 'partner' || !!home.fleet_supplier;
  if (home.partner?.payout_basis === 'purchase') return (
    <><ChromePageHeader title={MONEY.title} /><div className="pt-empty" data-testid="partner-per-rental"><p className="d4">{LEDGER.purchase[0]}</p><p className="muted">{LEDGER.purchase[1]}</p></div></>
  );
  const mtd = await ownerMonthToDate(user);
  const waiting = payoutWaitingOn(home);
  return (
    <>
      <ChromePageHeader title={MONEY.title} />
      <PayoutWaiting steps={waiting} />
      {home.fleet_lease && <FleetLeaseCard lease={home.fleet_lease} />}
      <OwnerMoneyView home={home} mtd={mtd} links={OWNER_LINKS} base="/owner/money" show={showOf(sp)} nofees={nofees}>
        {!nofees && home.payout_choice && <PayoutChoiceCard c={home.payout_choice} needed={waiting.some((s) => s.code === 'invoice_choice')} />}
        {!nofees && <CombineMyInvoices count={home.combinable ?? 0} />}
        <More summary={LEDGER.monthSoFar} testId="owner-money-mtd"><MonthToDate m={mtd} /><OwnerExtras userId={user.id} /></More>
      </OwnerMoneyView>
    </>
  );
}
