'use client';
// REQ-1429: what the live chat draws under the assistant's answer: car cards with "I like it", "Not for me" and "Book
// this", car type buttons and a date picker. A liked car also goes to the visitor's saved cars (REQ-658).
import { useCallback, useEffect, useState } from 'react';
import { DateInput } from '@/components/DateInput';
import Link from '@/components/Link';
import { useCarList } from '@/features/car-lists/use-list';
import { useTorontoNow } from '@/lib/use-toronto-now';
import { bookAsk, CARD, cardPrice, datesAsk, typeAsk, type ChatCard, type ChatUiShown } from './chat-words';

export interface Tastes { liked: string[]; passed: string[]; set: (slug: string, liked: boolean | null) => void }

/** What this chat liked and turned down: read when the chat opens, written on a tap. */
export function useTastes(token: string | undefined): Tastes {
  const [t, setT] = useState<{ liked: string[]; passed: string[] }>({ liked: [], passed: [] });
  const call = useCallback((body: Record<string, unknown>) => fetch('/api/chat', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action: 'taste', token, ...body }), credentials: 'same-origin' })
    .then((r) => r.json() as Promise<{ ok?: boolean; liked?: string[]; passed?: string[] }>)
    .then((j) => { if (j.ok) setT({ liked: j.liked ?? [], passed: j.passed ?? [] }); })
    .catch(() => undefined), [token]);
  useEffect(() => { if (token) void call({}); }, [token, call]);
  const set = useCallback((slug: string, liked: boolean | null) => {
    setT((o) => ({ liked: [...o.liked.filter((s) => s !== slug), ...(liked === true ? [slug] : [])], passed: [...o.passed.filter((s) => s !== slug), ...(liked === false ? [slug] : [])] }));
    if (token) void call({ slug, liked });
  }, [token, call]);
  return { ...t, set };
}

export function ChatCars({ cars, tastes, onSay, busy }: { cars: ChatCard[]; tastes: Tastes; onSay: (words: string) => void; busy: boolean }) {
  const saved = useCarList('saved');
  return (
    <ul className="ccw-cars" data-testid="chat-cars">
      {/* cars: the assistant's own order, cheapest or best match first */}
      {cars.map((c) => {
        const p = cardPrice(c), liked = tastes.liked.includes(c.slug), passed = tastes.passed.includes(c.slug), kept = saved.list.includes(c.slug);
        const pick = (next: boolean | null) => { tastes.set(c.slug, next); if ((next === true) !== kept) saved.flip(c.slug); };
        if (passed) return (
          <li key={c.slug} className="ccw-car ccw-car--passed" data-testid="chat-car-passed">
            <span><b>{c.name}</b> {CARD.passed}</span>
            <button type="button" className="ccw-link" onClick={() => tastes.set(c.slug, null)}>{CARD.undo}</button>
          </li>);
        return (
          <li key={c.slug} className="ccw-car" data-testid="chat-car">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {c.photo && <img className="ccw-car__photo" src={c.photo} alt={c.name} width={320} height={213} loading="lazy" />}
            <div className="ccw-car__body">
              <p className="ccw-car__name">{c.name}</p>
              <p className="ccw-car__meta">{[c.cls, c.seats ? `${c.seats} seats` : ''].filter(Boolean).join(', ')}</p>
              <p className="ccw-car__price"><b className="num">{p.price}</b> {p.unit}</p>
              {p.deposit && <p className="ccw-car__meta">{p.deposit}</p>}
              <div className="ccw-car__btns">
                <button type="button" className="ccw-chip" aria-pressed={liked} onClick={() => pick(liked ? null : true)}>
                  <svg aria-hidden="true" viewBox="0 0 20 20" width="16" height="16"><path d="M10 16.5S3 12 3 7.5A3.5 3.5 0 0 1 10 6a3.5 3.5 0 0 1 7 1.5c0 4.5-7 9-7 9z" fill={liked ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="1.6" /></svg>
                  {liked ? CARD.liked : CARD.like}
                </button>
                <button type="button" className="ccw-chip" onClick={() => pick(false)}>{CARD.pass}</button>
              </div>
              <div className="ccw-car__btns">
                <button type="button" className="btn btn--primary btn--sm" disabled={busy} onClick={() => onSay(bookAsk(c))}>{CARD.book}</button>
                <Link prefetch={false} className="btn btn--quiet btn--sm" href={`/cars/${c.slug}`}>{CARD.view}</Link>
              </div>
            </div>
          </li>);
      })}
    </ul>
  );
}

export function ChatAsk({ ui, onSay, busy }: { ui: ChatUiShown; onSay: (words: string) => void; busy: boolean }) {
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const today = useTorontoNow({ day: true });
  return (
    <div className="ccw-ask">
      {ui.types && ui.types.length > 0 && (
        <div className="ccw-chips" role="group" aria-label={CARD.types} data-testid="chat-types">
          {ui.types.map((t) => <button key={t} type="button" className="ccw-chip" disabled={busy} onClick={() => onSay(typeAsk(t))}>{t}</button>)}
        </div>)}
      {ui.ask?.includes('dates') && (
        <form className="ccw-dates" data-testid="chat-dates" onSubmit={(e) => { e.preventDefault(); if (from && to > from) onSay(datesAsk(from, to)); }}>
          <label className="ccw-field"><span>{CARD.from}</span><DateInput type="date" className="input" min={today} value={from} onChange={(e) => setFrom(e.target.value)} /></label>
          <label className="ccw-field"><span>{CARD.to}</span><DateInput type="date" className="input" min={from || today} value={to} onChange={(e) => setTo(e.target.value)} /></label>
          <button type="submit" className="btn btn--primary btn--sm" disabled={busy || !from || !(to > from)}>{CARD.dates}</button>
        </form>)}
    </div>
  );
}
