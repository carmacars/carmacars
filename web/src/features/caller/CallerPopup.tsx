'use client';
import './caller.css';
import Link from '@/components/Link';
import { Suspense, useCallback, useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { poller } from '@/lib/poll/poll';
import { useLayerDrag } from '@/components/useLayerDrag';
import { useLive } from '@/features/live/realtime/useLive';
import { clock } from '@/features/live/staff';
import { phoneDo, phoneRead, useInsurerDesk } from '@/features/phone/client';
import { subscribeVoice, voiceState } from '@/features/phone/voice';
import { RenterNotes } from './RenterNotes';
import { HelperGreeting, HelperTools } from './CallHelper';
import { InsurerBody, SaveInsurerCaller } from './InsurerCall';
import { OPEN_CARD_EVENT, cardFromParam, handCall, isHand, type CardRef } from './desk';
import {
  CALLER_LIVE_POLL_MS, CALLER_POLL_MS, KIND_WORDS, balanceWords, bookingHref, bookingStatusWords, bookingWords, callerHref, callState, callTimer, callTimerWords, callerTitle, depositWords, pruneDismissed, renterHref,
  splitCalls, visibleCalls, type CallHelp, type CallerLive, type InsurerCard, type LiveCall, type Portal
} from './model';

// Who is calling (migration 0800): on every page of the Admin portal and of customer service's staff portal, an incoming
// call to the CarmaCars number opens this panel with who it is. A renter: the booking on rent or coming next, what they
// owe, the deposit, what they are waiting on, the last notes (and a box to add one), and their full page. An unknown
// number: Create lead in one tap. The portal asks the database every 10 seconds while in use (lib/poll: once a minute
// when idle, never in a hidden tab); a call stays 3 minutes after it ends, so the note can be written.
// r43 (2720): the panel minimizes to a small chip (the caller's name and the call's timer) and opens again from it. The
// minimize button, Esc and a click anywhere outside the panel minimize it; the cross still closes the call (hidden in
// this browser only). A new call opens by itself. The Call helper (CallHelper.tsx) is inside each call.
const KEY = 'cc-caller-dismissed';
const MIN_KEY = 'cc-caller-min';
const HELP_KEY = 'cc-call-helper-hidden';
function readStore(key: string): Record<string, number> {
  try { const v = JSON.parse(window.localStorage.getItem(key) ?? '{}') as unknown; return v && typeof v === 'object' ? pruneDismissed(v as Record<string, number>, Date.now()) : {}; } catch { return {}; }
}
function writeStore(key: string, d: Record<string, number>) {
  try { window.localStorage.setItem(key, JSON.stringify(d)); } catch { /* private window: it lasts for this page */ }
}
/** REQ-1324: a call and the card opened by hand are the same insurance company. */
const sameInsurer = (a: LiveCall, b: LiveCall | null) => !!a.insurer && a.insurer.insurer.id === b?.insurer?.insurer.id;
const stateWords = (c: LiveCall) => (isHand(c) ? 'Claims' : callState(c));
function readHelpHidden(): boolean { try { return window.localStorage.getItem(HELP_KEY) === '1'; } catch { return false; } }

// quiet (r34): an Admin viewing a portal as someone (read only) sees the same empty region, and nothing is read: the live
// read is the Admin's own, refused while viewing
// r48 (2995): topic, the live topic of calls (server/live.ts 'calls'): a call that starts, is answered or ends opens or
// updates the pop-up within about a second (Realtime; 2 seconds while polling); the 10-second read stays as a safety net
// (once a minute with the topic). Calls placed from the site (the browser phone) open it too.
export function CallerPopup({ portal, quiet = false, topic }: { portal: Portal; quiet?: boolean; topic?: string | null }) {
  const [calls, setCalls] = useState<LiveCall[]>([]);
  const [dismissed, setDismissed] = useState<Record<string, number>>(() => readStore(KEY));
  const [minimized, setMinimized] = useState<Record<string, number>>(() => readStore(MIN_KEY));
  const [help, setHelp] = useState<CallHelp | null>(null);
  const [helpHidden, setHelpHidden] = useState(readHelpHidden);
  const [now, setNow] = useState(0);
  // REQ-1324: the claims card opened by hand (the phone's Insurance tab, the "On the phone with" alert); read once, never polled
  const [hand, setHand] = useState<LiveCall | null>(null);
  const [handMsg, setHandMsg] = useState<{ bad: boolean; text: string } | null>(null);
  const stopped = useRef(false);
  const askedHelp = useRef(false);
  const region = useRef<HTMLDivElement>(null);
  // where the keyboard goes after a panel became a chip, or a chip a panel
  const focusNext = useRef<string | null>(null);
  const load = useCallback(async () => {
    if (stopped.current) return;
    try {
      const next = (await phoneRead<CallerLive>('caller_live')).calls;
      setCalls(next);
      // the live call takes the place of the card opened by hand
      setHand((h) => (visibleCalls(next, readStore(KEY)).some((c) => sameInsurer(c, h)) ? null : h));
    }
    catch (e) { if (e instanceof Error && /Admins, customer service and Fleet|Admins and customer service|Admins and office staff|Sign in|Unknown read|Finish your onboarding/.test(e.message)) stopped.current = true; }
  }, []);
  useLive(quiet || !topic ? [] : [topic], useCallback(() => { void load(); }, [load]));
  // REQ-563: a call placed from the site shows its card (and the Call helper) at once, not at the next 10-second read
  useEffect(() => {
    if (quiet) return;
    const f = () => { void load(); };
    window.addEventListener('cc-call-started', f);
    return () => window.removeEventListener('cc-call-started', f);
  }, [load, quiet]);
  useEffect(() => {
    if (quiet) return;
    const first = setTimeout(() => void load(), 0);
    const every = topic ? CALLER_LIVE_POLL_MS : CALLER_POLL_MS;
    const due = poller(every);
    const t = setInterval(() => { if (due()) void load(); }, every);
    return () => { clearTimeout(first); clearInterval(t); };
  }, [load, quiet, topic]);

  const live = visibleCalls(calls, dismissed);
  const shown = hand && !live.some((c) => sameInsurer(c, hand)) ? [hand, ...live] : live;
  const { open, chips } = splitCalls(shown, minimized);
  const any = live.length > 0;
  const openIds = open.map((c) => c.id).join(' ');

  // the helper's words are read once, with the first call; without them the pop-up is as before
  useEffect(() => {
    if (!any || askedHelp.current) return;
    askedHelp.current = true;
    phoneRead<CallHelp>('call_helper').then(setHelp).catch(() => { /* no helper: the caller's details still show */ });
  }, [any]);
  // the call's timer, once a second while a call shows
  useEffect(() => {
    if (!any) return;
    const first = setTimeout(() => setNow(Date.now()), 0);
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => { clearTimeout(first); clearInterval(t); };
  }, [any]);

  const close = (c: LiveCall) => {
    if (isHand(c) || sameInsurer(c, hand)) setHand(null);
    if (!isHand(c)) setDismissed((d) => { const n = { ...d, [c.id]: Date.now() }; writeStore(KEY, n); return n; });
  };
  const minimize = useCallback((ids: string[], focus: boolean) => {
    if (!ids.length) return;
    if (focus) focusNext.current = `chip-${ids[0]}`;
    setMinimized((m) => { const n = { ...m }; for (const id of ids) n[id] = Date.now(); writeStore(MIN_KEY, n); return n; });
  }, []);
  const reopen = useCallback((id: string) => {
    focusNext.current = `min-${id}`;
    setMinimized((m) => { const n = { ...m }; delete n[id]; writeStore(MIN_KEY, n); return n; });
  }, []);
  const openHand = useCallback(async (ref: CardRef) => {
    const on = visibleCalls(calls, dismissed).find((c) => c.insurer?.insurer.id === ref.insurer_id);
    if (on) { reopen(on.id); return; }
    setHandMsg({ bad: false, text: 'Opening the claims...' });
    try {
      const card = await phoneRead<InsurerCard | null>('insurer_card', { insurer_id: ref.insurer_id, adjuster_id: ref.adjuster_id ?? undefined });
      if (!card) { setHandMsg({ bad: true, text: 'That insurance company was not found.' }); return; }
      const c = handCall(card, new Date().toISOString());
      setHand(c); setHandMsg(null); reopen(c.id);
    } catch (e) { setHandMsg({ bad: true, text: e instanceof Error ? e.message : 'The claims did not open. Try again.' }); }
  }, [calls, dismissed, reopen]);
  useEffect(() => {
    if (quiet) return;
    const f = (e: Event) => { void openHand((e as CustomEvent<CardRef>).detail); };
    window.addEventListener(OPEN_CARD_EVENT, f);
    return () => window.removeEventListener(OPEN_CARD_EVENT, f);
  }, [openHand, quiet]);
  const toggleHelp = () => setHelpHidden((h) => { try { window.localStorage.setItem(HELP_KEY, h ? '0' : '1'); } catch { /* this page only */ } return !h; });

  // a click outside the panel, or Esc, minimizes it (never closes it)
  useEffect(() => {
    if (!openIds) return;
    const ids = openIds.split(' ');
    const onDown = (e: PointerEvent) => {
      const t = e.target;
      // REQ-1178: the phone, the guide and the pill float beside the notes: using them keeps the notes open
      if (t instanceof Element && t.closest('.vc, .vc-bar, .gm-card, .pill')) return;
      if (t instanceof Node && region.current && !region.current.contains(t)) minimize(ids, false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      const inside = e.target instanceof Node && !!region.current?.contains(e.target);
      // a dialog of the page that is open takes Esc first
      if (!inside && document.querySelector('dialog[open], [aria-modal="true"]')) return;
      minimize(ids, inside);
    };
    document.addEventListener('pointerdown', onDown);
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('pointerdown', onDown); document.removeEventListener('keydown', onKey); };
  }, [openIds, minimize]);
  useEffect(() => {
    const want = focusNext.current;
    if (!want) return;
    focusNext.current = null;
    region.current?.querySelector<HTMLElement>(`[data-focus="${want}"]`)?.focus();
  }, [minimized]);

  const newest = shown[0];
  const phone = useSyncExternalStore(subscribeVoice, () => `${voiceState().phase}${voiceState().min ? ' bar' : ''}`, () => 'idle');
  const { ref: dragRef, style: dragStyle, handle: dragHandle } = useLayerDrag('call-panel', phone);
  return (
    <div className="cpop" ref={region} data-testid="caller-popup-region">
      <p className="cpop-sr" role="status" data-testid="caller-announce">{newest ? `${stateWords(newest)}: ${callerTitle(newest)}` : ''}</p>
      {!quiet && <Suspense fallback={null}><InsurerParam onCard={openHand} /></Suspense>}
      {handMsg && (
        <div className="cpop-panel"><div className="cpop-card" data-testid="insurer-card-message">
          <p className={`small${handMsg.bad ? ' cpop-warn' : ''}`} role={handMsg.bad ? 'alert' : 'status'}>{handMsg.text}</p>
          {handMsg.bad && <p className="cpop-foot"><button type="button" className="btn btn--ghost btn--sm" onClick={() => setHandMsg(null)}>Close</button></p>}
        </div></div>)}
      {open.length > 0 && (
        <section className={`cpop-panel${open.some((c) => c.kind === 'insurer') ? ' cpop-panel--claims' : ''}`} aria-label={open.every(isHand) ? 'Insurance claims' : 'Who is calling'} data-testid="caller-popup" ref={dragRef} style={dragStyle}>
          {open.map((c) => <CallCard key={c.id} c={c} portal={portal} now={now} help={help} helpHidden={helpHidden} onToggleHelp={toggleHelp} handle={dragHandle}
            onClose={() => close(c)} onMinimize={() => minimize([c.id], true)} onReload={load}
            onRefresh={isHand(c) && c.insurer ? () => void openHand({ insurer_id: c.insurer!.insurer.id, adjuster_id: c.insurer!.adjuster?.id ?? null }) : undefined} />)}
        </section>)}
      {chips.length > 0 && (
        <ul className="cpop-chips" aria-label="Calls minimized" data-testid="caller-chips">{chips.map((c) => {
          const timer = now && !isHand(c) ? callTimer(c, now) : '';
          return (
            <li key={c.id}>
              <button type="button" className={`cpop-chip${c.live ? ' is-live' : ''}`} data-focus={`chip-${c.id}`} onClick={() => reopen(c.id)} data-testid="caller-chip"
                aria-label={isHand(c) ? `Open the claims of ${callerTitle(c)}` : `Open the call from ${callerTitle(c)}: ${callState(c)}${timer ? `, ${callTimerWords(timer)}` : ''}`}>
                <span className="cpop-dot" aria-hidden="true" />
                <span className="cpop-chip-name" data-testid="caller-chip-name">{callerTitle(c)}</span>
                <span className="cpop-timer" data-testid="caller-chip-timer" suppressHydrationWarning>{timer}</span>
              </button>
            </li>);
        })}</ul>)}
    </div>
  );
}

/** ?insurer_call= (REQ-1328, the "On the phone with" alert) opens the claims card, on the first load and on a move inside the site; the
 *  address loses it, so a reload does not open the card again. */
function InsurerParam({ onCard }: { onCard: (ref: CardRef) => Promise<void> }) {
  const v = useSearchParams().get('insurer_call');
  useEffect(() => {
    if (v === null) return;
    // after this commit, when the router follows history.replaceState
    const t = setTimeout(() => {
      const u = new URL(window.location.href);
      u.searchParams.delete('insurer_call');
      window.history.replaceState(null, '', u);
      const ref = cardFromParam(v);
      if (ref) void onCard(ref);
    }, 0);
    return () => clearTimeout(t);
  }, [v, onCard]);
  return null;
}

function CallCard({ c, portal, now, help, helpHidden, onToggleHelp, onClose, onMinimize, onReload, onRefresh, handle }: {
  c: LiveCall; portal: Portal; now: number; help: CallHelp | null; helpHidden: boolean; onToggleHelp: () => void; onClose: () => void; onMinimize: () => void; onReload: () => Promise<void>; onRefresh?: () => void; handle: ReturnType<typeof useLayerDrag>['handle'];
}) {
  const r = c.renter;
  const who = callerTitle(c);
  const hand = isHand(c);
  const what = hand ? 'the claims of' : 'the call from';
  // an insurer's card is its claims, on a call or opened by hand: the greeting and the topics are for renters
  const helped = !hand && c.kind !== 'insurer';
  const tools = help && helped && !helpHidden ? <HelperTools help={help} portal={portal} /> : null;
  // REQ-1233: the caller's name opens their renter, lead or owner page (staff outside the renter's window open it from the call, logged)
  const href = callerHref(portal, c);
  const router = useRouter();
  const openRecord = async (e: React.MouseEvent) => {
    if (portal === 'admin' || !r || !href) return;
    e.preventDefault();
    try { await phoneDo('caller_open', { call_id: c.id }); router.push(href); } catch { router.push(href); }
  };
  return (
    <article className={`cpop-card${c.live ? ' is-live' : ''}`} data-testid="caller-card" data-kind={c.kind}>
      <header className="cpop-head" {...handle}>
        <div className="cpop-who">
          <p className="small cpop-state"><span className="cpop-dot" aria-hidden="true" /><span>{stateWords(c)}</span>
            {now > 0 && !hand && <span className="cpop-timer" data-testid="caller-timer" suppressHydrationWarning>{callTimer(c, now)}</span>}</p>
          <h2 className="cpop-title" data-testid="caller-name">{href ? <Link prefetch={false} className="cpop-name" href={href} onClick={(e) => void openRecord(e)} data-testid="caller-name-link">{who}</Link> : who}</h2>
          <p className="small cpop-sub"><span className="cpop-kind" data-testid="caller-kind">{c.kind === 'renter' ? (r?.booking ? 'Renter with a booking' : 'Renter') : KIND_WORDS[c.kind]}</span>
            <span>{c.display}{hand ? null : <> · <span suppressHydrationWarning>{clock(c.at)}</span></>}{r?.is_blocked ? ' · Blocked' : ''}{c.lane === 'fleet' ? ' · Fleet: pickup, return or car on rent' : ''}</span></p>
        </div>
        <div className="cpop-tools">
          {onRefresh && <button type="button" className="cpop-tool" aria-label={`Refresh the claims of ${who}`} title="Refresh" onClick={onRefresh} data-testid="caller-refresh">
            <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><path d="M13 8a5 5 0 1 1-1.5-3.6M13 2v3h-3" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></svg></button>}
          <button type="button" className="cpop-tool" aria-label={`Minimize ${what} ${who}`} title="Minimize (Esc)" onClick={onMinimize} data-focus={`min-${c.id}`} data-testid="caller-minimize">
            <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><path d="M3 12h10" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" /></svg></button>
          <button type="button" className="cpop-tool" aria-label={`Close ${what} ${who}`} title="Close" onClick={onClose} data-testid="caller-close">
            <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><path d="m4 4 8 8M12 4l-8 8" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" /></svg></button>
        </div>
      </header>
      {help && helped && <HelperGreeting c={c} help={help} hidden={helpHidden} onToggle={onToggleHelp} />}
      {r ? <RenterBody c={c} portal={portal} tools={tools} /> : c.kind === 'insurer' && c.insurer ? <InsurerBody c={c} portal={portal} /> : c.kind === 'unknown' ? <Unknown c={c} portal={portal} tools={tools} onReload={onReload} /> : tools}
    </article>
  );
}

function RenterBody({ c, portal, tools }: { c: LiveCall; portal: Portal; tools: ReactNode }) {
  const r = c.renter!;
  const router = useRouter();
  const [err, setErr] = useState('');
  const href = renterHref(portal, r.id);
  // staff outside the renter's window open the record from the call (logged, 24 hours)
  const open = async (e: React.MouseEvent) => {
    if (portal === 'admin') return;
    e.preventDefault();
    try { await phoneDo('caller_open', { call_id: c.id }); router.push(href); } catch (x) { setErr(x instanceof Error ? x.message : 'Could not open the record'); }
  };
  return (
    <div className="cpop-body">
      <dl className="cpop-kv">
        <div><dt>Booking</dt><dd data-testid="caller-booking">{r.booking ? <Link prefetch={false} className="link" href={bookingHref(portal, r.booking.number)}>{bookingWords(r)}</Link> : bookingWords(r)}</dd></div>
        {(r.bookings?.length ?? 0) > 1 && <div><dt>Bookings</dt><dd data-testid="caller-bookings"><ul className="cpop-reqs">{/* cars: one person's bookings */ r.bookings!.map((b) => (
          <li key={b.number}><Link prefetch={false} className="link" href={bookingHref(portal, b.number)} data-testid={`caller-booking-${b.number}`}>{b.number}</Link>{` ${bookingStatusWords(b.status)}${b.car ? `, ${b.car}` : ''}`}</li>))}</ul></dd></div>}
        <div><dt>Balance</dt><dd data-testid="caller-balance" className={r.balance.overdue ? 'cpop-warn' : undefined}>{balanceWords(r.balance)}</dd></div>
        <div><dt>Deposit</dt><dd data-testid="caller-deposit">{depositWords(r.deposit)}</dd></div>
        <div><dt>Waiting on</dt><dd data-testid="caller-requests">{r.requests.length ? (
          <ul className="cpop-reqs">{r.requests.slice(0, 4).map((q, i) => <li key={i}>{q.label}{q.booking_number ? ` (${q.booking_number})` : ''}</li>)}</ul>) : 'Nothing open'}</dd></div>
      </dl>
      {tools}
      <RenterNotes key={c.id} renterId={r.id} initial={r.notes} total={r.notes_count} callId={c.id} compact />
      <p className="cpop-foot"><Link prefetch={false} className="btn btn--ghost btn--sm" href={href} onClick={(e) => void open(e)} data-testid="caller-open">Open the renter&apos;s page</Link>
        {err && <span className="small cpop-warn" role="alert">{err}</span>}</p>
    </div>
  );
}

function Unknown({ c, portal, tools, onReload }: { c: LiveCall; portal: Portal; tools: ReactNode; onReload: () => Promise<void> }) {
  // REQ-1327: an insurance company calling from a line nobody saved
  const [desk, readDesk] = useInsurerDesk(true);
  const [insurer, setInsurer] = useState(false);
  const [state, setState] = useState<'idle' | 'busy' | 'done'>('idle');
  const [err, setErr] = useState('');
  const create = async () => {
    setState('busy'); setErr('');
    try { await phoneDo('phone_create_lead', { id: c.thread_id }); setState('done'); }
    catch (x) { setErr(x instanceof Error ? x.message : 'Not created. Try again.'); setState('idle'); }
  };
  return (
    <div className="cpop-body">
      <p className="small">This number is not matched to a renter, owner or lead.</p>
      <p className="cpop-foot">{state === 'done'
        ? <span role="status" className="small">Lead created. <Link prefetch={false} className="link" href={portal === 'admin' ? '/admin/visitors?view=chat&inbox=phone' : '/staff/visitors?view=chat&inbox=phone'}>Open the conversation</Link></span>
        : <button type="button" className="btn btn--primary btn--sm" onClick={() => void create()} disabled={state === 'busy'} data-testid="caller-create-lead">{state === 'busy' ? 'Creating' : 'Create lead'}</button>}
        {state !== 'done' && !insurer && desk && (desk === 'failed' || (typeof desk === 'object' && desk.may_save)) && <button type="button" className="btn btn--ghost btn--sm" onClick={() => { if (desk === 'failed') readDesk(); setInsurer(true); }} data-testid="caller-insurer">Insurance company</button>}
        {err && <span className="small cpop-warn" role="alert">{err}</span>}</p>
      {insurer && state !== 'done' && <SaveInsurerCaller threadId={c.thread_id} desk={desk} onSaved={onReload} onCancel={() => setInsurer(false)} />}
      {tools}
    </div>
  );
}
