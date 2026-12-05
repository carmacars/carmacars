import Link from '@/components/Link';
import { rpc } from '@/lib/db/repo';
import { ladderView, type RewardsState } from '@/features/rewards/types';
import { CopyLink } from '@/features/rewards/RewardsClient';

// The direct-booking loyalty card on the renter's home (queue 240): the tier and the points to the next one, the next
// holiday weekend with its discount (the seasonal nudge), and the refer-a-friend link. All from my_rewards (migration 0214);
// no card when Rewards are paused or the renter has no Rewards yet, and never an error on the page.
const day = (d: string) => new Intl.DateTimeFormat('en-CA', { month: 'long', day: 'numeric', timeZone: 'UTC' }).format(new Date(d));

export async function LoyaltyCard({ userId }: { userId: string }) {
  const r = await rpc('my_rewards', {}, { role: 'authenticated', userId }).then((x) => x as unknown as RewardsState).catch(() => null);
  if (!r?.enabled || !r.renter) return null;
  const lv = r.ladder ? ladderView(r.ladder) : null;
  const next = r.occasions?.holidays?.[0] ?? null;
  const pct = r.occasions?.holiday_pct ?? null;
  return (
    <section className="pt-card loyalty" aria-labelledby="loyalty-h" data-testid="loyalty-card">
      <header className="loyalty__head">
        <div><p className="pt-kicker">Booking direct</p><h2 className="d4" id="loyalty-h">{r.tier.name} member</h2></div>
        <Link prefetch={false} className="btn btn--ghost btn--sm" href="/account/rewards">Rewards</Link>
      </header>
      <p className="loyalty__pts"><b>{r.balance.toLocaleString('en-CA')}</b> points</p>
      {lv && (
        <>
          <progress className="loyalty__bar" max={100} value={Math.round(lv.progress * 100)} aria-label={lv.line} />
          <p className="small muted">{lv.line}</p>
        </>
      )}
      {next && <p className="loyalty__nudge" data-testid="loyalty-season">{next.name} weekend, {day(next.from)} to {day(next.to)}: {pct ? `${pct} off when you book direct.` : 'book direct and earn points.'}</p>}
      <div className="loyalty__refer">
        <p className="small"><b>Refer a friend.</b> You both earn points on their first rental.</p>
        <p className="row" style={{ gap: 'var(--s-2)', flexWrap: 'wrap', alignItems: 'center' }}><code style={{ overflowWrap: 'anywhere' }}>{r.referral_url}</code><CopyLink url={r.referral_url} /></p>
      </div>
    </section>
  );
}
