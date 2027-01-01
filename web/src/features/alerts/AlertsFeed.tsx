'use client';
import { stop } from '@/lib/clock';
import { newestFirst } from '@/lib/sort';
import '@/styles/alerts.css';
import Link from '@/components/Link';
import { useEffect, useRef, useState, useTransition } from 'react';
import { markAlertsRead, snoozeAlert } from '@/server/actions/alerts';
import { ago, FILTERS, TIER_LABEL, type AlertFilter, type AlertItem } from './types';
import { countsChanged } from './counts';
import { hotTone, kindWords, lineText, reasonsOf, scoreOf, TONE_WORDS, urgentIds } from './person';

// The staff Alerts feed (migration 0466), behind the bell of the Admin and staff portals: every alert of the person,
// newest first. Seeing one marks it read (REQ-900), so does opening it; urgent ones can be snoozed for 30 minutes (the phone alert comes again then
// and its escalation waits).
const hhmm = (iso: string) => new Date(iso).toLocaleTimeString('en-CA', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'America/Toronto' });

export function AlertsFeed({ initial, filter, base }: { initial: AlertItem[]; filter: AlertFilter; base: string }) {
  const [items, setItems] = useState(initial);
  // REQ-1192: a new alert joins the open page when the page is read again (LiveRefresh); what was read here stays in the list
  const [from, setFrom] = useState(initial);
  if (from !== initial) {
    setFrom(initial);
    const have = new Set(items.map((x) => x.id));
    const fresh = initial.filter((x) => !have.has(x.id));
    if (fresh.length) setItems([...fresh, ...items]);
  }
  const [msg, setMsg] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const [now] = useState(() => Date.now());
  const unread = items.filter((x) => !x.read_at).length;

  const read = (ids: string[] | null) => {
    const now = new Date().toISOString();
    setItems((xs) => xs.map((x) => (ids === null || ids.includes(x.id) || x.ids?.some((i) => ids.includes(i)) ? { ...x, read_at: x.read_at ?? now } : x)));
    start(async () => { const r = await markAlertsRead(ids); if (!r.ok) setMsg(r.message); else countsChanged(); });
  };
  // REQ-900 (Dec 7): an alert is read once it has been on screen, so the bell clears by looking; it stays in the list
  // (Mark read, which hid it from the unread view, is no longer the only way). A moment's delay, so a flick past does not count.
  // REQ-1372: opening the feed leaves no number behind, also for alerts older than the list shows. The Urgent view reads
  // only what it shows. A later refresh of the page reads again only when it brought a new alert.
  const swept = useRef(false);
  useEffect(() => {
    const ids = initial.filter((x) => !x.read_at).flatMap((x) => x.ids ?? [x.id]).slice(0, 200);
    if (!ids.length && (filter === 'urgent' || swept.current)) return;
    const t = window.setTimeout(() => { swept.current = true; read(filter === 'urgent' ? ids : null); }, 1500);
    return () => window.clearTimeout(t);
  }, [initial, filter]);
  // a joined card snoozes each of its urgent alerts (its newest one may not be the urgent one)
  const snooze = (card: AlertItem) => start(async () => {
    let r: Awaited<ReturnType<typeof snoozeAlert>> = { ok: true, data: null };
    for (const id of urgentIds(card)) { const one = await snoozeAlert(id, 30); if (!one.ok || one.data) r = one; if (!one.ok) break; }
    if (!r.ok) { setMsg(r.message); return; }
    const until = r.data;
    setItems((xs) => xs.map((x) => (x.id === card.id ? { ...x, snoozed_until: until } : x)));
    setMsg(r.data ? `Snoozed until ${stop(hhmm(r.data))} It comes again then.` : 'Already read.');
  });

  return (
    <section className="al" aria-labelledby="al-title" data-testid="alerts-feed">
      <div className="al__bar">
        <h2 className="vh" id="al-title">Alerts</h2>
        <nav className="al__filters" aria-label="Show">
          {FILTERS.map(([f, label]) => (
            <Link prefetch={false} scroll={false} key={f} href={f === 'unread' ? base : `${base}?f=${f}`} className="al__chip" aria-current={f === filter ? 'page' : undefined} data-testid={`alerts-filter-${f}`}>{label}</Link>
          ))}
        </nav>
        <span className="al__right">
          {unread > 0 && <span className="al__count" data-testid="alerts-unread">{unread} unread</span>}
          {unread > 0 && <button type="button" className="btn btn--quiet btn--sm al__all" onClick={() => read(null)} disabled={pending} data-testid="alerts-read-all">Mark all read</button>}
        </span>
      </div>
      {msg && <p className="small al__msg" role="status">{msg}</p>}
      {items.length === 0 ? (
        <p className="al__empty" data-testid="alerts-empty">{filter === 'unread' ? 'Nothing unread. You are up to date.' : filter === 'urgent' ? 'No urgent alerts.' : 'No alerts yet. New leads, requests, payments and anything urgent show here.'}</p>
      ) : (
        <ul className="al__list" data-testid="alerts-list">
          {newestFirst(items, 'created_at').map((x) => (
            <li key={x.id} className={`al__item al__item--${x.tier}${x.read_at ? '' : ' is-unread'}`} data-testid="alert-item" data-tier={x.tier}>
              <span className="al__dot" aria-hidden="true" />
              <div className="al__main">
                <Link prefetch={false} href={x.url || '/'} className="al__title" onClick={() => { if (!x.read_at) read(x.ids ?? [x.id]); }}>
                  {!x.read_at && <span className="vh">Unread: </span>}{x.title}
                </Link>
                {x.lines && x.lines.length > 1 && <span className="al__n" data-testid="alert-count">{x.lines.length} alerts in a row</span>}
                <Hot x={x} />
                {x.lines && x.lines.length > 1
                  ? (
                    <ol className="al__lines" aria-label={`${x.lines.length} alerts, oldest first`} data-testid="alert-lines">
                      {newestFirst(x.lines, 'created_at').map((l) => (
                        <li key={l.id} className={l.read_at ? '' : 'is-unread'}>
                          <time dateTime={l.created_at} suppressHydrationWarning>{hhmm(l.created_at)}</time>
                          <span className="al__kind">{kindWords(l.code)}</span>
                          <Link prefetch={false} href={l.url || '/'} className="al__text" onClick={() => { if (!x.read_at) read(x.ids ?? [x.id]); }}>{lineText(l)}</Link>
                        </li>))}
                    </ol>)
                  : x.body && <p className="al__body">{x.body}</p>}
                {x.names && x.ids && x.ids.length > 1 && <details className="al__who small" data-testid="alert-who"><summary>Who ({x.names.length})</summary>{x.names.join(', ')}</details>}
                <p className="al__meta">
                  <span className={`al__tier al__tier--${x.tier}`}>{TIER_LABEL[x.tier]}</span>
                  <span>{x.group}</span>
                  <time dateTime={x.created_at} suppressHydrationWarning>{ago(x.created_at, now)}</time>
                  {x.snoozed_until && !x.read_at && <span suppressHydrationWarning>{new Date(x.snoozed_until).getTime() > now ? `Snoozed until ${hhmm(x.snoozed_until)}` : ''}</span>}
                </p>
              </div>
              {!x.read_at && (
                <div className="al__acts">
                  {x.tier === 'urgent' && <button type="button" className="btn btn--ghost btn--sm" onClick={() => snooze(x)} disabled={pending} data-testid="alert-snooze">Snooze 30 min</button>}
                  <button type="button" className="btn btn--quiet btn--sm" onClick={() => read(x.ids ?? [x.id])} disabled={pending} data-testid="alert-read">Mark read</button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** REQ-1248: a hot visitor alert shows the score out of 100, its colour band and the reasons. */
function Hot({ x }: { x: AlertItem }) {
  const l = x.code === 'staff_hot_visitor' ? x : x.lines?.find((y) => y.code === 'staff_hot_visitor');
  if (!l) return null;
  const src = { code: 'staff_hot_visitor', body: l.body, data: x.data };
  const score = scoreOf(src);
  const reasons = reasonsOf(src);
  if (score === null && !reasons.length) return null;
  const tone = score === null ? null : hotTone(score);
  return (
    <div className={`al__hot${tone ? ` al__hot--${tone}` : ''}`} data-testid="alert-hot">
      {score !== null && tone && (
        <p className="al__score" data-testid="alert-score"><b>{score}</b><span className="al__of" aria-hidden="true">/100</span><span className="vh"> out of 100,</span> <span className="al__band">{TONE_WORDS[tone]}</span>
          <span className="al__meter" aria-hidden="true"><span style={{ width: `${Math.min(100, score)}%` }} /></span></p>)}
      {reasons.length > 0 && (
        <ul className="al__reasons" aria-label="Why this visitor is hot" data-testid="alert-reasons">
          {reasons.map((r, i) => <li key={i} title={r.why}>{typeof r.weight === 'number' && <b>+{r.weight}</b>} {r.label}</li>)}
        </ul>)}
    </div>
  );
}
