import 'server-only';
import { OWNER_MONEY } from '@/features/mobile-api/routes/owner-money';
import { env } from '@/lib/env';
import type { OwnerInvoiceRow } from '@/features/owner/types';
import type { OwnerRewards } from '@/features/owner-rewards/model';
import type { Extras } from '@/features/profit-extras/model';
import type { AreaHandlers, Ctx } from '../routes';
import { fail, me, ok } from '../util';

// Handlers for the routes in src/features/mobile-api/routes/owner-money.ts (REQ-844 slice 4). Each is a thin call to the server
// action or read the website's page already uses; nothing here decides who may do what.
type K = keyof typeof OWNER_MONEY;
const NOT_OWNER = () => fail('not_owner', 'This account is not an owner account.', 403);
const who = (c: Ctx<K>) => { const u = me(c); return { id: u.id, email: u.email }; };
/** The owner's home read (requireOwner on the site), or null for an account that is not an owner. */
async function home(c: Ctx<K>) { return (await import('@/server/owner/data')).ownerHome(who(c)); }
/** The site's own word rules for these pages, with its own money and date formats. */
async function words() {
  const [t, period, insights, mandate, blocks, { money }, { statementLead }] = await Promise.all([import('@/features/owner/types'), import('@/features/owner/period'), import('@/features/owner/insights'),
    import('@/features/owner/mandate'), import('@/features/owner/Blocks'), import('@/lib/format'), import('@/features/app-words/owner-money')]);
  const cents = (v: number) => money(v, { cents: true });
  return {
    periodOf: period.periodOf, partialMonthNotice: period.partialMonthNotice, nextPayout: insights.nextPayout, payoutWaitingOn: insights.payoutWaitingOn, torontoDay: insights.torontoDay, statementLead, day: blocks.day, mandateText: mandate.mandateText, payeeRows: mandate.payeeRows,
    MODE_LABEL: t.MODE_LABEL, PAY_METHOD_LABEL: t.PAY_METHOD_LABEL,
    /** an invoice's status, title and debit as the Money tab and the invoice page write them */
    invoiceWords: (i: OwnerInvoiceRow) => {
      const st = t.invoiceStatus(i);
      return { status: st.label, badge: st.badge, title: t.invoiceTitle(i, blocks.monthOf), debit: t.debitLine(i.debit, blocks.day, cents) };
    }
  };
}

export const OWNER_MONEY_H: AreaHandlers<K> = {
  // app/owner/money/page.tsx (StatementsTab, PayoutsTab, InvoicesTab) and app/owner/account/BankingTab.tsx
  'owner.money': async (c) => {
    const h = await home(c);
    if (!h) return NOT_OWNER();
    const [{ ownerMonthToDate }, { door }, { paidByLabel }, w] = await Promise.all([import('@/server/owner/data'), import('@/server/door'), import('@/features/profit-extras/model'), words()]);
    const [mtd, x] = await Promise.all([ownerMonthToDate(who(c)), door<Extras>(me(c).id, 'ops_read', 'profit_extras_mine', {}).catch(() => null)]);
    // features/profit-extras/OwnerExtras.tsx: only when staff show this owner their repair costs and kickbacks
    const extras = x?.visible ? { from: x.from, to: x.to, lines: x.lines.filter((l) => l.cents !== 0), repairs: x.repairs.map((r) => ({ ...r, paid_by_label: paidByLabel(r.paid_by) })) } : null;
    const terms = h.auto_debit.terms;
    // the words the site's pages work out from the read (features/owner/types.ts, period.ts, insights.ts, mandate.ts), so the app shows the same
    const view = {
      invoices: Object.fromEntries(h.invoices.map((i) => [i.id, w.invoiceWords(i)])),
      periods: Object.fromEntries(h.statements.map((s) => [s.id, w.periodOf(s)])),
      next: w.nextPayout(h),
      mandate: { personal: w.mandateText('personal', terms), business: w.mandateText('business', terms), payee: w.payeeRows(terms) }
    };
    return ok({ home: h, month_to_date: mtd, extras, view });
  },
  'owner.statementPage': async (c) => {
    const h = await home(c);
    if (!h) return NOT_OWNER();
    const [{ ownerStatement, ownerFeeBreakdown }, w] = await Promise.all([import('@/server/owner/data'), words()]);
    const s = await ownerStatement(who(c), c.params.id!);
    const st = s.statement;
    // REQ-973 (6570): a shareholder's fee breakdown (null for other owners), as the website's statement page shows it
    const fees = await ownerFeeBreakdown(who(c), st.id);
    return ok({ ...s, fees, view: { period: w.periodOf(st), debit_day_text: h.auto_debit.terms.debit_day_text,
      lead: w.statementLead({ paid: !!s.payout?.paid_at, payout_date: st.payout_date, waits: w.payoutWaitingOn(h).length > 0, debit_day_text: h.auto_debit.terms.debit_day_text }, w.torontoDay(new Date()), w.day), modes: w.MODE_LABEL,
      waiting: s.payout?.paid_at ? [] : w.payoutWaitingOn(h),
      partial: w.partialMonthNotice({ statement_month: st.statement_month, period_starts_on: s.period_starts_on ?? st.period_starts_on, period_ends_on: s.period_ends_on ?? st.period_ends_on, partial_month: s.partial_month }) } });
  },
  // app/owner/invoices/[number]/page.tsx
  'owner.invoice': async (c) => {
    const h = await home(c);
    if (!h) return NOT_OWNER();
    const [{ ownerInvoice }, { getFacts }, { cardPayments }] = await Promise.all([import('@/server/owner/data'), import('@/lib/site'), import('@/server/card-provider')]);
    const [invoice, facts, card] = await Promise.all([ownerInvoice(who(c), c.params.number!), getFacts(), cardPayments()]);
    const billing = facts.email_aliases.billing ?? facts.email_aliases.contact ?? '';
    const w = await words();
    return ok({ invoice, card: card ? { on: card.on, e_transfer_email: billing || card.e_transfer_email, direct_deposit: card.direct_deposit ?? null } : null,
      trackers_available: h.trackers_available, late_fee_rule: h.auto_debit.terms.late_fee_rule,
      view: { ...w.invoiceWords(invoice), methods: w.PAY_METHOD_LABEL } });
  },
  // features/owner/OwnerPayForm.tsx
  'owner.invoicePayStart': async (c) => (await import('@/server/actions/owner')).startInvoicePayment(c.params.number!),
  'owner.invoicePayFake': async (c) => (await import('@/server/actions/owner')).fakeConfirmInvoiceCard(c.params.number!, c.body.intentId, { number: c.body.card, name: c.body.name, exp: c.body.exp }),
  'owner.invoiceCombine': async (c) => (await import('@/server/actions/owner')).combineMyInvoices(c.body.action, c.body.id),
  'owner.payoutChoice': async (c) => (await import('@/server/actions/owner')).setPayoutChoice(c.body.choice),
  'owner.invoicePayFinish': async (c) => (await import('@/server/actions/owner')).finalizeInvoicePayment(c.params.number!, c.body.intentId),
  // the "Download PDF" links (/files/owner_statement/<id>, /files/owner_invoice/<id>): the same access check, then the same address
  // with a link the phone's browser can open without a session, good for five minutes and for this one file (app/files/[kind]/[key])
  'owner.fileLink': async (c) => {
    const [{ mayDownload }, { signToken }] = await Promise.all([import('@/server/files'), import('@/server/links')]);
    if (!(await mayDownload(me(c).id, c.body.kind, c.body.id))) return fail('not_found', 'Not found.');
    const t = await signToken('file-link', { u: me(c).id, k: c.body.kind, key: c.body.id }, 300);
    return ok({ url: `${env().NEXT_PUBLIC_APP_URL.replace(/\/$/, '')}/files/${c.body.kind}/${c.body.id}?t=${t}` });
  },
  // features/owner/OwnerForms.tsx PayoutForm, features/owner/DebitSetupForm.tsx
  'owner.payoutAccount': async (c) => (await import('@/server/actions/owner')).submitPayoutAccount(c.body),
  'owner.debitSetup': async (c) => (await import('@/server/actions/owner')).setUpDebit(c.body),
  // app/owner/rewards/page.tsx: RewardActions, RewardsGame and the QR of the friends and family link
  'owner.rewardDo': async (c) => (await import('@/server/actions/owner-rewards')).ownerRewardDo(c.body.action, c.body.p),
  'owner.rewardsExtra': async (c) => {
    const [{ rpc }, { rewardsGameState }, m, g, qrcode] = await Promise.all([import('@/lib/db/repo'), import('@/server/rewards-game'), import('@/features/owner-rewards/model'),
      import('@/features/rewards/game-model'), import('qrcode-generator')]);
    const [r, game] = await Promise.all([
      (rpc('owner_portal_rewards' as never, { p_by: me(c).id } as never, { role: 'service_role' }) as unknown as Promise<OwnerRewards>).catch(() => null),
      rewardsGameState(me(c).id, 'owner')
    ]);
    const link = r?.friends?.link;
    let qr: string[] | null = null;
    if (link) {
      const q = qrcode.default(0, 'M');
      q.addData(link); q.make();
      const n = q.getModuleCount();
      qr = Array.from({ length: n }, (_, y) => Array.from({ length: n }, (_, x) => (q.isDark(y, x) ? '1' : '0')).join(''));
    }
    const ro = r?.refer_owner;
    const words = ro ? ro.live_words ?? m.referLiveWords(ro.live_days) : '';
    // the words the page works out (features/owner-rewards/model.ts, features/rewards/game-model.ts)
    const view = r?.on ? {
      headline: m.headline(r),
      milestones: Object.fromEntries((r.milestones ?? []).map((x) => [x.kind, { ...m.milestoneState(x), fill: m.milestoneFill(r.months ?? 0, x) }])),
      referred: (ro?.referred ?? []).map((x) => m.referLine(x, words, ro?.from)),
      refer_words: words
    } : null;
    return ok({ game: game ? { ...game, line: g.gameLine(game), where: g.pointsWhere(game, 'owner') } : null, qr, view });
  }
};
