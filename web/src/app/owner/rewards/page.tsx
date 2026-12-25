import { newestFirst } from '@/lib/sort';
import Link from '@/components/Link';
import { pageMeta } from '@/features/seo/meta';
import { ChromePageHeader } from '@/features/portal/Chrome';
import { Tabs } from '@/features/admin/ui';
import { requireOwner } from '@/server/owner/data';
import { rpc } from '@/lib/db/repo';
import { CopyLink } from '@/features/portal/CopyLink';
import { QrSvg } from '@/features/referral/QrSvg';
import { RedeemKit, UpgradeAsk, UpgradeCancel } from '@/features/owner-rewards/RewardActions';
import { RewardsGame } from '@/features/rewards/RewardsGame';
import { dollars, fmtDay, headline, milestoneFill, milestoneState, pct, referLine, referLiveWords, type OwnerRewards } from '@/features/owner-rewards/model';
import { REWARDS } from '@/features/app-words/owner-money';

export const dynamic = 'force-dynamic';
export const metadata = pageMeta({ title: 'Rewards', path: '/owner/rewards', noindex: true, description: 'Your owner rewards: discounts, your friends and family code, credits and merch kits.' });

// Rewards (release 48, migration 3262; the owner, Nov 20: "OWNER REWARDS page ... with progress, codes and history"):
// the fleet discount while the owner's car is out and a free upgrade to ask for, the friends and family code with its
// link and QR and what it earned, the credit for referring an owner, the merch kits (a button, never automatic), the
// birthday credit, priority support and early access, and every reward so far.
export default async function OwnerRewardsPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const sp = await searchParams;
  const tab = sp.tab === 'share' || sp.tab === 'kits' || sp.tab === 'history' ? sp.tab : 'discount';
  const { user } = await requireOwner('/owner/rewards');
  const r = (await rpc('owner_portal_rewards' as never, { p_by: user.id } as never, { role: 'service_role' }).catch(() => null)) as unknown as OwnerRewards | null;
  if (!r) {
    return <><ChromePageHeader title={REWARDS.title} /><div className="pt-empty" data-testid="or-error"><p className="d4">{REWARDS.errorTitle}</p><p className="muted">{REWARDS.errorBody}</p></div></>;
  }
  if (!r.on) {
    return <><ChromePageHeader title={REWARDS.title} /><section className="pt-card" data-testid="or-off"><p>{r.why ?? REWARDS.off}</p></section></>;
  }
  const fleet = r.fleet!; const fr = r.friends!; const ro = r.refer_owner!; const bd = r.birthday!;
  const months = r.months ?? 0;
  const cars = fleet.cars.map((c) => ({ vehicle_id: c.vehicle_id, name: c.name }));
  return (
    <>
      <ChromePageHeader title={REWARDS.title} purpose={headline(r)} testId="or-head" />
      <Tabs label="Rewards" current={`/owner/rewards?tab=${tab}`} items={[['/owner/rewards?tab=discount', 'Discounts'], ['/owner/rewards?tab=share', 'Share'], ['/owner/rewards?tab=kits', 'Kits and perks'], ['/owner/rewards?tab=history', 'History']]} />
      <div className="rw-grid" data-testid="owner-rewards">
        {tab === 'discount' && <>
        <section className="pt-card stack rw-card" aria-labelledby="or-fleet" data-testid="or-fleet">
          <p className="pu-eyebrow">{REWARDS.fleetEyebrow}</p>
          <h2 className="d3" id="or-fleet">{REWARDS.fleetTitle(pct(fleet.bps))}</h2>
          <p className="small">{REWARDS.fleetBody}</p>
          {fleet.code ? <div className="rw-code"><span className="rw-code__label">{REWARDS.yourCode}</span><code className="rw-code__value" data-testid="or-fleet-code">{fleet.code}</code><CopyLink url={fleet.code} label={REWARDS.copyCode} done={REWARDS.copied} /></div>
            : <p className="small muted">{REWARDS.making}</p>}
          <p className="small" data-testid="or-fleet-now">{fleet.car_down_now ? REWARDS.downNow : REWARDS.availableNow}</p>
          <p><Link prefetch={false} className="btn btn--primary" href="/cars" data-testid="or-fleet-book">{REWARDS.findCar}</Link></p>
          <div className="rw-sub">
            <h3 className="d4">{REWARDS.repairTitle}</h3>
            {r.upgrade?.status === 'requested' ? <><p className="small" data-testid="or-upgrade-state">{REWARDS.requested(fmtDay(r.upgrade.created_at))}</p><UpgradeCancel id={r.upgrade.id} /></>
              : r.upgrade?.status === 'approved' && r.upgrade.code ? <p className="alert alert--ok" data-testid="or-upgrade-state"><span className="alert__title">{REWARDS.approved(r.upgrade.code)}</span>
                  <span>{REWARDS.approvedBody(dollars(r.upgrade.amount_cents ?? 0), r.upgrade.valid_until ? fmtDay(r.upgrade.valid_until) : null, r.upgrade.decision_note)}</span></p>
              : <>{r.upgrade?.status === 'declined' && <p className="small" data-testid="or-upgrade-state">{REWARDS.lastRequest(r.upgrade.decision_note)}</p>}
                  <p className="small">{REWARDS.askLead}</p><UpgradeAsk cars={cars} /></>}
          </div>
        </section>

        </>}
        {tab === 'share' && <>
        <section className="pt-card stack rw-card" aria-labelledby="or-ff" data-testid="or-friends">
          <p className="pu-eyebrow">{REWARDS.ffEyebrow}</p>
          <h2 className="d3" id="or-ff">{REWARDS.ffTitle(pct(fr.bps))}</h2>
          <p className="small">{REWARDS.ffBody(pct(fr.kickback_bps))}</p>
          <div className="rw-share">
            <div className="rw-share__codes">
              <div className="rw-code"><span className="rw-code__label">{REWARDS.code}</span><code className="rw-code__value" data-testid="or-ff-code">{fr.code}</code><CopyLink url={fr.code} label={REWARDS.copyCode} done={REWARDS.copied} /></div>
              <div className="rw-code"><span className="rw-code__label">{REWARDS.link}</span><code className="rw-code__value rw-code__value--link" data-testid="or-ff-link">{fr.link.replace(/^https?:\/\//, '')}</code><CopyLink url={fr.link} label={REWARDS.copyLink} /></div>
            </div>
            <div className="rw-share__qr" data-testid="or-ff-qr"><QrSvg text={fr.link} label={REWARDS.qr} /></div>
          </div>
          <dl className="rw-stats"><div><dt>{REWARDS.rented}</dt><dd data-testid="or-ff-rentals">{fr.rentals}</dd></div><div><dt>{REWARDS.earned}</dt><dd>{dollars(fr.earned_cents)}</dd></div></dl>
          {fr.recent.length > 0 && <ul className="rw-list" aria-label={REWARDS.rentalsWith}>{newestFirst(fr.recent, 'at').map((x) => (
            <li key={x.booking_number} className="rw-list__row"><span className="rw-list__main"><b>{x.booking_number}</b><small>{fmtDay(x.at)}{x.kickback_cents ? REWARDS.youEarn(dollars(x.kickback_cents)) : REWARDS.shareLater}</small></span></li>))}</ul>}
        </section>

        <section className="pt-card stack rw-card" aria-labelledby="or-ref" data-testid="or-refer">
          <p className="pu-eyebrow">{REWARDS.referEyebrow}</p>
          <h2 className="d3" id="or-ref">{REWARDS.referTitle(dollars(ro.cents))}</h2>
          <p className="small">{REWARDS.referBody(ro.live_words ?? referLiveWords(ro.live_days), dollars(ro.cents), ro.from ? fmtDay(ro.from) : null)}</p>
          <div className="rw-code"><span className="rw-code__label">{REWARDS.link}</span><code className="rw-code__value rw-code__value--link" data-testid="or-refer-link">{ro.link.replace(/^https?:\/\//, '')}</code><CopyLink url={ro.link} label={REWARDS.copyLink} /></div>
          {ro.referred.length > 0 ? <ul className="rw-list" aria-label={REWARDS.referred}>{ro.referred.map((x, i) => (
            <li key={i} className="rw-list__row"><span className="rw-list__main"><b>{x.name}</b><small>{referLine(x, ro.live_words ?? referLiveWords(ro.live_days), ro.from)}</small></span></li>))}</ul>
            : <p className="small muted">{REWARDS.nobody}</p>}
        </section>

        </>}
        {tab === 'kits' && <>
        {/* r50 hotfix 2 (5151): the games inside Rewards, for CarmaCars Rewards points */}
        <div className="rw-grid__wide"><RewardsGame userId={user.id} portal="owner" /></div>
        <section className="pt-card stack rw-card" aria-labelledby="or-ms" data-testid="or-milestones">
          <p className="pu-eyebrow">{REWARDS.msEyebrow}</p>
          <h2 className="d3" id="or-ms">{REWARDS.months(months)}</h2>
          <ul className="rw-milestones">
            {(r.milestones ?? []).map((m) => {
              const st = milestoneState(m);
              return (
                <li key={m.kind} className="rw-milestone" data-state={st.state} data-testid={`or-ms-${m.kind}`}>
                  <div className="rw-milestone__head"><b>{m.name}</b><span className="badge badge--outline" data-testid={`or-ms-state-${m.kind}`}>{st.state === 'shipped' ? REWARDS.shipped : st.state === 'requested' ? REWARDS.gettingReady : st.state === 'ready' ? REWARDS.ready : REWARDS.atMonths(m.months)}</span></div>
                  <div className="ck-progress rw-bar" data-complete={m.reached || undefined}>
                    <div className="ck-progress__bar" role="progressbar" aria-label={`${m.name}: ${m.months} months`} aria-valuemin={0} aria-valuemax={m.months} aria-valuenow={Math.min(months, m.months)} aria-valuetext={st.line}>
                      <span className="ck-progress__fill" style={{ ['--p' as string]: String(milestoneFill(months, m)) }} /></div>
                    <p className="ck-progress__text small">{st.line}</p>
                  </div>
                  {st.state === 'ready' && r.address && <RedeemKit kind={m.kind} name={m.name} address={r.address} />}
                </li>);
            })}
          </ul>
        </section>

        <section className="pt-card stack rw-card" aria-labelledby="or-perks" data-testid="or-perks">
          <p className="pu-eyebrow">{REWARDS.perksEyebrow}</p>
          <h2 className="d3" id="or-perks">{REWARDS.perksTitle}</h2>
          <p className="small"><b>{REWARDS.birthday(dollars(bd.cents))}</b> {bd.code ? REWARDS.birthdayCode(bd.code.code, bd.code.valid_until ? fmtDay(bd.code.valid_until) : null) : bd.known ? REWARDS.birthdayDay : <>{REWARDS.birthdayAsk}<Link prefetch={false} className="link" href="/owner/account">{REWARDS.account}</Link>.</>}</p>
          <ul className="pt-steps" aria-label={REWARDS.perks}>{(r.perks ?? []).map((k) => <li key={k.name} className="is-done"><span><b>{k.name}</b><small>{k.detail}</small></span></li>)}</ul>
        </section>

        </>}
        {tab === 'history' && <>
        <section className="pt-card stack rw-card rw-grid__wide" aria-labelledby="or-hist" data-testid="or-history">
          <h2 className="d4" id="or-hist">{REWARDS.historyTitle}</h2>
          {(r.history ?? []).length > 0 ? <ul className="rw-list">{newestFirst(r.history!, 'at').map((x, i) => (
            <li key={i} className="rw-list__row"><span className="rw-list__main"><b>{x.title}</b><small>{fmtDay(x.at)}{x.detail ? `. ${x.detail}` : ''}</small></span>{x.amount_cents ? <span className="rw-list__amt">{dollars(x.amount_cents)}</span> : null}</li>))}</ul>
            : <div className="pt-empty"><p className="d4">{REWARDS.nothingTitle}</p><p className="muted">{REWARDS.nothingBody}</p></div>}
          {r.rules && <details className="rw-more"><summary>{REWARDS.rules}</summary><ul className="rw-rules">{r.rules.map((x) => <li key={x}>{x}</li>)}</ul></details>}
        </section>
        </>}
      </div>
    </>
  );
}
