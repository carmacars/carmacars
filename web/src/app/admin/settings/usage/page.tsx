import { newestFirst } from '@/lib/sort';
import Link from '@/components/Link';
import { pageMeta } from '@/features/seo/meta';
import { page } from '@/server/admin/api';
import { Card, PageHead, t, d } from '@/features/admin/ui';
import { plain, stop } from '@/features/admin/words';
import { Act } from '@/features/admin/Act';
import { UsageAllow } from '@/features/usage/UsageAllow';
import { paidCost, share, shortLabel, usd, type ServiceState } from '@/features/usage/model';
import { UsageChart } from '@/features/usage/UsageChart';
import { EmailSetup } from '@/features/usage/UsageCards';

export const dynamic = 'force-dynamic';
export const metadata = pageMeta({ title: 'Usage', path: '/admin/settings/usage', noindex: true, description: 'Included allowances of every metered service, what is used, and paid usage.' });

type Row = ServiceState & { history: Array<{ day: string; used: number }>; decisions: Array<{ decision: string; until: string; starts_on: string; ends_on: string; cap_usd: number | null; at: string; by: string | null }> };
interface Data { services: Row[]; alerts: Array<{ service: string; level: number; period_start: string; at: string; emailed_at: string | null; email_note: string | null }>; alert_email: string; cloudflare_at: string | null;
  /** REQ-235 (7150): Google address lookups, today against the daily cap and this month against the free 10,000 */
  /** REQ-1407: what the paid AI cost this month, by job */
  ai_month?: { usd: number; jobs: Array<{ purpose: string; label: string; calls: number; failed: number; usd: number }> };
  maps?: Array<{ sku: string; label: string; today: number; daily_cap: number; month: number; free_month: number }>;
  cached_only?: { on: boolean; since: string | null; line_pct: number; service: string | null; label: string | null; share_bps: number; used_text: string | null; included_text: string | null; resets_at: string } }

// Services the site no longer meters here (migration 5940 turned their rows off). Workers AI is paid again (REQ-836); its spend is the AI card (ai_month).
const RETIRED_SERVICES = new Set(['workers_ai', 'claude', 'workers_cpu', 'cf_email', 'supabase_egress']);
type Shrink = { max_px: number; old_days: number; old_px: number | null; waiting: number; shrunk: number; old_waiting: number; old_blocked: string | null };
const STATE: Record<string, string> = { ok: 'Within the allowance', warn: 'Near the allowance', paused: 'Used up: paused', paid: 'Used up: paid usage allowed', held: 'Used up: held', over: 'Used up: never paused, small cost', free: 'Free', used_up: 'Used up' };

// Settings > Usage (migration 0080): each metered service, what is used against what the plan includes, when it resets,
// whether paid usage is allowed and up to how much, and the last 30 days.
export default async function UsagePage() {
  const { read, user } = await page('/admin/settings/usage');
  const [u, shrink] = await Promise.all([read<Data>('usage'), read<Shrink>('photo_shrink').catch(() => null)]);
  const bytes = (s: Row) => s.unit === 'bytes';
  return (
    <>
      <PageHead title="Usage" kicker={<Link prefetch={false} className="link" href="/admin/settings">Settings</Link>} />
      <p className="small muted" style={{ maxWidth: '52rem' }} data-testid="usage-intro">What the plans include and what is used. Allowances alert at 80% and when used up. Alerts go to {u.alert_email}. Cloudflare figures: {u.cloudflare_at ? `last reported ${t(u.cloudflare_at)}` : 'not reported yet (the usage workflow sends them every hour)'}.</p>
      {/* REQ-367 (5813): the listing originals kept as 2000 px WebP, and the second shrink after 90 days */}
      {shrink && <Card title="Photo shrinking" testId="usage-photo-shrink" tone={shrink.old_blocked ? 'warn' : undefined}>
        <p className="small" data-testid="usage-photo-shrink-line">Listing photos&apos; original uploads are kept as WebP at most {shrink.max_px} px on the long side: <span className="tnum">{shrink.shrunk}</span> done, <span className="tnum">{shrink.waiting}</span> waiting (a few every 5 minutes). Storage warns at 70% of its allowance.</p>
        {shrink.old_blocked ? <p className="small adm-late" data-testid="usage-photo-shrink-old">{shrink.old_blocked}{shrink.old_waiting ? ` ${shrink.old_waiting} photos are older than ${shrink.old_days} days now.` : ''}</p>
          : <p className="small muted">After {shrink.old_days} days a photo&apos;s original is shrunk again to {shrink.old_px} px: <span className="tnum">{shrink.old_waiting}</span> waiting.</p>}
      </Card>}
      {/* 0320: whether Cloudflare Email Service sends, and the steps when it does not */}
      <EmailSetup userId={user.id} />
      {u.maps && <Card title="Google address lookups" testId="usage-maps">
        <dl className="pt-dl adm-kv">{u.maps.map((m) => (
          <div key={m.sku}><dt>{m.label}</dt><dd data-testid={`usage-maps-${m.sku}`}>Today <span className="tnum">{m.today.toLocaleString('en-CA')}</span> of {m.daily_cap.toLocaleString('en-CA')} (the cap). This month <span className="tnum">{m.month.toLocaleString('en-CA')}</span> of {m.free_month.toLocaleString('en-CA')} free.</dd></div>))}
        </dl>
      </Card>}
      {u.ai_month && <Card title="AI this month" testId="usage-ai-month" aside={<span className="small tnum" data-testid="usage-ai-month-total">{usd(u.ai_month.usd)}</span>}>
        <dl className="pt-dl adm-kv">{u.ai_month.jobs.slice(0, 8).map((j) => (
          <div key={j.purpose}><dt>{j.label}</dt><dd><span className="tnum">{usd(j.usd)}</span>, {j.calls.toLocaleString('en-CA')} calls{j.failed ? `, ${j.failed.toLocaleString('en-CA')} failed` : ''}</dd></div>))}
        </dl>
      </Card>}
      {/* 1860 (owner, 2026-10-31): from the Program setting's share of the month's Worker requests or CPU time, vehicle and SEO pages come from the edge copy only */}
      {u.cached_only && (
        <Card title="Cached pages" testId="usage-cached-only" tone={u.cached_only.on ? 'warn' : undefined}
          aside={<span className={`small${u.cached_only.on ? ' adm-late' : ''}`} data-testid="usage-cached-only-state">{u.cached_only.on ? 'On: cached pages only' : 'Off: pages are rendered as usual'}</span>}>
          <p className="small muted" style={{ maxWidth: '52rem' }}>From {u.cached_only.line_pct}% of the month&apos;s Worker allowance, vehicle and SEO pages are served from the saved copy. It switches back by itself under {u.cached_only.line_pct}% or on the 1st.</p>
          <dl className="pt-dl adm-kv">
            <div><dt>Highest share this month</dt><dd data-testid="usage-cached-only-share">{u.cached_only.label ? `${shortLabel(u.cached_only.label)}: ${u.cached_only.used_text} of ${u.cached_only.included_text} (${share(u.cached_only.share_bps)})` : 'Nothing measured yet'}</dd></div>
            <div><dt>{u.cached_only.on ? 'On since' : 'Next reset'}</dt><dd>{u.cached_only.on && u.cached_only.since ? t(u.cached_only.since) : t(u.cached_only.resets_at)}</dd></div>
          </dl>
        </Card>)}
      {/* r35 part C (owner, 2026-11-11): the emails' day is the capacity line above (Cloudflare + Resend), never Resend's part as a cap */}
      {/* order: the services, a fixed order */ u.services.filter((s) => s.service !== 'resend_day' && !RETIRED_SERVICES.has(s.service)).map((s) => {
        const cost = paidCost(s);
        return (
          <Card key={s.service} id={`usage-${s.service}`} title={shortLabel(s.label)} testId={`usage-${s.service}`} tone={s.state === 'paused' || s.state === 'held' ? 'warn' : undefined}
            aside={<span className={`small${s.state === 'paused' || s.state === 'held' ? ' adm-late' : ''}`} data-testid={`usage-${s.service}-state`}>{STATE[s.state] ?? s.state}</span>}>
            {!s.unlimited && (
              <div className="ug-meter" role="meter" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.min(100, Math.round(s.share_bps / 100))} aria-label={`${shortLabel(s.label)}: ${share(s.share_bps)} of the included allowance`}>
                <span className={`ug-meter__bar${s.share_bps >= 10000 ? ' is-over' : s.share_bps >= s.warn_bps ? ' is-warn' : ''}`} style={{ width: `${Math.min(100, s.share_bps / 100)}%` }} />
              </div>)}
            <dl className="pt-dl adm-kv">
              <div><dt>Used</dt><dd data-testid={`usage-${s.service}-used`}>{s.used_text} of {s.included_text}{s.unlimited ? '' : ` (${share(s.share_bps)})`}</dd></div>
              <div><dt>Period</dt><dd>{s.period === 'day' ? 'Each day, Toronto time' : s.period === 'month' ? 'Each month' : 'A size (no reset)'}{s.resets_at ? `. Resets ${t(s.resets_at)}` : ''}</dd></div>
              <div><dt>Paid usage</dt><dd data-testid={`usage-${s.service}-paid`}>{s.pause_mode === 'pause'
                ? (s.decision?.decision === 'allow' ? `Allowed until ${d(s.decision.ends_on)}, up to ${usd(s.decision.cap_usd)} (${usd(s.decision.spent_usd)} used)` : s.decision?.decision === 'keep_paused' ? 'Kept paused' : 'Not allowed: paused when used up (you are asked first)')
                : s.pause_mode === 'hold' ? 'Not possible on the free plan' : !s.usd_per_unit ? 'Never paused: not billed by use (see below for what to do when it gets close)' : 'Never paused (would stop bookings): billed at the rate below'}</dd></div>
              <div><dt>Rate</dt><dd>{s.upgrade_text && s.pause_mode !== 'pause' ? plain(`${s.price_text} ${s.upgrade_text}`) : plain(s.price_text)}{s.overage_usd > 0 ? ` Above the allowance so far: ${usd(s.overage_usd)}.` : ''}</dd></div>
              <div><dt>When used up</dt><dd>{plain(s.when_used_up)}</dd></div>
              <div><dt>Measured by</dt><dd>{plain(s.measured_by)}{s.measured_at ? ` ${stop(`Last figure ${t(s.measured_at)}`)}` : ' No figure yet.'}</dd></div>
            </dl>
            {!s.unlimited && <UsageChart s={s} history={s.history} />}
            <div className="row">
              {s.pause_mode === 'pause' && cost.canPay && <UsageAllow s={s} testId={`usage-page-allow-${s.service}`} />}
              {!s.unlimited && <Act action="usage_service_save" label="Change the allowance" title={`${shortLabel(s.label)}: the included allowance`} testId={`usage-edit-${s.service}`}
                payload={{ service: s.service }} refresh={['/admin/settings/usage']} done="Saved."
                fields={[bytes(s) ? { name: 'included_mb', label: 'Included (MB)', type: 'number', min: 0, value: Math.round(s.included / 1048576), required: true }
                                 : { name: 'included', label: `Included (${s.unit === 'microusd' ? 'micro-dollars' : s.unit.replace('_', ' ')})`, type: 'number', min: 0, value: s.included, required: true },
                         { name: 'warn_bps', label: 'Early warning at (%)', type: 'percent', value: s.warn_bps, required: true, hint: '80 sends the quiet alert at 80% of the allowance.' }]} />}
              {(s.service === 'supabase_egress' || s.unit === 'bytes' || s.service === 'workers_requests' || s.service === 'workers_cpu') && (
                <Act action="usage_reading_save" label="Enter a figure" title={`${shortLabel(s.label)}: a figure from the provider's dashboard`} testId={`usage-reading-${s.service}`}
                  payload={{ service: s.service }} refresh={['/admin/settings/usage']} done="Saved."
                  fields={[{ name: 'day', label: 'Day', type: 'date', required: true },
                           bytes(s) ? { name: 'used_mb', label: s.period === 'size' ? 'Size that day (MB)' : 'Used that day (MB)', type: 'number', min: 0, required: true }
                                    : { name: 'used', label: 'Used that day', type: 'number', min: 0, required: true }]} />)}
            </div>
            {s.decisions.length > 0 && <details className="todo__clear"><summary className="small muted">Paid usage answers ({s.decisions.length})</summary>
              <ul className="small muted">{newestFirst(s.decisions, 'at').map((x, i) => <li key={i}>{t(x.at)}: {x.decision === 'allow' ? `allowed until ${d(x.ends_on)}, up to ${usd(x.cap_usd)}` : 'kept paused'}{x.by ? `, by ${x.by}` : ''}</li>)}</ul></details>}
          </Card>
        );
      })}
      {u.alerts.length > 0 && (
        <Card title="Recent alerts" testId="usage-alerts">
          <ul className="small">{newestFirst(u.alerts, 'at').map((a, i) => <li key={i}>{t(a.at)}: {shortLabel(u.services.find((s) => s.service === a.service)?.label ?? a.service)} at {a.level}%{a.emailed_at ? (a.email_note ? ` (${a.email_note})` : ', emailed') : ', email waiting for the morning'}</li>)}</ul>
        </Card>)}
    </>
  );
}
