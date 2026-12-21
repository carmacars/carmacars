import '@/components/portal-ui/portal-ui.css';
import Link from '@/components/Link';
import { Card, Filters, Table, Tiles, $ } from '@/features/admin/ui';
import { LineChart } from '@/components/portal-ui/charts';
import { bucketLabel, RANGES, share, type LeadDashboardData } from './model';

// The central Leads dashboard (REQ-1254): every source in one table (game plays and claims, phone number boxes, unfinished
// forms, live chat, contact forms, referral codes, promo codes, incomplete profiles and the rest), with the ranges of REQ-1249
// (today, 7, 30, 90 days, all time) and a chart. The same component shows on Admin > People > Renters > Leads and on the
// staff Renter leads page; nothing else keeps its own copy of these figures.
type R = Record<string, unknown>;
const GAME: Record<string, string> = { wheel: 'Spin the wheel', scratch: 'Scratch to reveal', blackjack: 'Quick blackjack', cups: 'Cup shuffle', plinko: 'Plinko', pack: 'Card pack',
  coin: 'Coin flip', dice: 'Dice roll', slots: 'Slot machine', drop: 'Prize drop', mystery: 'Mystery box', pump: 'Gas pump', jar: 'Cookie jar' };

export function LeadDashboard({ d, base, sp, settingsHref }: { d: LeadDashboardData; base: string; sp: Record<string, string | undefined>; settingsHref?: string }) {
  const t = d.totals;
  const labels = d.series.map((p) => bucketLabel(p.at, d.unit));
  const word = RANGES.find(([r]) => r === d.range)?.[1] ?? '30 days';
  return (
    <section className="stack" data-testid="lead-dashboard" aria-label="Leads dashboard">
      <Filters base={base} name="range" value={d.range} sp={sp} options={RANGES} />
      <Tiles items={[
        { k: `Captured, ${word.toLowerCase()}`, v: t.captured, sub: `${t.seen} game plays` },
        { k: 'Followed up', v: t.followed, sub: `${share(t.followed, t.captured)} of captured` },
        { k: 'Booking requests', v: t.requested, sub: `${share(t.requested, t.captured)} of captured` },
        { k: 'Bookings', v: t.booked, sub: `${share(t.booked, t.requested)} of requests` },
        { k: 'Revenue', v: $(t.revenue_cents), sub: 'rental charge after discounts, confirmed bookings' },
        { k: 'Discounts given', v: $(t.discount_cents), sub: 'on those bookings' }]} />
      <Card title={`Captures and bookings, ${word.toLowerCase()}`}>
        <LineChart testId="lead-dashboard-chart" title={`Game plays, captures, booking requests and bookings, ${word.toLowerCase()}`} labels={labels} fmt={(v) => String(Math.round(v))} height={220}
          series={[{ key: 'seen', label: 'Game plays', values: d.series.map((p) => p.seen), tone: 'dash' }, { key: 'captured', label: 'Captured', values: d.series.map((p) => p.captured), tone: 'accent', fill: true },
            { key: 'requested', label: 'Booking requests', values: d.series.map((p) => p.requested), tone: 'ink' }, { key: 'booked', label: 'Bookings', values: d.series.map((p) => p.booked), tone: 'ink' }]} />
      </Card>
      <Card title="By source" testId="lead-dashboard-sources">
        <Table rows={d.sources as unknown as R[]} rowKey={(x) => String(x.label)} empty="Nothing captured in this range." cols={[
          { key: 'label', label: 'Source' },
          { key: 'seen', label: 'Plays', num: true, render: (x) => (Number(x.seen) ? String(x.seen) : '') },
          { key: 'captured', label: 'Captured', num: true },
          { key: 'followed', label: 'Followed up', num: true },
          { key: 'requested', label: 'Requests', num: true },
          { key: 'booked', label: 'Bookings', num: true },
          { key: 'revenue_cents', label: 'Revenue', num: true, render: (x) => $(Number(x.revenue_cents)) },
          { key: 'discount_cents', label: 'Discounts', num: true, render: (x) => $(Number(x.discount_cents)) }]} />
        <p className="small muted">Captured is a name, email or phone left with us. Requests and bookings are counted when the same email or phone sends a booking request within 60 days (a game code or a referral code is matched exactly). A lead is counted once.</p>
      </Card>
      <details data-testid="lead-dashboard-games"><summary className="link">Discount games, game by game and prize by prize</summary>
        <div className="ad-cols ad-cols--2">
          <Card title="By game"><Table rows={d.games.by_game as unknown as R[]} rowKey={(x) => String(x.game)} cols={[{ key: 'game', label: 'Game', render: (x) => GAME[String(x.game)] ?? String(x.game) },
            { key: 'plays', label: 'Plays', num: true }, { key: 'claims', label: 'Claims', num: true }, { key: 'bookings', label: 'Bookings', num: true }]} /></Card>
          <Card title="By prize" aside={settingsHref ? <Link prefetch={false} className="link small" href={settingsHref}>Settings</Link> : undefined}>
            <Table rows={d.games.by_prize as unknown as R[]} rowKey={(x) => String(x.prize)} cols={[{ key: 'prize', label: 'Prize' }, { key: 'claims', label: 'Claims', num: true }, { key: 'bookings', label: 'Bookings', num: true }]} /></Card>
        </div>
        <p className="small muted">{d.games.plays} plays, {d.games.revealed} played to the prize, {d.games.claims} claimed ({d.games.with_consent} with marketing consent), {d.games.on_requests} codes on a request, {d.games.bookings} booked.</p>
      </details>
    </section>
  );
}
