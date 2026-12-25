'use client';
import { newestFirst } from '@/lib/sort';
import { dayClockTo } from '@/lib/clock'; // the same words on the server and in every browser (Intl's "p.m." differs by ICU: React #418)
import { noTags, prefLabel } from './pref-label';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { markRead, setMarketing, setPreference } from '@/server/actions/portal';
import type { Notice, NoticePref } from './types';
import { useAct } from './useAct';
import { NOTICES as W } from '@/features/app-words/owner-account';

/** `max`: only the newest this many, with a button for the rest (a year of notices pushed the settings under it far down the page). */
export function NoticeList({ items, max }: { items: Notice[]; max?: number }) {
  const router = useRouter();
  const a = useAct();
  const [all, setAll] = useState(false);
  const sorted = newestFirst(items, 'created_at');
  const shown = all || !max || items.length <= max + 2 ? sorted : sorted.slice(0, max);
  const unread = items.filter((n) => !n.read_at);
  if (!items.length) return <div className="pt-empty"><p className="d4">{W.emptyTitle}</p><p className="muted">{W.emptyBody}</p></div>;
  return (
    <div className="stack">
      {unread.length > 0 && <div><button className="btn btn--ghost btn--sm" type="button" disabled={a.pending} onClick={() => a.run(() => markRead(null), () => router.refresh())}>{W.markAll}</button></div>}
      <ul className="pt-notes">
        {/* order: sorted newest first above */ shown.map((n) => (
          <li key={n.id} className={n.read_at ? '' : 'is-unread'}>
            <div className="stack" style={{ gap: 'var(--s-1)' }}>
              <p className="pt-notes__title">{noTags(n.title)}{!n.read_at && <span className="vh">{W.unread}</span>}</p>
              {n.body && <p className="small muted">{noTags(n.body)}</p>}
              <p className="xs muted">{dayClockTo(n.created_at)}</p>
              <div className="row">
                {n.url && /^\/(?!\/)/.test(n.url) && <a className="link" href={n.url}>{W.open}</a>}
                {!n.read_at && <button className="btn btn--quiet btn--sm" type="button" onClick={() => a.run(() => markRead([n.id]), () => router.refresh())}>{W.markOne}</button>}
              </div>
            </div>
          </li>
        ))}
      </ul>
      {shown.length < items.length && <div><button className="btn btn--ghost btn--sm" type="button" onClick={() => setAll(true)} data-testid="notices-older">{W.older(items.length - shown.length)}</button></div>}
    </div>
  );
}

export function Preferences({ prefs, marketing, marketingText }: { prefs: NoticePref[]; marketing: boolean; marketingText: string }) {
  const router = useRouter();
  const a = useAct();
  const [mk, setMk] = useState(marketing);
  const mutable = prefs.filter((p) => p.user_can_mute);
  return (
    <div className="stack-lg">
      <div className="stack">
        <label className="check">
          <input type="checkbox" role="switch" className="switch" checked={mk} onChange={(e) => { const v = e.target.checked; setMk(v); a.run(() => setMarketing(v), () => router.refresh()); }} />
          <span><b>{W.marketing}</b> {marketingText}</span>
        </label>
        <p className="small muted">{W.always}</p>
      </div>
      {mutable.length > 0 && (
        <div className="pt-prefs" role="group" aria-label="Optional messages">
          {mutable.map((p) => (
            <div key={p.code}>
              <span>{prefLabel(p.code, p.subject)}</span>
              <label className="check"><input type="checkbox" role="switch" className="switch" checked={p.email_enabled} onChange={(e) => a.run(() => setPreference(p.code, e.target.checked, p.in_app_enabled), () => router.refresh())} /><span>Email</span></label>
              <label className="check"><input type="checkbox" role="switch" className="switch" checked={p.in_app_enabled} onChange={(e) => a.run(() => setPreference(p.code, p.email_enabled, e.target.checked), () => router.refresh())} /><span>Here</span></label>
            </div>
          ))}
        </div>
      )}
      {a.res && !a.res.ok && <p className="alert alert--error" role="alert"><span>{a.res.message}</span></p>}
    </div>
  );
}
