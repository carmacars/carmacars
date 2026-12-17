'use client';
import '@/styles/push.css';
import Link from '@/components/Link';
import { useState, useSyncExternalStore } from 'react';
import { ShareIcon } from './PushAlertsCard';
import type { PushRole } from './topics';
import { usePushDevice } from './usePushDevice';
import { phoneStore } from './AppDownload';
import { alertsAnswered } from '@/server/actions/push';
import type { AppLinks } from '@/lib/site';
import type { AlertsAsk } from '@/server/push';

// Phone and browser alerts (migration 0300): one short invitation on each portal's first page, on a device that can
// show alerts and has not turned them on. REQ-670: it takes over the screen on every portal page and says why; "Not now" hides
// it for 4 hours on this device, then it is back until alerts are on. Never shown to automation (a
// crawler or a test browser), and never while an Admin views a portal as someone else (the layout leaves it out).
// 0523: when the database says this person must be asked (an owner once their application is approved, staff at their
// first sign-in), the invitation shows whatever this device remembers, and the answer is kept for every device. A phone
// browser that cannot show alerts gets the store app's link instead, once it is set in Program settings.
const KEY = 'cc-push-prompt';
const QUIET_HOURS = 4;

const WHAT: Record<PushRole, string> = {
  renter: 'Your offer, pickup details and our messages, the moment they happen.',
  owner: 'New bookings of your cars, payouts and incidents, the moment they happen.',
  investor: 'Returns paid and new statements, the moment they are ready.',
  staff: 'New requests, replies to answer and urgent alerts, the moment they happen.',
  field: 'New and changed jobs, the moment they are assigned.',
  admin: 'New requests, payments, messages and urgent alerts, the moment they happen.'
};
export const SETTINGS: Record<PushRole, string> = {
  renter: '/account/profile', owner: '/owner/account', investor: '/investor/profile', staff: '/staff/profile', field: '/staff/field/profile', admin: '/admin/alerts?tab=settings'
};

const WHY = 'Without alerts you miss what needs you: a message you must answer, a payment, a pickup that changes. Turning them on takes one tap, and you choose what reaches you in your settings.';

const noop = () => () => undefined;
function dismissed(key = KEY): boolean {
  try { const t = Number(localStorage.getItem(key)); return t > 0 && Date.now() - t < QUIET_HOURS * 3_600_000; } catch { return false; }
}

/** A useful moment to ask (0466): a renter whose booking is confirmed, for example. Its own "Not now", its own words. */
export interface PushMoment { key: string; title: string; text: string }

const NO_APPS: AppLinks = { ios: null, android: null };
export function PushPrompt({ publicKey, portal, native = false, moment, ask = null, apps = NO_APPS }:
  { publicKey: string | null; portal: PushRole; home?: string | string[]; native?: boolean; moment?: PushMoment; ask?: AlertsAsk | null; apps?: AppLinks }) {
  const key = moment ? `${KEY}-${moment.key}` : KEY;
  const must = ask?.ask === true;
  // asked on this device in the last 4 hours (unless the database says ask now), or a test browser: no invitation (the
  // server render never has one)
  const quiet = useSyncExternalStore(noop, () => (!must && dismissed(key)) || navigator.webdriver === true, () => true);
  const store = useSyncExternalStore(noop, () => (native ? null : phoneStore(navigator.userAgent, apps)), () => null);
  const [closed, setHidden] = useState(false);
  const [done, setDone] = useState(false);
  const d = usePushDevice(publicKey, portal, null, { readState: false, native });
  // r48 CM (3113): alerts stopped on this device without the person turning them off: said on every page, every time,
  // until they are back (the permission was reset, or the browser's subscription expired and could not renew by itself)
  const lost = !native && !closed && !done && !!d.state?.lost && (d.status === 'ready' || d.status === 'blocked');
  if (lost) {
    const blocked = d.status === 'blocked';
    return (
      <aside className="pa-prompt pa-prompt--full" aria-label="Phone alerts" data-testid="push-lost" role="alertdialog" aria-modal="true">
        <span className="pa-prompt__icon" aria-hidden="true"><Bell /></span>
        <div className="pa-prompt__text">
          <p className="pa-prompt__title">Alerts stopped on this device</p>
          <p className="small">{blocked ? 'This browser blocks CarmaCars alerts now. Allow notifications for carmacars.ca (the icon in the address bar, or the browser\'s site settings), then press Turn on.'
            : 'Your device needs permission again. Press Turn on and allow notifications.'}</p>
          {d.error && <p className="small pa-prompt__error" role="alert">{d.error}</p>}
        </div>
        <div className="pa-prompt__actions">
          <button type="button" className="btn btn--primary btn--sm" disabled={d.busy} onClick={async () => { if (await d.turnOn()) setDone(true); }} data-testid="push-lost-on">{d.busy ? 'Turning on…' : 'Turn on'}</button>
        </div>
      </aside>
    );
  }
  if (quiet || closed || d.status === 'loading' || ask?.why === 'on') return null;
  const canPush = !!publicKey || native;
  const appOnly = !done && !(canPush && (d.status === 'ready' || d.status === 'ios_install')) && !!store;
  if (!done && !appOnly && !(canPush && (d.status === 'ready' || d.status === 'ios_install'))) return null;
  const answer = (a: 'on' | 'later') => { if (must) void alertsAnswered(a).catch(() => undefined); };
  const notNow = () => { try { localStorage.setItem(key, String(Date.now())); } catch { /* private mode */ } answer('later'); setHidden(true); };

  if (done) {
    return (
      <aside className="pa-prompt pa-prompt--done" aria-label="Phone alerts" data-testid="push-prompt">
        <span className="pa-prompt__icon" aria-hidden="true"><Bell /></span>
        <div className="pa-prompt__text" role="status"><p className="pa-prompt__title">Alerts are on for this device</p>
          <p className="small">Choose what alerts you in <Link prefetch={false} className="link" href={SETTINGS[portal]}>your settings</Link>.</p></div>
        <div className="pa-prompt__actions"><button type="button" className="btn btn--quiet btn--sm" onClick={() => setHidden(true)}>Close</button></div>
      </aside>
    );
  }
  if (appOnly) {
    return (
      <aside className="pa-prompt pa-prompt--full" aria-label="Phone alerts" data-testid="push-prompt" data-ask={ask?.why ?? undefined} role="alertdialog" aria-modal="true">
        <span className="pa-prompt__icon" aria-hidden="true"><Bell /></span>
        <div className="pa-prompt__text"><p className="pa-prompt__title">Get alerts on your phone</p><p className="small">{WHAT[portal]}</p><p className="small">{WHY}</p></div>
        <div className="pa-prompt__actions">
          <a className="btn btn--primary btn--sm" href={store!} rel="noopener" target="_blank" onClick={() => answer('on')} data-testid="push-prompt-app">Download the CarmaCars app</a>
          <button type="button" className="btn btn--quiet btn--sm" onClick={notNow} data-testid="push-prompt-later">Not now</button>
        </div>
      </aside>
    );
  }
  const ios = d.status === 'ios_install';
  return (
    <aside className="pa-prompt pa-prompt--full" aria-label="Phone alerts" data-testid="push-prompt" data-ask={ask?.why ?? undefined} role="alertdialog" aria-modal="true">
      <span className="pa-prompt__icon" aria-hidden="true"><Bell /></span>
      <div className="pa-prompt__text">
        <p className="pa-prompt__title">{ios ? 'Get CarmaCars alerts on your iPhone' : moment ? moment.title : native ? 'Get alerts on this phone' : 'Get alerts on this device'}</p>
        <p className="small">{ios ? (store ? <>Download the CarmaCars app, or tap <b>Share</b> <ShareIcon /> then <b>Add to Home Screen</b>.</> : <>Tap <b>Share</b> <ShareIcon /> then <b>Add to Home Screen</b>. Open CarmaCars from there to turn alerts on.</>) : moment ? moment.text : WHAT[portal]}</p>
        <p className="small">{WHY}</p>
        {d.error && <p className="small pa-prompt__error" role="alert">{d.error}</p>}
      </div>
      <div className="pa-prompt__actions">
        {ios && store && <a className="btn btn--primary btn--sm" href={store} rel="noopener" target="_blank" onClick={() => answer('on')} data-testid="push-prompt-app">Download the CarmaCars app</a>}
        {!ios && <button type="button" className="btn btn--primary btn--sm" disabled={d.busy} onClick={async () => { if (await d.turnOn()) { answer('on'); setDone(true); } }} data-testid="push-prompt-on">{d.busy ? 'Turning on…' : 'Turn on'}</button>}
        <button type="button" className="btn btn--quiet btn--sm" onClick={notNow} data-testid="push-prompt-later">Not now</button>
      </div>
    </aside>
  );
}

function Bell() {
  return (
    <svg viewBox="0 0 24 24" width="22" height="22" focusable="false">
      <path d="M6 16.5V11a6 6 0 1 1 12 0v5.5l1.5 2h-15z" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" />
      <path d="M10 20.5a2 2 0 0 0 4 0" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
    </svg>
  );
}
