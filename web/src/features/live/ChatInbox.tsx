'use client';
import { newestFirst } from '@/lib/sort';
import { SentBy } from '@/features/sent-by/SentBy';
import { SkeletonLines } from '@/components/Skeleton';
import './live.css';
import Link from '@/components/Link';
import { useCallback, useEffect, useRef, useState } from 'react';
import { agoWords, aiPausedText, clock, closedWords, EVENT_WORDS, liveDo, liveRead, newWaitingMessages, seenFrom, STATUS_WORDS, type ChatMsg, type ChatRow, type Inbox, type Thread } from './staff';
import { poller } from '@/lib/poll/poll';
import { wantsWords } from '@/features/chat/ui';

import { WhyDisabled } from '@/components/WhyDisabled';
// Admin > Bookings > Live chat and the assistants' Live chat (migration 0060): every conversation, the assistant's or a
// person's, with the visitor's visit beside it. Take over (the assistant stops), reply, hand back, close; typing and
// unread counts; a waiting chat shows its minutes against the first reply target. The list refreshes every 5 seconds
// and the open chat every 2. Since 0370: the count is the chats that need a reply (the menu's badge), a desktop alert
// for each new visitor message waiting for staff, "AI replies paused: <reason>" when the assistant does not answer, and
// follow-ups (the visitor left with a phone or email) apart from the live chats.
export function ChatInbox({ initial, portal, openId }: { initial: Inbox; portal: 'admin' | 'va'; openId?: string }) {
  const [inbox, setInbox] = useState(initial);
  const [sel, setSel] = useState<string | null>(openId ?? initial.open.find((c) => c.needs_reply ?? c.status === 'waiting')?.id ?? initial.open[0]?.id ?? null);
  const [showClosed, setShowClosed] = useState(false);
  const [err, setErr] = useState('');
  const seen = useRef(seenFrom(initial.open));

  const refresh = useCallback(async () => {
    try {
      const n = await liveRead<Inbox>('chat_inbox');
      setInbox(n); setErr('');
      // a desktop alert for each new visitor message that waits for staff (Notify me, this browser)
      for (const c of newWaitingMessages(n.open, seen.current)) {
        if (n.prefs.desktop_alerts && typeof Notification !== 'undefined' && Notification.permission === 'granted') {
          try { new Notification(`Live chat ${c.number}: ${c.who}`, { body: c.last ?? c.human_reason ?? 'asked for a person', tag: `${c.id}:${c.last_visitor_id ?? 0}` }); } catch { /* not allowed here */ }
        }
      }
    } catch (e) { setErr(e instanceof Error ? e.message : 'Could not refresh'); }
  }, []);
  useEffect(() => {
    // 0320: every 5 seconds while in use, once a minute when nobody touched it for two (lib/poll)
    const due = poller(5000);
    const t = setInterval(() => { if (due()) void refresh(); }, 5000);
    return () => clearInterval(t);
  }, [refresh]);
  useEffect(() => { document.title = inbox.waiting ? `(${inbox.waiting}) Live chat | CarmaCars` : 'Live chat | CarmaCars'; }, [inbox.waiting]);

  const list = showClosed ? inbox.closed : inbox.open;
  const paused = aiPausedText(inbox.ai);
  return (
    <div className="lc" data-testid="chat-inbox">
      <div className="lc-top">
        <p className="small" data-testid="chat-counts">{inbox.waiting ? <b className="lc-wait">{inbox.waiting} {inbox.waiting === 1 ? 'chat needs' : 'chats need'} a reply</b> : 'No chat needs a reply.'}
          {inbox.followup ? <span className="muted"> {inbox.followup} to follow up by text or email.</span> : null} <span className="muted">{inbox.on_shift} on shift.</span>
          {' '}<span className="muted">Assistant today: {Math.round(inbox.budget.chat_neurons).toLocaleString('en-US')} neurons{typeof inbox.budget.tier_room === 'number' ? `, ${Math.round(inbox.budget.tier_room).toLocaleString('en-US')} left in the live share` : ''}.</span></p>
        <Prefs prefs={inbox.prefs} onSaved={refresh} />
      </div>
      {paused ? <p className="pt-note lc-paused" role="status" data-testid="chat-ai-paused">{paused}</p>
        : <p className="small muted" data-testid="chat-ai-on">AI replies on: the assistant answers first and hands over when asked or unsure.</p>}
      {err && <p className="pt-note" role="alert">{err}</p>}
      <div className="lc-grid">
        <nav className="lc-list" aria-label="Conversations">
          <div className="adm-chip-row" role="group" aria-label="Which chats">
            <button type="button" className={`btn btn--sm ${!showClosed ? 'btn--primary' : 'btn--quiet'}`} aria-pressed={!showClosed} onClick={() => setShowClosed(false)}>Open ({inbox.open.length})</button>
            <button type="button" className={`btn btn--sm ${showClosed ? 'btn--primary' : 'btn--quiet'}`} aria-pressed={showClosed} onClick={() => setShowClosed(true)}>Closed</button>
          </div>
          {!list.length ? <p className="small muted">{showClosed ? 'No chat closed in the last 7 days.' : 'No open chat. New chats appear here as visitors start them.'}</p> : (
            <ul>{/* order: the chat waiting for a person first */ list.map((c) => (
              <li key={c.id}>
                <button type="button" className={`lc-item${sel === c.id ? ' is-on' : ''}`} aria-current={sel === c.id ? 'true' : undefined} onClick={() => setSel(c.id)} data-testid="chat-item">
                  <span className="lc-item__top"><b>{c.who}</b>{c.unread > 0 && <span className="lc-unread" aria-label={`${c.unread} unread`}>{c.unread}</span>}</span>
                  <span className="lc-item__meta"><ChatInboxBadge c={c} />
                    {c.status === 'waiting' && !c.followup_at && c.waiting_minutes !== null && <span className={`small ${c.waiting_minutes >= c.target_minutes ? 'lc-late' : 'muted'}`}>{c.waiting_minutes} min (target {c.target_minutes})</span>}
                    {c.assigned_name && <span className="small muted">{c.assigned_name}</span>}</span>
                  <span className="small muted lc-item__last">{c.visitor_typing ? 'typing' : c.last ?? ''}</span>
                  <span className="small muted" suppressHydrationWarning>{c.number} · {agoWords(c.last_message_at)}{c.online ? ' · on the site' : ''}</span>
                </button>
              </li>))}</ul>)}
        </nav>
        {sel ? <ChatThread key={sel} id={sel} portal={portal} onChange={refresh} /> : <div className="lc-empty small muted">Choose a conversation.</div>}
      </div>
    </div>
  );
}

function ChatInboxBadge({ c }: { c: ChatRow }) {
  if (c.followup_at && c.status !== 'closed') return <span className="adm-b adm-b--wait" data-testid="chat-followup">Follow up by text/email</span>;
  if (c.status === 'closed') return <span className="adm-b adm-b--light">{closedWords(c.closed_reason) ?? STATUS_WORDS.closed}</span>;
  if (c.needs_reply) return <span className="adm-b adm-b--red" data-testid="chat-needs-reply">{c.status === 'waiting' ? STATUS_WORDS.waiting : 'Needs a reply'}</span>;
  return <span className={`adm-b ${c.status === 'human' ? 'adm-b--dark' : 'adm-b--wait'}`}>{STATUS_WORDS[c.status]}</span>;
}

function Prefs({ prefs, onSaved }: { prefs: Inbox['prefs']; onSaved: () => void }) {
  const save = async (p: Partial<Inbox['prefs']>) => {
    const next = { ...prefs, ...p };
    if (p.desktop_alerts && typeof Notification !== 'undefined' && Notification.permission === 'default') await Notification.requestPermission().catch(() => undefined);
    await liveDo('chat_prefs', next).catch(() => undefined);
    onSaved();
  };
  return (
    <fieldset className="lc-prefs"><legend className="small">Notify me</legend>
      <label className="check small"><input type="checkbox" checked={prefs.email_when_waiting} onChange={(e) => void save({ email_when_waiting: e.target.checked })} /><span>Email me when a chat waits (while I am on shift)</span></label>
      <label className="check small"><input type="checkbox" role="switch" className="switch" checked={prefs.desktop_alerts} onChange={(e) => void save({ desktop_alerts: e.target.checked })} /><span>Desktop alerts in this browser</span></label>
    </fieldset>
  );
}

function ChatThread({ id, portal, onChange }: { id: string; portal: 'admin' | 'va'; onChange: () => void }) {
  const [t, setT] = useState<Thread | null>(null);
  const [msgs, setMsgs] = useState<ChatMsg[]>([]);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  const last = useRef(0);
  const typed = useRef(0);
  const log = useRef<HTMLDivElement>(null);
  const load = useCallback(async () => {
    try {
      const n = await liveRead<Thread>('chat_thread', { id, after: last.current });
      setT(n);
      if (n.messages.length) { last.current = Math.max(last.current, ...n.messages.map((m) => m.id)); setMsgs((o) => [...o, ...n.messages.filter((m) => !o.some((x) => x.id === m.id))]); }
    } catch (e) { setNote(e instanceof Error ? e.message : 'Could not load'); }
  }, [id]);
  useEffect(() => {
    void load();
    // 0320: every 3 seconds in an open conversation while in use, once a minute when idle
    const due = poller(3000);
    const i = setInterval(() => { if (due()) void load(); }, 3000);
    return () => clearInterval(i);
  }, [load]);
  useEffect(() => { log.current?.scrollTo({ top: log.current.scrollHeight }); }, [msgs.length, t?.chat.visitor_typing]);

  const act = async (action: string, p: Record<string, unknown> = {}) => {
    setBusy(true); setNote('');
    try { await liveDo(action, { id, ...p }); await load(); onChange(); }
    catch (e) { setNote(e instanceof Error ? e.message : 'That did not work'); }
    setBusy(false);
  };
  if (!t) return <div className="lc-thread"><SkeletonLines lines={4} title /></div>;
  const c = t.chat;
  const s = t.session;
  const quote = portal === 'va' ? '/staff/quotes/new' : '/admin/bookings/new';
  return (
    <div className="lc-main">
      <section className="lc-thread" aria-labelledby="lc-h" data-testid="chat-thread">
        <header className="lc-thread__head">
          <div><h2 className="d4" id="lc-h">{c.who} <span className="muted small">{c.number}</span></h2>
            <p className="small muted" data-testid="thread-status">{STATUS_WORDS[c.status]}{c.assigned_name ? `: ${c.assigned_name}` : ''}{c.human_reason && c.status !== 'ai' ? ` · ${c.human_reason}` : ''}{c.offline ? ' · left after hours' : ''}{c.followup_at && c.status !== 'closed' ? ' · Follow up by text/email' : ''}{closedWords(c.closed_reason) ? ` · ${closedWords(c.closed_reason)}` : ''}</p></div>
          <div className="lc-acts">
            {c.status !== 'closed' && !(c.status === 'human' && t.mine) && <button type="button" className="btn btn--primary btn--sm" disabled={busy} onClick={() => void act('chat_take')}>Take over</button>}
            {c.status === 'human' && <button type="button" className="btn btn--quiet btn--sm" disabled={busy} onClick={() => void act('chat_hand_back')}>Hand back to the assistant</button>}
            {c.status !== 'closed' && <button type="button" className="btn btn--quiet btn--sm" disabled={busy} onClick={() => void act('chat_close')}>Close</button>}
            {c.email && <button type="button" className="btn btn--quiet btn--sm" disabled={busy} onClick={() => void act('chat_transcript').then(() => setNote(`A copy goes to ${c.email}.`))}>Email the transcript</button>}
          </div>
        </header>
        <div className="lc-log" ref={log} role="log" aria-live="polite" aria-label="Messages" tabIndex={0}>
          {/* order: a chat reads oldest first */ msgs.map((m) => m.sender === 'system' ? <p key={m.id} className={`ccw-sys lc-sys${m.meta?.staff_only ? ' lc-sys--staff' : ''}`} data-staff-note={m.meta?.staff_only ? 'true' : undefined}>{m.meta?.staff_only ? <b>Staff note: </b> : null}{m.body}</p> : (
            <div key={m.id} className={`lc-msg lc-msg--${m.sender}`} data-sender={m.sender}>
              <span className="lc-msg__who">{m.sender === 'visitor' ? c.who : m.sender === 'ai' ? 'Assistant' : m.staff_name ? <SentBy kind="message" by={m.staff_name} /> : m.name}{' '}<span className="muted">{clock(m.at)}</span></span>
              <p>{m.body}</p>
              {m.sender === 'ai' && Array.isArray((m.meta as { refused?: string[] })?.refused) && <span className="small muted">A reply was replaced by the rules: {((m.meta as { refused: string[] }).refused).join(', ')}</span>}
            </div>))}
          {c.visitor_typing && <p className="small muted">{c.who} is typing</p>}
        </div>
        {c.status !== 'closed' && (
          <form className="lc-form" onSubmit={async (e) => { e.preventDefault(); if (!text.trim()) return; const body = text; setText(''); await act('chat_reply', { body }); }}>
            <label className="vh" htmlFor="lc-reply">Reply</label>
            <textarea id="lc-reply" className="input" rows={2} maxLength={4000} value={text} placeholder={c.status === 'ai' ? 'Replying takes over from the assistant' : 'Write a reply'}
              onChange={(e) => { setText(e.target.value); if (Date.now() - typed.current > 3000) { typed.current = Date.now(); void liveDo('chat_typing', { id }).catch(() => undefined); } }}
              onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); (e.currentTarget.form as HTMLFormElement).requestSubmit(); } }} />
            <><button type="submit" className="btn btn--primary btn--sm" disabled={busy || !text.trim()} aria-describedby="why-chatinbox-165">Send</button><WhyDisabled id="why-chatinbox-165" why={((!text.trim())) ? 'Type the message first' : null} /></>
          </form>)}
        {note && <p className="small" role="status">{note}</p>}
      </section>
      <aside className="lc-side" aria-label="The visitor">
        <h3 className="d4">The visitor</h3>
        <dl className="pt-dl adm-kv">
          {c.email && <div><dt>Email</dt><dd>{c.email}</dd></div>}
          {c.phone && <div><dt>Phone</dt><dd>{c.phone}</dd></div>}
          <div><dt>Started on</dt><dd>{c.page ?? 'the site'}{c.car ? `: ${c.car}` : ''}</dd></div>
          {s && <div><dt>Now</dt><dd suppressHydrationWarning>{c.online ? `${s.current_page ?? 'the site'}${s.car ? `: ${s.car}` : ''}` : `left ${agoWords(s.last_seen_at)}`}</dd></div>}
          {s && <div><dt>This visit</dt><dd>{s.page_views} pages, visit {s.visit_number}{s.city ? `, ${s.city}` : ''}{s.device ? `, ${s.device}` : ''}</dd></div>}
          {s && typeof s.score === 'number' && <div><dt>Likely to book</dt><dd data-testid="chat-score">{s.score} of 100{(s.reasons?.length ?? 0) > 0 ? `: ${s.reasons!.map((r) => r.why || r.label).join(', ')}` : ''}</dd></div>}
        </dl>
        {s && s.signals.length > 0 && <p className="lv-badges">{s.signals.map((g, i) => <span key={i} className={`lv-badge lv-badge--${g.kind}`}>{g.label}</span>)}</p>}
        {/* REQ-1429: what they tapped on the chat's car cards, and what they asked for */}
        {t.picks && (t.picks.liked_names.length > 0 || t.picks.passed_names.length > 0 || Object.keys(t.picks.wants).length > 0) && (
          <dl className="pt-dl adm-kv" data-testid="chat-picks">
            {Object.keys(t.picks.wants).length > 0 && <div><dt>Looking for</dt><dd>{wantsWords(t.picks.wants)}</dd></div>}
            {t.picks.liked_names.length > 0 && <div><dt>Liked</dt><dd>{t.picks.liked_names.join(', ')}</dd></div>}
            {t.picks.passed_names.length > 0 && <div><dt>Not for them</dt><dd>{t.picks.passed_names.join(', ')}</dd></div>}
          </dl>)}
        {t.renter && (
          <div className="small"><p><b>{t.renter.name}</b>{portal === 'admin' && <> · <Link prefetch={false} className="link" href={`/admin/renters/${t.renter.id}`}>Renter page</Link></>}</p>
            {t.renter.bookings.length > 0 && <ul className="lc-bk">{t.renter.bookings.map((b) => <li key={b.number}><Link prefetch={false} className="link" href={`/${portal}/bookings/${encodeURIComponent(b.number)}`}>{b.number}</Link> <span className="muted">{b.status.replace(/_/g, ' ')}</span></li>)}</ul>}</div>)}
        {s && s.events.length > 0 && (<><h4 className="small">Pages</h4><ol className="lv-events">{/* cars: one visitor's steps */ newestFirst(s.events.filter((e) => e.kind !== 'page_leave'), 'at').slice(0, 15).map((e, i) => (
          <li key={i}><span className="muted">{clock(e.at)}</span> {EVENT_WORDS[e.kind] ?? e.kind}{e.kind === 'page_view' ? ` ${e.page ?? ''}` : ''}{e.car ? `: ${e.car}` : ''}{e.booking_number ? ` (${e.booking_number})` : ''}</li>))}</ol></>)}
        <p className="small"><Link prefetch={false} className="link" href={quote}>{portal === 'va' ? 'New quote' : 'Add a rental'}</Link> <span className="muted">for this visitor. If you handled this chat, choose &quot;I sourced this client&quot;; nothing is credited by itself.</span></p>
      </aside>
    </div>
  );
}
