import '@/styles/portal-revamp.css';
import '@/styles/ui-kit.css';
import { notFound } from 'next/navigation';
import { SortPrefs } from '@/features/admin/SortTable';
import { SortBar, SortedItems } from '@/components/portal-ui/SortedList';
import { partnerSorts } from '@/server/list-sorts';
import { pageMeta } from '@/features/seo/meta';
import { loadPortal, partnerLink } from '@/server/referral/portal';
import { chipTone, dollars, invoiceMeta, PORTAL_WORDS as W, portalDetail, portalFacts, portalHeadline } from '@/features/referral/model';
import { CopyLink } from '@/features/portal/CopyLink';
import { NowPanel } from '@/features/portal-nav/NowPanel';
import { rpc } from '@/lib/db/repo';
import { NotificationPrefs } from '@/features/notifications/NotificationPrefs';
import { savePartnerNotifyPref } from '@/server/actions/notify-prefs';
import type { PrefState } from '@/features/notifications/prefs';
import { PartnerBank, type PartnerBankView } from '@/features/referral/PartnerBank';
import { PartnerContact } from '@/features/referral/PartnerContact';
import type { PartnerContactView } from '@/server/actions/partner-contact';

// A referral partner's own page (migration 0164): the link only they hold. Their referrals by the customer's first name and the
// month, what is waiting and what was paid. No sign-in, no customer details beyond that, never indexed. The r27 portals
// revamp: the totals in the dark band first, the link and code with Copy, the referrals as rows (cards on a phone).
export const dynamic = 'force-dynamic';
export const metadata = pageMeta({ title: W.title, path: '/partners/portal', noindex: true, description: 'Your referrals and earnings.' });

const chip = (status: string) => `rp-chip--${chipTone(status)}`;

export default async function PartnerPortal({ params, searchParams }: { params: Promise<{ id: string; key: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const [{ id, key }, sp] = await Promise.all([params, searchParams]);
  const d = await loadPortal(id, key);
  if (!d) notFound();
  const link = partnerLink(d.partner.referral_code);
  // 0547: invoices CarmaCars sent this partner, read only, with how to pay
  const invoices = ((await rpc('server_partner_invoices_of' as never, { p_partner: id } as never, { role: 'service_role', skipViewAs: true }).catch(() => null)) as unknown as Array<{ invoice_number: string; state: string; issued_on: string; due_on: string | null; claim_number: string | null; total_cents: number; balance_cents: number; view_token: string }> | null) ?? [];
  // r48 (3260): what CarmaCars sends this partner and how (invoices and payment notices are always sent)
  const np = (await rpc('server_partner_notify_prefs' as never, { p_partner: id } as never, { role: 'service_role', skipViewAs: true }).catch(() => null)) as unknown as PrefState | null;
  // REQ-793 (6060): where we pay the partner's commissions (last 4 digits only)
  const bank = ((await rpc('server_partner_bank_of' as never, { p_partner: id } as never, { role: 'service_role', skipViewAs: true }).catch(() => null)) as unknown as PartnerBankView | null) ?? { current: null, pending: null };
  // REQ-473 (7021): the contact name, mobile and email the partner can change
  const contact = ((await rpc('server_partner_contact_of' as never, { p_partner: id } as never, { role: 'service_role', skipViewAs: true }).catch(() => null)) as unknown as PartnerContactView | null)
    ?? { contact_name: null, phone: null, email: null, pending_email: null };
  const t = d.totals;
  return (
    <SortPrefs saved={await partnerSorts(id)} partner={{ id, key }}><div className="wrap rp" data-testid="partner-portal">
      <header className="rp__head">
        <p className="rp__kicker">{W.kicker(d.partner.kind)}</p>
        <h1 className="d2">{d.partner.business_name}</h1>
        <p className="muted">{W.rate(d.partner.rate_text)}</p>
        {d.partner.status !== 'active' && <p className="alert alert--warn" role="status"><span>{W.notActive(d.partner.status)}</span></p>}
      </header>
      <NowPanel testId="portal-totals" titleId="pp-totals" kicker={W.earnings} headline={portalHeadline(t)} detail={portalDetail(t)} facts={portalFacts(t)} />
      <section className="rp__link" aria-labelledby="pp-link">
        <h2 className="d4" id="pp-link">{W.linkTitle}</h2>
        <div className="rp__code">
          <span>Code <b data-testid="portal-code">{d.partner.referral_code}</b></span>
          <CopyLink url={d.partner.referral_code} label={W.copyCode} />
        </div>
        <div className="rp__code">
          <span className="small" style={{ overflowWrap: 'anywhere' }}>Link <b className="small" data-testid="portal-link">{link.replace(/^https?:\/\//, '')}</b></span>
          <CopyLink url={link} label={W.copyLink} />
        </div>
        <p className="small muted">{W.linkNote}</p>
      </section>
      {invoices.length > 0 && <section className="stack" aria-labelledby="pp-inv" data-testid="portal-invoices">
        <h2 className="d3" id="pp-inv">{W.invoicesTitle}</h2>
        <SortBar list="referral-portal-invoices" rows={invoices} />
        <ul className="rp__rows"><SortedItems list="referral-portal-invoices" rows={invoices}>{(v) => (
          <li key={v.invoice_number} className="rp__row"><b><a className="link" href={`/api/partner-invoice/${v.view_token}`} target="_blank" rel="noreferrer">{v.invoice_number}</a></b>
            <span className="rp__amt">{dollars(v.balance_cents)} due</span>
            <span className="rp__meta">{invoiceMeta(v)}<span className={`rp-chip ${chip(v.state)}`}>{(v.state[0]?.toUpperCase() ?? '') + v.state.slice(1).replace('_', ' ')}</span></span></li>)}</SortedItems></ul>
        <p className="small muted">{W.invoicesNote}</p>
      </section>}
      <section className="stack" aria-labelledby="pp-rows">
        <h2 className="d3" id="pp-rows">{W.rowsTitle}</h2>
        {d.rows.length === 0 ? <p className="pt-empty muted" style={{ borderRadius: 'var(--ui-r-tile)', border: '1px dashed var(--grey-300)', padding: 'var(--s-4)' }}>{W.empty}</p> : (
          <><SortBar list="referral-portal-earnings" rows={d.rows} />
          <ul className="rp__rows" data-testid="portal-rows"><SortedItems list="referral-portal-earnings" rows={d.rows}>{(r, i) => (
            <li key={i} className="rp__row">
              <b>{r.first_name || 'Customer'}</b>
              <span className="rp__amt">{dollars(r.amount_cents)}</span>
              <span className="rp__meta">{r.month} · <span className={`rp-chip ${chip(r.status)}`}>{r.status}{r.paid_on ? ` ${r.paid_on}` : ''}</span></span>
            </li>)}</SortedItems>
          </ul></>
        )}
        <p className="small muted">{W.rowsNote}</p>
      </section>
      <PartnerBank id={id} k={key} view={bank} />
      <PartnerContact id={id} k={key} view={contact} confirmed={sp.email === 'confirmed'} />
      {np && <section className="stack" aria-labelledby="pp-np" data-testid="portal-notifications">
        <h2 className="d3" id="pp-np">{W.notifyTitle}</h2>
        <NotificationPrefs initial={np} idp="np-partner" save={savePartnerNotifyPref.bind(null, id, key)} />
      </section>}
    </div></SortPrefs>
  );
}
