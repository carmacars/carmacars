'use client';
import { useId, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { setShiftFeed } from '@/server/actions/shift-feed';
import { appleAddUrl, CALS, calUrl, feedUrl, googleAddUrl, outlookAddUrl, type FeedScope } from './links';

// r50 (5050): one feed's controls: make the link, copy it, add it to a calendar in one click, regenerate it (the old
// address stops working) or turn it off. A press that changes the link asks once more before it goes.
// REQ-322 (Nov 29): one "Add to my calendar" button opens the choice of Google, Apple or Outlook.
// REQ-322 (Dec 4): "Connect Google Calendar" is one press (the link is made and Google's Add page opens) and one tap on Google's Add:
// two steps, for any staff member, with no Google sign-in screen of ours.
export function ShiftFeedControls({ scope, url, site }: { scope: FeedScope; url: string | null; site: string }) {
  const router = useRouter();
  const id = useId().replace(/:/g, '');
  const [pending, start] = useTransition();
  const [copied, setCopied] = useState<string | null>(null);
  const [ask, setAsk] = useState<'regenerate' | 'revoke' | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [, setMade] = useState(false);
  const run = (action: 'create' | 'regenerate' | 'revoke') => start(async () => {
    setErr(null);
    const r = await setShiftFeed(scope, action);
    if (!r.ok) { setErr(r.message); return; }
    setAsk(null);
    if (action === 'create') setMade(true);
    router.refresh();
  });
  // the press opens the tab first (a browser allows that only inside the press), then the link is made, then the tab goes to Google
  const connect = () => {
    const w = typeof window !== 'undefined' ? window.open('', '_blank') : null;
    start(async () => {
      setErr(null);
      const r = await setShiftFeed(scope, 'create');
      const token = r.ok ? r.data.feeds.find((f) => f.scope === scope)?.token ?? null : null;
      if (!r.ok || !token) { w?.close(); setErr(r.ok ? 'The calendar link could not be made. Please try again.' : r.message); return; }
      const to = googleAddUrl(feedUrl(site, token));
      if (w) w.location.href = to; else window.location.href = to;
      setMade(true);
      router.refresh();
    });
  };
  if (!url) {
    return (
      <div className="stack">
        <div className="row">
          <button type="button" className="btn btn--primary btn--sm" disabled={pending} aria-busy={pending || undefined} onClick={connect} data-testid={`shift-feed-connect-${scope}`}>{pending ? 'Working' : 'Connect Google Calendar'}</button>
          <button type="button" className="btn btn--ghost btn--sm" disabled={pending} aria-busy={pending || undefined} onClick={() => run('create')} data-testid={`shift-feed-create-${scope}`}>{pending ? 'Working' : 'Add to my calendar'}</button>
        </div>
        {err && <p className="alert alert--error" role="alert"><span>{err}</span></p>}
      </div>
    );
  }
  return (
    <div className="stack">
      <label className="small" htmlFor={`sf-${id}`}>Your private calendar link (keep it to yourself: anyone with it sees the shifts)</label>
      <input className="input" id={`sf-${id}`} readOnly value={url} onFocus={(e) => e.currentTarget.select()} data-testid={`shift-feed-url-${scope}`} />
      {CALS.map((c) => {
        const u = calUrl(url, c.cal);
        const t = c.cal === 'shifts' ? '' : `-${c.cal}`;
        return (
          <div key={c.cal} className="stack" data-testid={`shift-feed-cal-${scope}-${c.cal}`}>
            <p className="small"><strong>{c.name}</strong>: {c.what}</p>
            <div className="row" style={{ flexWrap: 'wrap', alignItems: 'flex-start' }}>
              <a className="btn btn--primary btn--sm" href={googleAddUrl(u)} target="_blank" rel="noopener noreferrer" data-testid={`shift-feed-connect${t}-${scope}`}>Add {c.name.toLowerCase()} to Google Calendar</a>
              <details className="sf-add" data-testid={`shift-feed-add${t}-${scope}`}>
                <summary className="btn btn--ghost btn--sm">Apple or Outlook</summary>
                <div className="row" style={{ marginTop: 'var(--s-2)', flexWrap: 'wrap' }}>
                  <a className="btn btn--ghost btn--sm" href={appleAddUrl(u)} data-testid={`shift-feed-apple${t}-${scope}`}>Apple Calendar</a>
                  <a className="btn btn--ghost btn--sm" href={outlookAddUrl(u, `CarmaCars ${c.name.toLowerCase()}`)} target="_blank" rel="noopener noreferrer" data-testid={`shift-feed-outlook${t}-${scope}`}>Outlook</a>
                </div>
              </details>
              <button type="button" className="btn btn--ghost btn--sm" onClick={() => { void navigator.clipboard?.writeText(u).then(() => { setCopied(c.cal); setTimeout(() => setCopied(null), 1500); }).catch(() => setCopied(null)); }} data-testid={`shift-feed-copy${t}-${scope}`}>{copied === c.cal ? 'Copied' : 'Copy link'}</button>
            </div>
          </div>
        );
      })}
      <div className="row" style={{ flexWrap: 'wrap', alignItems: 'flex-start' }}>
        <button type="button" className="btn btn--quiet btn--sm" disabled={pending} aria-busy={pending && ask === 'regenerate' ? true : undefined} onClick={() => (ask === 'regenerate' ? run('regenerate') : setAsk('regenerate'))} data-testid={`shift-feed-regenerate-${scope}`}>{ask === 'regenerate' ? 'Yes, make a new link' : 'Regenerate link'}</button>
        <button type="button" className="btn btn--quiet btn--sm" disabled={pending} aria-busy={pending && ask === 'revoke' ? true : undefined} onClick={() => (ask === 'revoke' ? run('revoke') : setAsk('revoke'))} data-testid={`shift-feed-revoke-${scope}`}>{ask === 'revoke' ? 'Yes, turn it off' : 'Turn off'}</button>
      </div>
      {ask && <p className="small" role="status">{ask === 'regenerate' ? 'The old link stops working: calendars that use it stop updating. Add the new one.' : 'The link stops working and the calendar stops updating.'} <button type="button" className="btn btn--quiet btn--sm" onClick={() => setAsk(null)}>Cancel</button></p>}
      {err && <p className="alert alert--error" role="alert"><span>{err}</span></p>}
    </div>
  );
}
