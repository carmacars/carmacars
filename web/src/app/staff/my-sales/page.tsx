import Link from '@/components/Link';
import { pageMeta } from '@/features/seo/meta';
import { vaPage, FN_LABEL } from '@/server/va';
import { Tiles } from '@/features/admin/ui';
import { PortalHero } from '@/components/portal-ui/PortalHero';
import { StatCard } from '@/components/portal-ui/StatCard';
import { ProgressRing } from '@/components/portal-ui/ProgressRing';
import { SalesBoard, type StaffSales } from '@/features/va/SalesBoard';
import { pctBps } from '@/features/sales/Commissions';
import { SalesOwners, type SalesOwnersData } from '@/features/sales/SalesOwners';
import { signToken } from '@/server/links';
import { env } from '@/lib/env';
import { MyTips, type MyTipsData } from '@/features/money/TipsCard';
import { SourcedPartners, type SourcedPartnersData } from '@/features/sales/SourcedPartners';

export const dynamic = 'force-dynamic';
export const metadata = pageMeta({ title: 'My sales', path: '/staff/my-sales', noindex: true, description: 'Your commissions, quotes, offers, bookings and booked revenue.' });

// My sales (migrations 0057 and 0058; a hero with the month's progress since October 25, 2026): the signed-in assistant's
// own commissions (Sales: the month's rental days against the target and the tier, as a ring with the tiers beside it),
// quotes, offers, rentals added, bookings confirmed, conversion and booked revenue by week or month, the follow-ups due
// and each deal. Every staff function. Sales also see the owners they bring in (0340): invite, start an application, the
// pipeline and the commission they ask for on each owner.
export default async function MySales({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const [{ read, fn, user }, sp] = await Promise.all([vaPage('/staff/my-sales'), searchParams]);
  const period = sp.period === 'month' ? 'month' : 'week';
  const [s, fu, owners, tips, sourced] = await Promise.all([read<StaffSales>('my_sales', { period }),
    read<{ done: number; open: number; booked: number; chats_handled: number }>('my_followups', { period }).catch(() => null),
    fn === 'sales' ? read<SalesOwnersData>('sales_owners').catch(() => null) : Promise.resolve(null),
    // r48 part 2 (3053): this person's share of the tips
    read<MyTipsData>('my_tips').catch(() => null),
    // REQ-552 (5851): the referral partners this person sourced and their rentals
    read<SourcedPartnersData>('my_sourced_partners').catch(() => null)]);
  // the salesperson's own owner link (a year; a new one each visit, every one of them valid until it runs out)
  const ownerLink = owners ? `${env().NEXT_PUBLIC_APP_URL.replace(/\/$/, '')}/list-your-car/apply?invite=${await signToken('owner-invite', { s: user.id }, 365 * 86400)}` : '';
  const m = s.commissions.month;
  const tot = s.commissions.totals;
  const now = s.periods[0];
  const tier = m.scheme === 'sales_tier';
  // the tier this month's days reach: the last tier whose start is at or under the days
  const at = tier ? m.tiers.reduce((i, x, k) => (m.days >= x.from_days ? k : i), 0) : -1;
  return (
    <>
      <PortalHero testId="my-sales-hero" titleId="ms-title" kicker={<>{FN_LABEL[fn]}{m.mode ? `, ${m.mode === 'remote' ? 'remote' : 'in person'}` : ''} <span aria-hidden="true">/</span> {m.label}</>} title="My sales"
        lead={(tier ? `${m.days} of ${m.target_days} rental days this month. You earn ${pctBps(m.rate_bps)} now${m.next ? `: ${m.next.to_go} more days and every rental this month earns ${pctBps(m.next.bps)}.` : ', the top tier.'}`
          : `You earn ${pctBps(m.rate_bps)} of the rental charge of each rental you source.`) + (m.mode === 'remote' && m.min_touches ? ` Remote: ${m.touches ?? 0} of ${m.min_touches} touches this month.` : '')}
        stats={<>
          <StatCard label="Earned" value={tot.earned} format="cents" testId="ms-earned" sub="pending, approved and paid" />
          <StatCard label="Approved, to be paid" value={tot.approved} format="cents" testId="ms-approved" />
          {now && <StatCard label={`Booked revenue this ${period}`} value={now.revenue_cents} format="cents" testId="ms-revenue" sub={`${now.confirmed} bookings confirmed`} />}
        </>}
        actions={<><Link prefetch={false} className="btn btn--sm btn--primary" href="/staff/quotes/new">New quote</Link><Link prefetch={false} className="btn btn--sm btn--ghost" href="/staff/bookings/new">Add a rental</Link></>}
        media={tier ? (
          <div className="va-tierbox">
            <ProgressRing value={m.days} max={m.target_days} size={148} stroke={12} accent label={`${m.days}`} sub={`of ${m.target_days} days`} title={`Rental days this month: ${m.days} of ${m.target_days}`} />
            <ol className="va-tiers" aria-label="Commission tiers this month">
              {m.tiers.map((x, i) => {
                const next = m.tiers[i + 1];
                return (
                  <li key={x.from_days} className={i === at ? 'is-on' : i < at ? 'is-past' : undefined} aria-current={i === at ? 'step' : undefined}>
                    <b>{pctBps(x.bps)}</b><span>{i === 0 ? `under ${next?.from_days ?? m.mid_days} days` : `from ${x.from_days} days`}{i === at ? ', your tier now' : ''}</span>
                  </li>);
              })}
            </ol>
          </div>) : undefined} />
      {owners && <SalesOwners data={owners} link={ownerLink} />}
      <MyTips t={tips} />
      <SourcedPartners data={sourced} />
      {fu && (
        <section className="pt-card ad-card" aria-labelledby="ms-fu" data-testid="my-followups">
          <div className="pt-card__head"><h2 className="d4" id="ms-fu">Follow-ups and live chat this {period}</h2></div>
          <Tiles items={[{ k: 'Follow-ups done', v: fu.done, sub: 'visitor signals, chat requests and chats left after hours' }, { k: 'Booked after a follow-up', v: fu.booked },
            { k: 'Chats you answered', v: fu.chats_handled }, { k: 'Follow-ups waiting', v: fu.open, href: '/staff', warn: fu.open > 0 }]} />
        </section>)}
      <SalesBoard s={s} base="/staff/my-sales" sp={sp} own bookingHref={(x) => (x.va_can_open ? `/staff/bookings/${encodeURIComponent(x.booking_number)}` : null)} />
    </>
  );
}
