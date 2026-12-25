import Link from '@/components/Link';
import { rpc } from '@/lib/db/repo';
import { ladderView, type RewardsState } from '@/features/rewards/types';
import { CopyLink } from '@/features/portal/CopyLink';
import { stampsOf, tierMember } from './stamps';
import { walletReady } from '@/server/wallet';
import { googleWalletReady } from '@/server/google-wallet';

// The direct-booking loyalty card on the renter's home (queue 240): the tier and the points to the next one, the next
// holiday weekend with its discount (the seasonal nudge), and the refer-a-friend link. All from my_rewards (migration 0214);
// the stamp card (8 trips to a card) with its Apple Wallet pass once Wallet is set up; no card when Rewards are paused or the renter has no Rewards yet, and never an error on the page.
const day = (d: string) => new Intl.DateTimeFormat('en-CA', { month: 'long', day: 'numeric', timeZone: 'UTC' }).format(new Date(d));

export async function LoyaltyCard({ userId, trips = 0 }: { userId: string; trips?: number }) {
  const r = await rpc('my_rewards', {}, { role: 'authenticated', userId }).then((x) => x as unknown as RewardsState).catch(() => null);
  if (!r?.enabled || !r.renter) return null;
  const lv = r.ladder ? ladderView(r.ladder) : null;
  const next = r.occasions?.holidays?.[0] ?? null;
  const pct = r.occasions?.holiday_pct ?? null;
  const st = stampsOf(trips);
  return (
    <section className="pt-card loyalty" aria-labelledby="loyalty-h" data-testid="loyalty-card">
      <header className="loyalty__head">
        <div><p className="pt-kicker">Booking direct</p><h2 className="d4" id="loyalty-h">{tierMember(r.tier.name)}</h2></div>
        <Link prefetch={false} className="btn btn--ghost btn--sm" href="/account/rewards">Rewards</Link>
      </header>
      <p className="loyalty__pts"><b>{r.balance.toLocaleString('en-CA')}</b> points</p>
      {lv && (
        <>
          <progress className="loyalty__bar" max={100} value={Math.round(lv.progress * 100)} aria-label={lv.line} />
          <p className="small muted">{lv.line}</p>
        </>
      )}
      <div className="loyalty__stamps" data-testid="loyalty-stamps">
        <ol className="loyalty__row" aria-label={st.line}>{Array.from({ length: st.of }, (_, i) => <li key={i} className={i < st.onCard ? 'is-on' : undefined} aria-hidden="true"><svg viewBox="0 0 24 24" width="20" height="20"><path d="M3 15l2-6c.4-1 1-1.5 2-1.5h10c1 0 1.6.5 2 1.5l2 6v3h-2v1.5h-2.5V18h-9v1.5H5V18H3zm3-1h12l-1.3-4H7.3zM6.5 16a1 1 0 100-2 1 1 0 000 2zm11 0a1 1 0 100-2 1 1 0 000 2z" fill="currentColor" /></svg></li>)}</ol>
        <p className="small muted">{st.line}</p>
        {(walletReady() || googleWalletReady()) && <p className="row" style={{ gap: 'var(--s-2)', flexWrap: 'wrap' }}>
          {/* eslint-disable-next-line @next/next/no-html-link-for-pages -- a pass file download, not a page */}
          {walletReady() && <a className="btn btn--ghost btn--sm" href="/account/rewards/wallet" data-testid="loyalty-wallet">Add to Apple Wallet</a>}
          {/* eslint-disable-next-line @next/next/no-html-link-for-pages -- a pass file download, not a page */}
          {googleWalletReady() && <a className="btn btn--ghost btn--sm" href="/account/rewards/google-wallet" data-testid="loyalty-google-wallet">Add to Google Wallet</a>}
        </p>}
      </div>
      {next && <p className="loyalty__nudge" data-testid="loyalty-season">{next.name} weekend, {day(next.from)} to {day(next.to)}: {pct ? `${pct} off when you book direct.` : 'book direct and earn points.'}</p>}
      <div className="loyalty__refer">
        <p className="small"><b>Refer a friend.</b> You both earn points on their first rental.</p>
        <p className="row" style={{ gap: 'var(--s-2)', flexWrap: 'wrap', alignItems: 'center' }}><code style={{ overflowWrap: 'anywhere' }}>{r.referral_url}</code><CopyLink url={r.referral_url} label="Copy my link" done="Copied" /></p>
      </div>
    </section>
  );
}
