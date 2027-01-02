import { pageMeta } from '@/features/seo/meta';
import { vaPage } from '@/server/va';
import { door } from '@/server/door';
import { tabOf } from '@/features/admin/hubs';
import { PaymentsView } from '@/features/money/PaymentsView';
import { ledgerFilters, torontoToday, type Ledger } from '@/features/money/ledger';
import { ToHandle } from './ToHandle';
import { Reconciliation } from '@/features/money/Reconciliation';
import { Deposits, Payments, Refunds } from './Lists';
import { PartnerInvoices } from '@/features/partner-invoices/PartnerInvoices';
import { ProfitExtras } from '@/features/profit-extras/ProfitExtras';
import { CarEarnings } from '@/features/car-earnings/CarEarnings';
import { CountdownTable } from '@/features/deposit-review/Countdowns';
import type { Countdowns } from '@/features/deposit-review/model';
import { PageHead } from '@/features/admin/ui';
import { GiftCardsAdmin, type GiftAdminData } from '@/features/gift-cards/GiftCardsAdmin';
import type { GiftCardRow } from '@/features/gift-cards/model';

export const dynamic = 'force-dynamic';
export const metadata = pageMeta({ title: 'Money', path: '/staff/money', noindex: true, description: 'Money to handle, payments by day, every payment, refunds, deposits and the processor payouts.' });

const TABS = ['handle', 'countdowns', 'day', 'payments', 'refunds', 'deposits', 'reconciliation', 'kickbacks', 'earnings', 'partners', 'gift'] as const;

// Finance > Money (r27 consolidation: Admin's merged Payments for the finance role, the owner: "every Admin upgrade
// reaches each staff role's portal"): To handle, By day (with the quick ranges), All payments, Refunds, Deposits and
// Reconciliation, the tab row of the page group (features/admin/hubs.ts STAFF_HUBS). /staff/payments and
// /staff/reconciliation redirect to their tabs. Finance only; the database checks every read and action.
export default async function Money({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const [ctx, sp] = await Promise.all([vaPage('/staff/money', ['finance']), searchParams]);
  const tab = tabOf(TABS, sp.tab);
  const one = (k: string) => (typeof sp[k] === 'string' ? (sp[k] as string) : undefined);
  if (tab === 'day') {
    const l = await door<Ledger>(ctx.user.id, 'ops_read', 'payments_ledger', { ...ledgerFilters(sp, torontoToday()), _va: ctx.fn }, ctx.aal);
    return <PaymentsView l={l} base="/staff/money?tab=day" bookingBase="/staff/bookings" />;
  }
  // r49 (3600): gift cards and the liability outstanding (Finance reads; an Admin issues and voids)
  if (tab === 'gift') {
    const card = one('card');
    const [g, h] = await Promise.all([door<GiftAdminData>(ctx.user.id, 'ops_read', 'gift_cards', { q: one('q'), status: one('status'), _va: ctx.fn }, ctx.aal),
      card && /^[0-9a-f-]{36}$/.test(card) ? door<GiftCardRow & { history: NonNullable<GiftCardRow['history']> }>(ctx.user.id, 'ops_read', 'gift_card_history', { id: card, _va: ctx.fn }, ctx.aal).catch(() => null) : Promise.resolve(null)]);
    return <GiftCardsAdmin data={{ ...g, can_issue: false }} base="/staff/money?tab=gift" history={h} sp={{ q: one('q'), status: one('status') }} />;
  }
  // r35 part RR (1010): the time left on each deposit hold, deposit return and plan payment
  if (tab === 'countdowns') {
    const c = await door<Countdowns>(ctx.user.id, 'ops_read', 'finance_countdowns', { sort: one('sort'), _va: ctx.fn }, ctx.aal);
    return <><PageHead title="Countdowns" purpose="Red within 24 hours or late, amber within 48." />
      <CountdownTable c={c} base="/staff/money?tab=countdowns" bookingBase="/staff/bookings" /></>;
  }
  if (tab === 'payments') return <Payments ctx={ctx} status={one('status')} sort={one('sort')} />;
  if (tab === 'refunds') return <Refunds ctx={ctx} status={one('status')} sort={one('sort')} />;
  if (tab === 'deposits') return <Deposits ctx={ctx} sort={one('sort')} />;
  // 0547: invoices to partners (body shops, tow trucks, storage) and the money they send
  // r29 (0581): kickbacks and repair costs for the business, by owner and by car
  if (tab === 'kickbacks') return <><PageHead title="Kickbacks and repairs" /><ProfitExtras userId={ctx.user.id} aal={ctx.aal} level="business" sp={Object.fromEntries(['from', 'to'].map((k) => [k, one(k)]))} base="/staff/money?tab=kickbacks" carLink={(v) => `/staff/vehicles/${v}`} /></>;
  // REQ-974 (7530): every dollar per car and month, as Admin has it
  if (tab === 'earnings') return <CarEarnings userId={ctx.user.id} aal={ctx.aal} va={ctx.fn} sp={{ month: one('month'), car: one('car') }} base="/staff/money?tab=earnings" bookingBase="/staff/bookings" />;
  if (tab === 'partners') return <PartnerInvoices userId={ctx.user.id} aal={ctx.aal} base="/staff/money?tab=partners" sp={Object.fromEntries(['invoice', 'claim', 'partner'].map((k) => [k, one(k)]))} />;
  if (tab === 'reconciliation') return <Reconciliation read={ctx.read} userId={ctx.user.id} aal={ctx.aal} month={one('month')} base="/staff/money" footer="Anything still unmatched at the closing check goes to an Admin." />;
  return <ToHandle ctx={ctx} />;
}
