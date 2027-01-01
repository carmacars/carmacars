'use client';
import './chat.css';
import { storedPath } from '@/lib/track/shared';
import { useCallback, useEffect, useRef, useState } from 'react';
import Link from '@/components/Link';
import { usePathname } from 'next/navigation';
import { clockTo } from '@/lib/clock';
import { browserRpc } from '@/lib/browser-rpc';
import { onBeaconReply, pageContext, sessionId, setChatOpen, visitorId, type BeaconReply } from './beacon';
import { SavedAsYouType, useCapture } from '@/features/capture/useCapture';
import { greetingAllowed, greetingWait, GREETINGS } from './greeting';
import { aiWriting } from './ai-writing';
import { keepClear } from './clear-of';
import { CARD, CHAT, chatStatus, contactAsk, PERSON_TAIL, typeAsk, withoutCarLines, type ChatUiShown } from './chat-words';
import { ChatAsk, ChatCars, useTastes } from './ChatCars';
import { ACCIDENT_HUB } from '@/features/accident-help/content';

// REQ-1171: a car accident in the visitor's words (not a scratch, a theft or a breakdown)
const ACCIDENT_WORDS = /\b(accident|crash(ed)?|collision|rear[- ]ended|hit (a|another|my)|totall?ed|write[- ]?off)\b/i;

import { WhyDisabled } from '@/components/WhyDisabled';
// Live chat (migration 0060), the visitor's side: a button in the corner, loaded after the page. The CarmaCars
// assistant answers first; "Talk to a person" (or anything it should not answer) brings a staff member, who can also
// start a chat from the Live visitors page. New messages are read straight from the database every few seconds
// while the chat is open (public.chat_poll, by the conversation's secret); sending goes through /api/chat.
type Msg = { id: number; at: string; sender: 'visitor' | 'ai' | 'staff' | 'system'; body: string; name?: string | null; pending?: boolean; ui?: ChatUiShown };
type Conv = { token: string; number: string; status: 'ai' | 'waiting' | 'human' | 'closed'; offline?: boolean; has_contact?: boolean; agent?: string | null };
type Poll = { ok: boolean; error?: string; number: string; status: Conv['status']; offline: boolean; staff_typing: boolean; has_contact: boolean; agent: string | null; messages: Msg[] };
const KEY = 'cc_chat';
const SKIP = 'cc_chat_contact_skip';
const store = { get: () => { try { return localStorage.getItem(KEY); } catch { return null; } }, set: (t: string | null) => { try { if (t) localStorage.setItem(KEY, t); else localStorage.removeItem(KEY); } catch { /* private mode */ } } };
const time = (iso: string) => clockTo(iso);
const device = () => (matchMedia('(max-width: 599px)').matches ? 'phone' : matchMedia('(max-width: 1024px)').matches ? 'tablet' : 'desktop');

// The greeting (0100): after chat_greeting_seconds on the site (45 by default, counted from the visit's first page in
// this tab), a small preview on the chat button with a first message from CarmaCars, for the page it opens on (the car
// on a car page, the service on a service page). Up to four times a visit, each one different (REQ-1501), never over a discount game (it waits for the game to
// close; the games' watcher marks <html data-cc-game> and sends cc:game), never in the portals, booking or payment
// pages (the database answers no greeting there). Automated browsers get it only when a test asks (cc_chat_greet_e2e).
const GREET = 'cc_chat_greet';
type GreetVisit = { start: number; done?: boolean; after?: number; n?: number; last?: number; back?: boolean };
const BACK = 'cc_chat_seen';
const greetVisit = (): GreetVisit => {
  try {
    const g = JSON.parse(sessionStorage.getItem(GREET) ?? 'null') as GreetVisit | null;
    if (g && typeof g.start === 'number') return g;
    const n = { start: Date.now(), back: localStorage.getItem(BACK) === '1' };
    sessionStorage.setItem(GREET, JSON.stringify(n));
    localStorage.setItem(BACK, '1');
    return n;
  } catch { return { start: Date.now() }; }
};
const greetSave = (g: Partial<GreetVisit>) => { try { sessionStorage.setItem(GREET, JSON.stringify({ ...greetVisit(), ...g })); } catch { /* private mode */ } };
const greetDone = () => greetSave({ done: true });
type Greeting = { after: number; text: string | null };
const greetAutomated = () => { try { return navigator.webdriver && localStorage.getItem('cc_chat_greet_e2e') !== '1'; } catch { return navigator.webdriver; } };
/** A test may shorten the wait in an automated browser (cc_chat_greet_e2e_after, seconds); a person's browser never reads it. */
const greetAfter = (s: number) => { try { const v = navigator.webdriver ? Number(localStorage.getItem('cc_chat_greet_e2e_after')) : NaN; return v > 0 ? v : s; } catch { return s; } };
const gameOnScreen = () => document.documentElement.hasAttribute('data-cc-game');

async function post<T>(body: Record<string, unknown>): Promise<T> {
  const r = await fetch('/api/chat', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), credentials: 'same-origin' });
  return (await r.json()) as T;
}

export function ChatWidget() {
  const path = usePathname();
  const [open, setOpen] = useState(false);
  // a conversation already going in this browser (the widget only renders in the browser)
  const [conv, setConv] = useState<Conv | null>(() => { const t = store.get(); return t && /^[0-9a-f]{64}$/.test(t) ? { token: t, number: '', status: 'ai' } : null; });
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [typing, setTyping] = useState(false);
  const [unread, setUnread] = useState(0);
  const [cfg, setCfg] = useState<NonNullable<BeaconReply['cfg']>>({ chat: true, greet_after: 0, greet_text: '' });
  const [bubble, setBubble] = useState<{ kind: 'greeting' | 'invite'; text: string; from?: string; token?: string; page?: string; step?: number; back?: boolean } | null>(null);
  // REQ-1501: counts the greetings shown, so the next one is planned
  const [greeted, setGreeted] = useState(0);
  // a discount game is on screen: the greeting stays hidden until it closes (0100)
  const [gameOpen, setGameOpen] = useState(false);
  const [error, setError] = useState('');
  // REQ-1429: the car types of this site, for the first buttons of an empty chat
  const [types, setTypes] = useState<string[]>([]);
  const [banner, setBanner] = useState(true);
  // REQ-687: the optional contact prompt, once the visitor wrote; "No thanks" hides it for this conversation
  const [skipContact, setSkipContact] = useState<string | null>(() => { try { return sessionStorage.getItem(SKIP); } catch { return null; } });
  const [contactOpen, setContactOpen] = useState(false);
  const lastId = useRef(0);
  const lastTyping = useRef(0);
  const input = useRef<HTMLTextAreaElement>(null);
  const log = useRef<HTMLDivElement>(null);
  const launcher = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLElement>(null);
  const openRef = useRef(open);
  useEffect(() => { openRef.current = open; }, [open]);

  const merge = useCallback((p: Poll) => {
    if (!p.ok) { if (p.error === 'not_found') { store.set(null); setConv(null); setMsgs([]); lastId.current = 0; } return; }
    setConv((c) => (c ? { ...c, number: p.number, status: p.status, offline: p.offline, has_contact: p.has_contact, agent: p.agent } : c));
    setTyping(Boolean(p.staff_typing));
    if (p.messages?.length) {
      const fresh = p.messages.filter((m) => m.id > lastId.current);
      if (fresh.length) {
        lastId.current = Math.max(lastId.current, ...fresh.map((m) => m.id));
        setMsgs((old) => [...old.filter((m) => !m.pending), ...fresh]);
        if (!openRef.current) setUnread((u) => u + fresh.filter((m) => m.sender !== 'visitor').length);
      }
    }
    if (p.status === 'closed') store.set(null);
  }, []);

  const poll = useCallback(async (token: string) => {
    try { merge(await browserRpc<Poll>('chat_poll', { p_token: token, p_after: lastId.current })); } catch { /* next tick */ }
  }, [merge]);

  const restored = useRef(conv?.token);
  useEffect(() => { if (restored.current) void poll(restored.current); }, [poll]);

  // the beacon's answer: the chat's settings, and a chat a staff member started
  useEffect(() => onBeaconReply((r) => {
    if (r.cfg) setCfg(r.cfg);
    if (r.invite && r.invite.token !== store.get()) setBubble({ kind: 'invite', text: r.invite.message, from: r.invite.from, token: r.invite.token });
  }), []);

  // the cookie banner sits in the same corner on a phone: the button waits for it
  useEffect(() => {
    const check = () => setBanner(Boolean(document.querySelector('section.cookie')));
    check();
    const t = setInterval(check, 1000);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    const f = () => setGameOpen(gameOnScreen());
    f();
    addEventListener('cc:game', f);
    return () => removeEventListener('cc:game', f);
  }, []);

  // the greeting (0100), up to four times a visit (REQ-1501), for the page it opens on. When it opens comes from the database (asked once a
  // visit, or from the beacon's reply when there is one); its words are asked for the page it opens on.
  useEffect(() => {
    if (!cfg.chat || conv || open || !greetingAllowed(path ?? '/') || greetAutomated()) return;
    const g = greetVisit();
    if (g.done) return;
    const page = storedPath(path ?? '/')!;
    const step = (g.n ?? 0) + 1;
    let live = true;
    let t: ReturnType<typeof setTimeout> | undefined;
    const plan = (after: number) => {
      const wait = greetingWait({ after: greetAfter(after), start: g.start, now: Date.now(), done: g.done, shown: g.n, last: g.last });
      if (wait === null) return;
      t = setTimeout(() => {
        if (greetVisit().done) return;   // No thanks, pressed while this one waited
        void browserRpc<Greeting>('chat_greeting', { p_page: page, p_step: step, p_back: Boolean(g.back) }).then((r) => {
          if (!live || !r?.text || greetVisit().done) return;
          greetSave({ n: step, last: Date.now(), ...(step >= GREETINGS ? { done: true } : {}) });
          setBubble((b) => (b?.kind === 'invite' ? b : { kind: 'greeting', text: r.text!, page, step, back: g.back }));
          setGreeted(step);
        }).catch(() => undefined);
      }, wait);
    };
    const known = cfg.greet_after > 0 ? cfg.greet_after : g.after;
    if (typeof known === 'number') plan(known);
    else void browserRpc<Greeting>('chat_greeting', { p_page: page }).then((r) => { if (!live || !r) return; greetSave({ after: r.after }); plan(r.after); }).catch(() => undefined);
    return () => { live = false; if (t) clearTimeout(t); };
  }, [cfg, conv, open, path, greeted]);

  // new messages: every 3 seconds while open, every 15 while folded away
  useEffect(() => {
    if (!conv || conv.status === 'closed') return;
    const every = open ? 3000 : 15000;
    const t = setInterval(() => { if (document.visibilityState === 'visible') void poll(conv.token); }, every);
    return () => clearInterval(t);
  }, [conv, open, poll]);

  // REQ-1317: the folded button and its greeting never cover a control of the page
  const box = useRef<HTMLDivElement>(null);
  const folded = !open && (cfg.chat || !!conv || !!bubble);
  const talking = !!bubble;
  useEffect(() => (folded && box.current ? keepClear(box.current) : undefined), [folded, path, talking]);
  // REQ-1158: an open chat sits above the discount game's bar (live check: the bar covered the contact sheet on a phone)
  useEffect(() => { document.documentElement.toggleAttribute('data-cc-chat', open); return () => document.documentElement.removeAttribute('data-cc-chat'); }, [open]);
  useEffect(() => { setChatOpen(Boolean(conv && conv.status !== 'closed')); }, [conv]);
  useEffect(() => { if (open) requestAnimationFrame(() => input.current?.focus()); }, [open]);
  // REQ-1158: on a phone the panel fills the screen; when the keyboard opens it follows the visible part (visualViewport), so the
  // sheet and the Send button stay above the keyboard (iOS Safari does not shrink the page for the keyboard)
  useEffect(() => {
    const vv = window.visualViewport;
    const el = panel.current;
    if (!open || !vv || !el) return;
    const fit = () => {
      if (matchMedia('(max-width: 599px)').matches) { el.style.height = `${vv.height}px`; el.style.top = `${vv.offsetTop}px`; }
      else { el.style.removeProperty('height'); el.style.removeProperty('top'); }
    };
    fit();
    vv.addEventListener('resize', fit);
    vv.addEventListener('scroll', fit);
    return () => { vv.removeEventListener('resize', fit); vv.removeEventListener('scroll', fit); el.style.removeProperty('height'); el.style.removeProperty('top'); };
  }, [open]);
  // REQ-1429: a tall answer (cards) is read from its top; anything else keeps the newest words in view
  useEffect(() => {
    const el = log.current;
    if (!el) return;
    const last = msgs[msgs.length - 1];
    const card = last?.ui?.cars ? el.querySelector<HTMLElement>(`[data-mid="${last.id}"]`) : null;
    el.scrollTo({ top: card ? card.offsetTop - el.offsetTop - 8 : el.scrollHeight });
  }, [msgs, typing, open]);

  // REQ-1316: opening the box and sending at once on a slow line opened two conversations, and the second lost what was said first
  const opening = useRef<Promise<Conv | null> | null>(null);
  const start = (opts: { greeting?: boolean; greetingPage?: string; greetingStep?: number; greetingBack?: boolean; token?: string } = {}) =>
    (opening.current ??= openConversation(opts).finally(() => { opening.current = null; }));
  const openConversation = async (opts: { greeting?: boolean; greetingPage?: string; greetingStep?: number; greetingBack?: boolean; token?: string } = {}) => {
    setError('');
    const ctx = pageContext(path);
    const r = await post<{ ok: boolean; error?: string; token: string; number: string; status: Conv['status']; has_contact: boolean; on_shift: boolean; messages: Msg[]; types?: string[] }>({
      action: 'open', vid: visitorId(), sid: sessionId(), page: storedPath(path), slug: ctx.slug, greeting: opts.greeting, greeting_page: storedPath(opts.greetingPage), greeting_step: opts.greetingStep, greeting_back: opts.greetingBack, token: opts.token ?? conv?.token, device: device() });
    if (!r.ok) { setError(r.error === 'limited' ? CHAT.limited : CHAT.unavailable); return null; }
    store.set(r.token);
    setTypes(r.types ?? []);
    const c: Conv = { token: r.token, number: r.number, status: r.status, has_contact: r.has_contact };
    setConv(c);
    lastId.current = 0;
    setMsgs([]);
    merge({ ok: true, number: r.number, status: r.status, offline: false, staff_typing: false, has_contact: r.has_contact, agent: null, messages: r.messages });
    return c;
  };

  const openChat = async (from?: 'greeting' | 'invite') => {
    setOpen(true);
    setUnread(0);
    const b = bubble;
    setBubble(null);
    if (from === 'invite' && b?.token) { await start({ token: b.token }); return; }
    if (!conv || conv.status === 'closed') await start({ greeting: from === 'greeting', greetingPage: from === 'greeting' ? b?.page : undefined, greetingStep: b?.step, greetingBack: b?.back });
  };

  // `say`: what a button says for the visitor; the box keeps what they were writing
  const send = async (e?: React.FormEvent, say?: string) => {
    e?.preventDefault();
    const body = (say ?? text).trim();
    if (!body || busy) return;
    setBusy(true); setError('');
    const c = conv && conv.status !== 'closed' ? conv : await start();
    if (!c) { setBusy(false); return; }
    if (!say) setText('');
    setMsgs((m) => [...m, { id: -Date.now(), at: new Date().toISOString(), sender: 'visitor', body, pending: true }]);
    try {
      const r = await post<Poll>({ action: 'send', token: c.token, body, after: lastId.current });
      if (!r.ok && r.error === 'limited') setError('You are sending messages very fast. Wait a moment.');
      merge(r);
    } catch { setError('Your message did not go. Check your connection and try again.'); }
    setBusy(false);
  };

  const tastes = useTastes(open ? conv?.token : undefined);
  const say = (words: string) => void send(undefined, words);

  const person = async () => {
    if (!conv) return;
    setBusy(true);
    try {
      const p = await post<Poll>({ action: 'person', token: conv.token, after: lastId.current });
      merge(p);
      if (p.ok && p.status === 'waiting' && !p.has_contact) setContactOpen(true); // handed to a person: a sheet asks where to reach the visitor
    } catch { /* the poll catches up */ }
    setBusy(false);
  };

  const end = async () => {
    if (!conv) return;
    await post({ action: 'end', token: conv.token }).catch(() => undefined);
    await poll(conv.token);
    store.set(null);
  };

  const onType = (v: string) => {
    setText(v);
    if (conv && conv.status !== 'closed' && Date.now() - lastTyping.current > 4000) {
      lastTyping.current = Date.now();
      void browserRpc('chat_typing', { p_token: conv.token }).catch(() => undefined);
    }
  };

  if (!cfg.chat && !conv) return null;
  const status = chatStatus(conv);
  const { ask: askContact, offer: offerContact, must: mustContact } = contactAsk(conv, msgs, skipContact, contactOpen);
  const dismissContact = () => { const t = conv!.token; setSkipContact(t); setContactOpen(false); try { sessionStorage.setItem(SKIP, t); } catch { /* private mode */ } };
  const writing = !typing && aiWriting(conv?.status, msgs);

  return (
    <div className="ccw" data-testid="chat-widget" ref={box}>
      {bubble && !open && !(bubble.kind === 'greeting' && gameOpen) && (
        <div className="ccw-bubble" role="status" data-testid="chat-bubble" data-kind={bubble.kind}>
          <p>{bubble.kind === 'invite' && bubble.from ? <b>{bubble.from} from CarmaCars: </b> : bubble.kind === 'greeting' ? <b className="ccw-bubble__from">CarmaCars</b> : null}{bubble.text}</p>
          <div className="ccw-bubble__btns">
            <button type="button" className="btn btn--primary btn--sm" onClick={() => void openChat(bubble.kind)}>Reply</button>
            <button type="button" className="btn btn--quiet btn--sm" onClick={() => { greetDone(); setBubble(null); }}>No thanks</button>
          </div>
        </div>
      )}
      {open && (
        <section className="ccw-panel" ref={panel} role="dialog" aria-modal="false" aria-labelledby="ccw-title" id="ccw-panel"
          onKeyDown={(e) => { if (e.key === 'Escape') { setOpen(false); launcher.current?.focus(); } }}>
          <header className="ccw-head">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img className="ccw-avatar" src="/favicon.svg" width={36} height={36} alt="" aria-hidden="true" />
            <div><h2 id="ccw-title" className="ccw-title">{CHAT.title}</h2><p className="ccw-status" data-testid="chat-status">{status}</p></div>
            <button type="button" className="ccw-x" aria-label="Close the chat window" onClick={() => { setOpen(false); launcher.current?.focus(); }}>×</button>
          </header>
          <div className="ccw-log" ref={log} role="log" aria-live="polite" aria-label="Messages" tabIndex={0} data-testid="chat-log">
            {!msgs.length && <p className="ccw-sys">{CHAT.hello}</p>}
            {/* order: a chat reads oldest first */ msgs.map((m) => m.sender === 'system'
              ? <p key={m.id} className="ccw-sys">{m.body}</p>
              : (
                <div key={m.id} data-mid={m.id} className={`ccw-msg ccw-msg--${m.sender === 'visitor' ? 'me' : 'them'}${m.ui?.cars ? ' ccw-msg--wide' : ''}`} data-sender={m.sender}>
                  {m.sender !== 'visitor' && <span className="ccw-name">{m.name ?? 'CarmaCars'}</span>}
                  <p className="ccw-text">{withoutCarLines(m.body, m.ui)}</p>
                  <span className="ccw-time">{m.pending ? 'Sending' : time(m.at)}</span>
                  {m.ui?.cars && <ChatCars cars={m.ui.cars} tastes={tastes} onSay={say} busy={busy || conv?.status === 'closed'} />}
                  {/* the buttons answer the last question only */}
                  {m.ui?.ask && m.id === msgs[msgs.length - 1]?.id && conv?.status !== 'closed' && <ChatAsk ui={m.ui} onSay={say} busy={busy} />}
                </div>))}
            {!msgs.some((m) => m.sender === 'visitor') && types.length > 0 && conv?.status === 'ai' && (
              <div className="ccw-chips" role="group" aria-label={CARD.find} data-testid="chat-types">
                <p className="ccw-chips__t">{CARD.find}</p>
                {types.map((t) => <button key={t} type="button" className="ccw-chip" disabled={busy} onClick={() => say(typeAsk(t))}>{t}</button>)}
              </div>)}
            {typing && <p className="ccw-sys" data-testid="chat-typing">{CHAT.typing(conv?.agent)}</p>}
            {writing && <p className="ccw-sys" data-testid="chat-ai-writing">{CHAT.writing}</p>}
          </div>
          {/* REQ-1171, REQ-1188: a visitor who writes about an accident gets the accident help page and the replacement car request */}
          {(() => { const mine = [...msgs].reverse().find((m) => m.sender === 'visitor'); return !!mine && ACCIDENT_WORDS.test(mine.body); })() && (
            <div className="ccw-offer" data-testid="chat-accident">
              <Link prefetch={false} className="btn btn--quiet btn--sm" href={ACCIDENT_HUB} data-testid="chat-accident-help">What to do after an accident</Link>
              <Link prefetch={false} className="btn btn--quiet btn--sm" href="/book?cover=5" data-testid="chat-accident-request">Ask for a replacement car</Link>
            </div>
          )}
          {offerContact && (
            <div className="ccw-offer" data-testid="chat-contact-offer">
              <p className="ccw-offer__t">{CHAT.offer}</p>
              <button type="button" className="btn btn--quiet btn--sm" onClick={() => setContactOpen(true)} data-testid="chat-contact-open">Leave details</button>
              <button type="button" className="ccw-offer__x" aria-label="Dismiss" onClick={dismissContact} data-testid="chat-contact-skip">×</button>
            </div>
          )}
          {askContact && (
            <div className="ccw-sheet" data-testid="chat-sheet">
              {!mustContact && <button type="button" className="ccw-sheet__back" tabIndex={-1} aria-label={CHAT.sheetClose} onClick={dismissContact} />}
              <div className="ccw-sheet__card" role="dialog" aria-modal="true" aria-labelledby="ccw-sheet-t">
                <div className="ccw-sheet__head">
                  <h3 id="ccw-sheet-t" className="ccw-sheet__t">{CHAT.sheetTitle}</h3>
                  {!mustContact && <button type="button" className="ccw-sheet__x" aria-label={CHAT.sheetClose} onClick={dismissContact}>×</button>}
                </div>
                <ChatWidgetContactForm token={conv!.token} onDone={() => { setContactOpen(false); void poll(conv!.token); }} onSkip={mustContact ? undefined : dismissContact} />
              </div>
            </div>
          )}
          {error && <p className="ccw-error" role="alert">{error}</p>}
          {conv?.status === 'closed' ? (
            <div className="ccw-foot"><button type="button" className="btn btn--primary btn--sm" onClick={() => void start()}>{CHAT.fresh}</button></div>
          ) : (
            <form className="ccw-form" onSubmit={send}>
              <label className="vh" htmlFor="ccw-input">Your message</label>
              <textarea id="ccw-input" ref={input} className="ccw-input" rows={2} maxLength={2000} value={text} placeholder={CHAT.placeholder}
                onChange={(e) => onType(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); void send(); } }} />
              <><button type="submit" className="btn btn--primary btn--sm ccw-send" disabled={busy || !text.trim()} aria-describedby="why-chatwidget-268">Send</button><WhyDisabled id="why-chatwidget-268" why={((!text.trim())) ? 'Type the message first' : null} /></>
            </form>
          )}
          {conv && conv.status !== 'closed' && (
            <div className="ccw-actions">
              {conv.status === 'ai' && <button type="button" className="btn btn--quiet btn--sm" onClick={() => void person()} disabled={busy} data-testid="chat-person">{msgs.some((m) => m.sender === 'ai' && m.body.includes(PERSON_TAIL)) ? CHAT.personAgain : CHAT.person}</button>}
              <button type="button" className="ccw-link" onClick={() => void end()}>{CHAT.end}</button>
            </div>
          )}
        </section>
      )}
      {!(banner && !conv && !bubble) && (
        <button type="button" ref={launcher} className="ccw-launch" aria-label={open ? "Close chat" : "Open chat"} aria-expanded={open} aria-controls="ccw-panel" data-testid="chat-open"
          onClick={() => (open ? setOpen(false) : void openChat(bubble?.kind))}>
          <svg aria-hidden="true" viewBox="0 0 24 24" width="22" height="22"><path fill="currentColor" d="M4 4h16a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H9l-5 4v-4H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2Z" /></svg>
          <span>{open ? 'Close chat' : 'Chat'}</span>
          {unread > 0 && !open && <span className="ccw-badge" aria-label={`${unread} new`}>{unread}</span>}
        </button>
      )}
    </div>
  );
}

function ChatWidgetContactForm({ token, onDone, onSkip }: { token: string; onDone: () => void; onSkip?: () => void }) {
  const [v, setV] = useState({ name: '', email: '', phone: '', transcript: true });
  // contact capture (0090): the name, email and phone are saved as each becomes valid, as in every other form
  const cap = useCapture('chat');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  return (
    <form className="ccw-contact" data-testid="chat-contact" onFocus={(e) => { const t = e.target as HTMLElement; setTimeout(() => t.scrollIntoView?.({ block: 'center', behavior: 'smooth' }), 250); }} onBlur={() => cap.capture({ name: v.name, email: v.email, phone: v.phone })} onSubmit={async (e) => {
      e.preventDefault();
      cap.cancel();
      if (!v.email.trim() && !v.phone.trim()) { setErr(CHAT.needContact); return; }
      setBusy(true); setErr('');
      const r = await post<{ ok: boolean; error?: string }>({ action: 'contact', token, ...v }).catch(() => ({ ok: false, error: 'Try again.' }));
      setBusy(false);
      if (!r.ok) setErr(r.error ?? 'Try again.'); else onDone();
    }}>
      <p className="ccw-contact__t">{CHAT.contactLead}</p>
      <label className="ccw-field"><span>Name</span><input className="input" autoComplete="name" value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} /></label>
      <label className="ccw-field"><span>Email</span><input className="input" type="email" autoComplete="email" value={v.email} onChange={(e) => setV({ ...v, email: e.target.value })} /></label>
      <label className="ccw-field"><span>Phone</span><input className="input" type="tel" autoComplete="tel" value={v.phone} onChange={(e) => setV({ ...v, phone: e.target.value })} /></label>
      <label className="check"><input type="checkbox" role="switch" className="switch" checked={v.transcript} onChange={(e) => setV({ ...v, transcript: e.target.checked })} /><span>{CHAT.transcript}</span></label>
      {err && <p className="ccw-error" role="alert">{err}</p>}
      <div className="ccw-contact__btns">
        <button type="submit" className="btn btn--primary btn--sm" disabled={busy}>{CHAT.sendDetails}</button>
        {onSkip && <button type="button" className="btn btn--quiet btn--sm" onClick={onSkip} data-testid="chat-contact-close">{CHAT.notNow}</button>}
      </div>
      <SavedAsYouType />
    </form>
  );
}
