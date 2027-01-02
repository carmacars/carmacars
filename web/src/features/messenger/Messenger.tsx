'use client';
import { newestFirst } from '@/lib/sort';
import { WhyDisabled } from '@/components/WhyDisabled';
import './messenger.css';
import Link from '@/components/Link';
import { Icon } from '@/components/Icon';
import { useCallback, useEffect, useRef, useState } from 'react';
import { poller } from '@/lib/poll/poll';
import { fileUrl, msgDo, msgRead, msgUpload } from './client';
import { countsChanged } from '@/features/alerts/counts';
import { EMAIL_ANYWAY_WORDS, EMAIL_HELD_WORDS, emailHeld, NOT_EMAILED_WORDS,
  channelLabel, chatHeading, clockWhen, customerRows, customerThread, dayOf, FILTERS, typingWords, fillReply, KIND_WORDS, REPLY_WORDS, replyBy, replyChoices, shortWhen, sortRows, TICK_WORDS, ticks, waitWords,
  type Context, type CustomerRow, type CustomerThread, type Filter, type Item, type List, type Person, type QuickReply, type ReplyBy, type Row, type Side, type Thread
, wordsWithFile } from './model';

// Messages (REQ-982, REQ-983; migration 6490): one screen like iMessage and WhatsApp for Admin, every staff role, the
// renter and the owner (the co-owner doc 2, edit 30). The list beside the chat on a desktop; on a phone the list, and a chat
// opens full screen with a back button. Bubbles, ticks, typing, photos, files and voice notes; for staff also pin, mute,
// search, filters, staff-only notes, hand over, quick replies and the person's bookings beside the chat. The list
// refreshes every 5 seconds and an open chat every 2.5 (lib/poll slows both when nobody touches the page).
export function Messenger({ side, base = '', initialKey = null, initialQ = '', initialNew = false, field = false }: { side: Side; base?: string; initialKey?: string | null; initialQ?: string; initialNew?: boolean; field?: boolean }) {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [list, setList] = useState<List | null>(null);
  const [key, setKey] = useState<string | null>(side === 'owner' ? 'owner' : initialKey);
  const [q, setQ] = useState(initialQ);
  const [filter, setFilter] = useState<Filter>('all');
  const [err, setErr] = useState('');
  const [texts, setTexts] = useState<boolean | null>(null);
  const [info, setInfo] = useState(false);
  const [newChat, setNewChat] = useState(initialNew && side === 'staff');
  // the time the list was last read (the waiting times count from it; never read during render)
  const [now, setNow] = useState(0);

  const load = useCallback(async () => {
    try {
      if (side === 'staff') {
        const l = await msgRead<List>('staff', 'list', { q: q.trim() || undefined, filter });
        setList(l); setRows(l.rows);
      } else if (side === 'renter') {
        const l = await msgRead<{ rows: CustomerRow[]; texts_stopped: boolean }>('renter', 'list');
        setTexts(!l.texts_stopped);
        setRows(customerRows(l.rows));
      } else setRows([]);
      setErr('');
      setNow(Date.now());
    } catch (e) { setErr(e instanceof Error ? e.message : 'Could not load'); }
  }, [side, q, filter]);
  useEffect(() => {
    const first = setTimeout(() => void load(), 0);
    const due = poller(5000);
    const t = setInterval(() => { if (due()) void load(); }, 5000);
    return () => { clearTimeout(first); clearInterval(t); };
  }, [load]);
  useEffect(() => {
    const n = (rows ?? []).filter((r) => r.unread > 0 && !r.muted).length;
    document.title = `${n ? `(${n}) ` : ''}Messages | CarmaCars`;
  }, [rows]);
  const open = (k: string | null) => {
    setKey(k); setInfo(false);
    if (side !== 'owner') {
      const u = new URL(window.location.href);
      if (k) u.searchParams.set('c', k); else u.searchParams.delete('c');
      window.history.replaceState(null, '', u.toString());
    }
  };
  const sorted = sortRows(rows ?? [], filter, now);
  const sel = sorted.find((r) => r.convo === key) ?? null;

  return (
    <div className={`msg${side === 'staff' ? ' msg--info' : side === 'owner' ? ' msg--one' : ''}${key ? ' msg--open' : ''}${info ? ' msg--infoopen' : ''}`} data-testid="messenger">
      {side !== 'owner' && (
        <nav className="msg__list" aria-label="Conversations">
          <div className="msg__top">
            <div className="msg__toprow">
              <label className="vh" htmlFor="msg-q">Search messages</label>
              <input id="msg-q" className="msg__search" type="search" value={q} placeholder={side === 'staff' ? 'Search: name, booking, car, word' : 'Search bookings'}
                onChange={(e) => setQ(e.target.value)} data-testid="msg-search" />
              {side === 'staff' && <button type="button" className="msg__icon" aria-label="New chat with a colleague" onClick={() => setNewChat(true)} data-testid="msg-new">New</button>}
            </div>
            {side === 'staff' && (
              <div className="msg__chips" role="group" aria-label="Show">
                {FILTERS.map(([f, label]) => (
                  <button key={f} type="button" className="msg__chip" aria-pressed={filter === f} onClick={() => setFilter(f)}>{label}</button>))}
              </div>)}
            {side === 'renter' && texts !== null && (
              <label className="check small"><input type="checkbox" role="switch" className="switch" checked={texts} data-testid="msg-texts"
                onChange={(e) => { const on = e.target.checked; setTexts(on); void msgDo('renter', 'stop_texts', { on: !on }).catch(() => setTexts(!on)); }} />
                <span>Texts from CarmaCars {texts ? 'on' : 'stopped'}</span></label>)}
          </div>
          {err && <p className="msg__err" role="alert">{err}</p>}
          {rows === null ? <p className="msg__empty">Loading</p> : !sorted.length ? (
            <p className="msg__empty" data-testid="msg-empty">{q ? 'Nothing matches that search.' : side === 'renter' ? 'No messages yet. Messages about your bookings appear here.' : 'No conversations here yet.'}</p>
          ) : (
            <ul className="msg__rows">{sorted.map((r) => <RowItem key={r.convo} r={r} on={r.convo === key} now={now} onOpen={() => open(r.convo)} />)}</ul>
          )}
        </nav>)}
      {key ? <MessengerChat key={key} side={side} convo={key} row={sel} base={base} field={field} onBack={side === 'owner' ? null : () => open(null)} onChange={load} info={info} setInfo={setInfo} />
        : <section className="msg__chat"><p className="msg__empty">Choose a conversation.</p></section>}
      {newChat && side === 'staff' && <NewChat admin={!!list?.admin} onClose={() => setNewChat(false)} onOpen={(k) => { setNewChat(false); void load(); open(k); }} />}
    </div>
  );
}

function initial(s: string) { return (s.trim().charAt(0) || '?').toUpperCase(); }

function RowItem({ r, on, now, onOpen }: { r: Row; on: boolean; now: number; onOpen: () => void }) {
  const wait = waitWords(r.waiting_since, now);
  // REQ-1432: a renter knows a conversation by its car, not by the booking number (the app's Messages says the car)
  const [car, ...rest] = r.kind === 'r' && r.title.startsWith('Booking ') && r.sub ? r.sub.split(' · ') : [];
  const name = car ?? r.title, sub = car ? [r.title, ...rest].join(' · ') : r.sub;
  return (
    <li>
      <button type="button" className="msg__row" aria-current={on ? 'true' : undefined} onClick={onOpen} data-testid="msg-row" data-key={r.convo}>
        <span className={`msg__avatar msg__avatar--${r.kind}`} aria-hidden="true">{r.kind === 'g' ? '#' : car ? <Icon name="car" /> : initial(r.title)}</span>
        <span className="msg__rowmain">
          <span className="msg__name">{r.pinned && <span aria-label="Pinned" title="Pinned">📌</span>}<span>{name}</span>{r.muted && <span aria-label="Muted" title="Muted">🔕</span>}</span>
          <span className={`msg__last${r.typing ? ' msg__last--typing' : ''}`}>{r.typing ? 'typing' : `${r.last_dir === 'out' ? 'You: ' : ''}${r.last_body ?? 'No messages yet'}`}</span>
          <span className="msg__last">{[sub ?? KIND_WORDS[r.kind], r.ref, r.assigned_name ? `With ${r.assigned_name}` : null].filter(Boolean).join(' · ')}</span>
        </span>
        <span className="msg__side">
          <span suppressHydrationWarning>{shortWhen(r.last_at, now)}</span>
          {r.unread > 0 && <span className={`msg__count${r.muted ? ' msg__count--muted' : ''}`} aria-label={`${r.unread} unread`}>{r.unread > 99 ? '99+' : r.unread}</span>}
          {wait && <span className="msg__wait" suppressHydrationWarning>Waiting {wait}</span>}
        </span>
      </button>
    </li>
  );
}

function MessengerChat({ side, convo, row, base, field, onBack, onChange, info, setInfo }: {
  side: Side; convo: string; row: Row | null; base: string; field: boolean; onBack: (() => void) | null; onChange: () => void; info: boolean; setInfo: (v: boolean) => void;
}) {
  const [t, setT] = useState<Thread | null>(null);
  const [err, setErr] = useState('');
  const log = useRef<HTMLDivElement>(null);
  const count = useRef(0);
  const [handover, setHandover] = useState(false);
  // reel DhUZ49IRRj7 (optimistic UI): the words show the moment Send is pressed, marked until the server has them
  const [sending, setSending] = useState<{ convo: string; body: string } | null>(null);

  const load = useCallback(async () => {
    try {
      if (side === 'staff') setT(await msgRead<Thread>('staff', 'thread', { key: convo }));
      else {
        const c = await msgRead<CustomerThread>(side, 'thread', side === 'renter' ? { booking: convo } : {});
        setT(customerThread(side, convo, c));
      }
      setErr('');
    } catch (e) { setErr(e instanceof Error ? e.message : 'Could not load'); }
  }, [side, convo]);
  useEffect(() => {
    const first = setTimeout(() => void load(), 0);
    const due = poller(2500);
    const i = setInterval(() => { if (due()) void load(); }, 2500);
    return () => { clearTimeout(first); clearInterval(i); };
  }, [load]);
  useEffect(() => { if (sending) log.current?.scrollTo({ top: log.current.scrollHeight }); }, [sending]);
  useEffect(() => {
    const n = t?.items.length ?? 0;
    if (n !== count.current) { count.current = n; log.current?.scrollTo({ top: log.current.scrollHeight }); }
  }, [t]);
  // REQ-1372: a conversation just opened: the list and the top bar's numbers read again now
  const opened = t?.key ?? null;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { if (opened) { onChange(); countsChanged(); } }, [opened]);

  const act = async (action: string, p: Record<string, unknown> = {}) => {
    try { await msgDo('staff', action, { key: convo, ...p }); await load(); onChange(); }
    catch (e) { setErr(e instanceof Error ? e.message : 'That did not work'); }
  };
  const ctx = t?.context ?? null;
  const { title, sub } = chatHeading(side, convo, row, t);

  return (
    <>
      <section className="msg__chat" aria-labelledby="msg-h" data-testid="msg-chat">
        <header className="msg__head">
          {onBack && <button type="button" className="msg__icon msg__back" onClick={onBack} aria-label="Back to the conversations" data-testid="msg-back">‹ Back</button>}
          <div className="msg__headmain"><h2 className="msg__title" id="msg-h">{title}</h2><p className="msg__sub">{sub}</p></div>
          {side === 'staff' && t && (<>
            <button type="button" className="msg__icon" aria-pressed={!!t.state?.pinned} onClick={() => void act('pin', { on: !t.state?.pinned })} data-testid="msg-pin">{t.state?.pinned ? 'Unpin' : 'Pin'}</button>
            <button type="button" className="msg__icon" aria-pressed={!!t.state?.muted} onClick={() => void act('mute', { on: !t.state?.muted })} data-testid="msg-mute">{t.state?.muted ? 'Unmute' : 'Mute'}</button>
            {t.kind !== 'g' && <button type="button" className="msg__icon" onClick={() => setHandover(true)} data-testid="msg-handover">Hand over</button>}
            <button type="button" className="msg__icon" aria-pressed={info} onClick={() => setInfo(!info)} aria-label="Details">Details</button>
          </>)}
        </header>
        <div className="msg__log" ref={log} role="log" aria-live="polite" aria-label="Messages" tabIndex={0} data-testid="msg-log">
          {!t ? <p className="msg__empty">Loading</p> : !t.items.length ? <p className="msg__empty">No messages yet. Say hello.</p> : t.items.map((m, i) => (
            <Bubble key={m.id} m={m} prev={t.items[i - 1]} side={side} convo={convo} theirRead={t.their_read} />))}
          {sending?.convo === convo && (
            <div className="msg__b msg__b--out msg__b--sending" data-testid="msg-sending">
              <p className="msg__text">{sending.body}</p><span className="msg__meta">Sending</span>
            </div>)}
        </div>
        <p className="msg__typing" aria-live="polite">{typingWords(t?.typing ?? [])}</p>
        {err && <p className="msg__err" role="alert">{err}</p>}
        {t && <Composer side={side} convo={convo} t={t} field={field} onSent={async () => { await load(); onChange(); }} onErr={setErr}
          onSending={(body) => setSending(body === null ? null : { convo, body })} />}
      </section>
      {side === 'staff' && (
        <aside className="msg__info" aria-label="Details" data-testid="msg-info">
          {ctx ? <Details c={ctx} t={t!} base={base} /> : <p className="small muted">Choose a conversation.</p>}
          {info && <button type="button" className="btn btn--quiet btn--sm" onClick={() => setInfo(false)}>Close details</button>}
        </aside>)}
      {handover && t && <HandOver current={t.assigned?.user_id ?? null} onClose={() => setHandover(false)} onSave={async (to, note) => { setHandover(false); await act('assign', { to, body: note }); }} />}
    </>
  );
}

function Bubble({ m, prev, side, convo, theirRead }: { m: Item; prev: Item | undefined; side: Side; convo: string; theirRead: string | null }) {
  const day = !prev || dayOf(prev.at) !== dayOf(m.at) ? <p className="msg__day">{dayOf(m.at)}</p> : null;
  if (m.dir === 'sys') return <>{day}<p className="msg__sys">{m.body}</p></>;
  if (m.dir === 'note') return <>{day}<div className="msg__note" data-testid="msg-note"><b>Staff note, not sent{m.by ? `: ${m.by}` : ''}</b>{m.body}<span className="msg__meta">{clockWhen(m.at)}</span></div></>;
  const tk = ticks(m, theirRead);
  const via = side === 'staff' && m.channel !== 'staff' ? channelLabel(m.channel) : '';
  return (<>{day}
    <div className={`msg__b msg__b--${m.dir}`} data-testid="msg-bubble" data-dir={m.dir}>
      {m.dir === 'in' && m.by && <span className="msg__meta">{m.by}</span>}
      {m.file && <FileView side={side} convo={convo} f={m.file} />}
      {m.body && <p className="msg__text">{m.subject && m.channel === 'email' ? <><b>{m.subject}</b>{'\n'}</> : null}{m.body}</p>}
      <span className="msg__meta">
        <span>{clockWhen(m.at)}</span>
        {via && <span>{via}</span>}
        {m.booking && side === 'staff' && <span>{m.booking}</span>}
        {m.dir === 'out' && m.by && side === 'staff' && <span className="sent-by" data-testid="sent-by">Sent by {m.by}</span>}
        {tk && <span className={`msg__tick msg__tick--${tk}`} data-testid="msg-tick">{TICK_WORDS[tk]}</span>}
      </span>
    </div></>);
}

function FileView({ side, convo, f }: { side: Side; convo: string; f: NonNullable<Item['file']> }) {
  const url = fileUrl(side, side === 'staff' ? convo : '', f.id);
  // eslint-disable-next-line @next/next/no-img-element
  if (f.kind === 'photo') return <a href={url} target="_blank" rel="noreferrer"><img className="msg__img" src={url} alt={f.name} loading="lazy" /></a>;
  if (f.kind === 'voice') return <audio className="msg__audio" controls preload="none" src={url} aria-label="Voice note" />;
  return <a className="link" href={url} data-testid="msg-file">{f.name} ({Math.max(1, Math.round(f.bytes / 1024))} KB)</a>;
}

function Composer({ side, convo, t, field, onSent, onErr, onSending }: { side: Side; convo: string; t: Thread; field: boolean; onSent: () => Promise<void>; onErr: (s: string) => void; onSending: (body: string | null) => void }) {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  // REQ-1370: files on their way, and the words Send was pressed on meanwhile: they go when the last file has arrived
  const [attaching, setAttaching] = useState(false);
  const pressed = useRef<string | null>(null);
  const box = useRef('');
  useEffect(() => { box.current = text; }, [text]);
  const [note, setNote] = useState(false);
  const [choice, setChoice] = useState<ReplyBy | null>(null);
  const [anyway, setAnywayState] = useState(false);
  const anywayNow = useRef(false); // a voice note is sent from the moment recording began: the tick is read when it goes
  const setAnyway = (on: boolean) => { anywayNow.current = on; setAnywayState(on); };
  const [quick, setQuick] = useState<QuickReply[] | null>(null);
  const [rec, setRec] = useState<MediaRecorder | null>(null);
  const typed = useRef(0);
  const fileIn = useRef<HTMLInputElement>(null);
  const ctx = t.context;
  const stopped = !!(ctx?.texts_stopped || ctx?.opted_out);
  const choices = side === 'staff' ? replyChoices(t.kind, { textsStopped: stopped, field }) : [];
  const by = side === 'staff' ? replyBy(t.kind, t.items, { textsStopped: stopped, field, choice }) : 'portal';
  const held = side === 'staff' && !note && emailHeld(t.kind, by, ctx);
  const target = side === 'renter' ? { booking: convo } : side === 'staff' ? { key: convo } : {};

  const send = async (body: string, fileId?: string, last = true): Promise<boolean> => {
    if (!body.trim() && !fileId) return true;
    setBusy(true); onErr('');
    let unsent = false;
    let sent = true;
    const shown = !note && !fileId; // a note is not a message and a file has no words to show yet
    if (shown) { onSending(body); setText(''); }
    try {
      if (side !== 'staff') await msgDo(side, 'send', { ...target, body, file_id: fileId });
      else if (note) await msgDo('staff', 'note', { key: convo, body });
      else {
        // several files are several messages: the choice emails the last one, the renter opens the rest in their account
        const email = held && last && anywayNow.current;
        const r = await msgDo<{ emailed?: boolean }>('staff', 'reply', { key: convo, by, body, file_id: fileId, booking: ctx?.bookings?.[0]?.number, email_anyway: email });
        unsent = r?.emailed === false && (!held || email);
      }
      if (!shown) setText((now) => (now === body ? '' : now));
      if (last) setAnyway(false);
      await onSent();
      if (unsent) onErr(NOT_EMAILED_WORDS);
    } catch (e) {
      if (shown) setText((typed) => (typed ? `${body}\n${typed}` : body)); // the words come back, ahead of anything typed since
      onErr(e instanceof Error ? e.message : 'Not sent');
      sent = false;
    }
    if (shown) onSending(null);
    setBusy(false);
    return sent;
  };
  const later = () => {
    if (!text.trim()) return;
    pressed.current = pressed.current ? `${pressed.current}\n${text}` : text;
    setText(''); onSending(pressed.current);
  };
  // several go one after another, the typed words with the last one
  const attach = async (files: Array<{ f: File | Blob; name: string }>) => {
    if (!files.length) return;
    if (side === 'staff' && (by === 'sms' || by === 'chat')) { onErr('Files go in the portal or a staff chat: choose Portal and email to send it.'); return; }
    const before = text;
    setAttaching(true); onErr('');
    let problem = '';
    let arrived = false;
    for (const [i, x] of files.entries()) {
      const last = i === files.length - 1;
      let id: string;
      try { id = (await msgUpload(side, side === 'staff' ? convo : '', x.f, x.name)).id; } catch (e) { problem = e instanceof Error ? e.message : 'Not sent'; continue; }
      const went = last ? pressed.current : null;
      if (went !== null) pressed.current = null;
      // the words leave the box with the file, so a press meanwhile does not send them a second time
      const words = last ? wordsWithFile(went, before, box.current) : '';
      if (words) setText((now) => (now === words ? '' : now));
      const ok = await send(words, id, last);
      if (went !== null) onSending(null);
      if (words && !ok) setText((now) => (now ? `${words}\n${now}` : words));
      arrived = last && ok;
    }
    // pressed in the last moment: a message of its own; the last file did not arrive: the words come back to the box
    const left = pressed.current; pressed.current = null;
    setAttaching(false);
    if (left !== null) { onSending(null); if (arrived) await send(left); else setText((now) => (now ? `${left}\n${now}` : left)); }
    if (problem) onErr(problem);
  };
  const record = async () => {
    if (rec) { rec.stop(); return; }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const r = new MediaRecorder(stream);
      const parts: Blob[] = [];
      r.ondataavailable = (e) => parts.push(e.data);
      r.onstop = () => { stream.getTracks().forEach((x) => x.stop()); setRec(null); const b = new Blob(parts, { type: r.mimeType }); if (b.size) void attach([{ f: b, name: `voice-note.${r.mimeType.includes('mp4') ? 'm4a' : 'webm'}` }]); };
      r.start(); setRec(r);
    } catch { onErr('The microphone is not allowed in this browser.'); }
  };
  const openQuick = async () => {
    if (quick) { setQuick(null); return; }
    try { setQuick(await msgRead<QuickReply[]>('staff', 'quick_replies')); } catch { setQuick([]); }
  };
  const canFile = side !== 'staff' || by === 'portal' || by === 'post';
  return (
    <form className={`msg__compose${note ? ' msg__compose--note' : ''}`} data-testid="msg-compose" onSubmit={(e) => { e.preventDefault(); if (attaching && !note) later(); else if (!busy) void send(text); }}>
      {side === 'staff' && t.kind !== 'g' && (
        <div className="msg__bar">
          <label className="check small"><input type="checkbox" checked={note} onChange={(e) => setNote(e.target.checked)} data-testid="msg-note-mode" /><span>Staff note (not sent)</span></label>
          {!note && choices.length > 1 && (<><label htmlFor="msg-by">Reply by</label>
            <select id="msg-by" value={by} onChange={(e) => setChoice(e.target.value as ReplyBy)} data-testid="msg-by">{choices.map((c) => <option key={c} value={c}>{REPLY_WORDS[c]}</option>)}</select></>)}
          {!note && choices.length <= 1 && <span>Reply by {REPLY_WORDS[by].toLowerCase()}</span>}
          {!note && stopped && <span>Texts stopped by the customer</span>}
        </div>)}
      {held && (
        <div className="msg__bar" data-testid="msg-held"><span>{EMAIL_HELD_WORDS}</span>
          <label className="check small"><input type="checkbox" checked={anyway} onChange={(e) => setAnyway(e.target.checked)} data-testid="msg-email-anyway" /><span>{EMAIL_ANYWAY_WORDS}</span></label></div>)}
      <div className="msg__row2">
        {side === 'staff' && !note && (
          <div className="msg__pop">
            <button type="button" className="msg__icon" onClick={() => void openQuick()} aria-expanded={!!quick} data-testid="msg-quick">Quick</button>
            {quick && <ul className="msg__menu">{quick.length ? quick.map((r) => (
              <li key={r.id}><button type="button" onClick={() => { setText(fillReply(r.body, ctx, clockWhen)); setQuick(null); }}><b>{r.label}</b><br />{r.body}</button></li>))
              : <li className="small muted">No quick replies yet.</li>}</ul>}
          </div>)}
        {!note && canFile && (<>
          <input ref={fileIn} type="file" hidden accept="image/jpeg,image/png,image/webp,application/pdf,audio/*" multiple onChange={(e) => { const all = [...(e.target.files ?? [])]; e.target.value = ''; void attach(all.map((f) => ({ f, name: f.name }))); }} />
          <button type="button" className="msg__icon" onClick={() => fileIn.current?.click()} disabled={busy || attaching} aria-label="Send a photo or a file" data-testid="msg-attach">File</button>
          <button type="button" className={`msg__icon${rec ? ' msg__rec' : ''}`} onClick={() => void record()} disabled={(busy || attaching) && !rec} aria-label={rec ? 'Stop and send the voice note' : 'Record a voice note'} data-testid="msg-voice">{rec ? 'Stop' : 'Voice'}</button>
        </>)}
        <label className="vh" htmlFor="msg-input">{note ? 'Staff note' : 'Message'}</label>
        <textarea id="msg-input" className="msg__input" rows={1} maxLength={4000} value={text} placeholder={note ? 'A note only staff see' : 'Message'} data-testid="msg-input"
          onChange={(e) => { setText(e.target.value); if (!note && Date.now() - typed.current > 3000) { typed.current = Date.now(); void msgDo(side, 'typing', target).catch(() => undefined); } }}
          onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); (e.currentTarget.form as HTMLFormElement).requestSubmit(); } }} />
        <button type="submit" className="msg__send" disabled={(busy && !(attaching && !note)) || !text.trim()} data-testid="msg-send">{note ? 'Add note' : 'Send'}</button>
      </div>
    </form>
  );
}

function Details({ c, t, base }: { c: Context; t: Thread; base: string }) {
  const b = base || '/staff';
  return (<>
    <h3>{c.name ?? KIND_WORDS[t.kind]}</h3>
    {t.assigned && <div className="msg__card"><b>Handed to {t.assigned.name}</b>{t.assigned.by ? <span>By {t.assigned.by}</span> : null}{t.assigned.note ? <span>{t.assigned.note}</span> : null}</div>}
    {c.kind === 'renter' && (<>
      {c.texts_stopped && <p className="small">This renter stopped our texts.</p>}
      {/* cars: one person's bookings */ newestFirst(c.bookings ?? [], 'pickup_at').map((k) => (
        <div key={k.number} className="msg__card" data-testid="msg-booking">
          <b>{k.number}</b><span>{k.car ?? ''}</span><span>{k.status.replace(/_/g, ' ')}</span>
          <span>{clockWhen(k.pickup_at)} to {clockWhen(k.return_at)}</span>
          {k.total_cents != null && <span>${(k.total_cents / 100).toFixed(2)}</span>}
          <div className="msg__btns">
            <Link prefetch={false} className="btn btn--sm btn--quiet" href={`${b}/bookings/${encodeURIComponent(k.number)}`}>Open</Link>
            <Link prefetch={false} className="btn btn--sm btn--quiet" href={`${b}/bookings/${encodeURIComponent(k.number)}?tab=money#bk-money`}>Payment link</Link>
            <Link prefetch={false} className="btn btn--sm btn--quiet" href={`${b}/bookings/${encodeURIComponent(k.number)}?tab=documents#bk-documents`}>Request documents</Link>
          </div>
        </div>))}
      <Link prefetch={false} className="btn btn--sm btn--primary" href={`${b}/offers/new`}>Send an offer</Link>
    </>)}
    {c.kind === 'lead' && (<div className="msg__card"><b>{c.lead_kind ?? 'Lead'}</b><span>{c.status}</span>{c.car && <span>{c.car}</span>}<span>{c.assigned ? `Claimed by ${c.assigned}` : 'Not claimed'}</span>
      <div className="msg__btns"><Link prefetch={false} className="btn btn--sm btn--quiet" href={`${b}/${b === '/admin' ? 'sales-leads' : 'leads'}?lead=${c.id}`}>Open the lead</Link>
        <Link prefetch={false} className="btn btn--sm btn--primary" href={`${b}/offers/new`}>Send an offer</Link></div></div>)}
    {c.kind === 'owner' && (<div className="msg__card"><b>Cars</b>{(c.cars ?? []).map((x) => <span key={x}>{x}</span>)}
      <Link prefetch={false} className="btn btn--sm btn--quiet" href={b === '/admin' ? `/admin/owners/${c.id}` : `/staff/owners`}>Open the owner</Link></div>)}
    {c.kind === 'chat' && (<div className="msg__card"><b>Live chat {c.number}</b><span>{c.status}</span>{c.page && <span>Started on {c.page}</span>}
      <Link prefetch={false} className="btn btn--sm btn--quiet" href={`${b}/visitors?view=chat&id=${c.id}`}>Take over, hand back or close</Link></div>)}
    {c.kind === 'number' && <p className="small">A number we could not match to a renter, owner or lead. {c.opted_out ? 'It stopped our texts.' : ''}</p>}
    {c.kind === 'staff' && t.members && (<div className="msg__card"><b>{t.members.length} members</b>{t.members.map((m) => <span key={m.id}>{m.name}</span>)}
      {c.group_kind === 'team' && <span className="muted">Members come from the staff roles.</span>}</div>)}
  </>);
}

function usePeople() {
  const [people, setPeople] = useState<Person[] | null>(null);
  useEffect(() => { void msgRead<Person[]>('staff', 'people').then(setPeople, () => setPeople([])); }, []);
  return people;
}

function Dialog({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  const d = useRef<HTMLDialogElement>(null);
  useEffect(() => { d.current?.showModal(); }, []);
  return (
    <dialog ref={d} className="msg__dialog" aria-label={title} onClose={onClose} onCancel={onClose}>
      <div className="stack"><h2 className="d4">{title}</h2>{children}
        <button type="button" className="btn btn--quiet btn--sm" onClick={() => d.current?.close()}>Cancel</button></div>
    </dialog>
  );
}

function HandOver({ current, onClose, onSave }: { current: string | null; onClose: () => void; onSave: (to: string | null, note: string) => Promise<void> }) {
  const people = usePeople();
  const [to, setTo] = useState(current ?? '');
  const [note, setNote] = useState('');
  return (
    <Dialog title="Hand over this conversation" onClose={onClose}>
      <label className="label" htmlFor="msg-to">To</label>
      <select id="msg-to" className="select" value={to} onChange={(e) => setTo(e.target.value)} data-testid="msg-handover-to">
        <option value="">Nobody (take it back)</option>{(people ?? []).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
      <label className="label" htmlFor="msg-hn">Note for them (staff only)</label>
      <textarea id="msg-hn" className="textarea" rows={3} maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} />
      <button type="button" className="btn btn--primary" onClick={() => void onSave(to || null, note)} data-testid="msg-handover-save">{to ? 'Hand over' : 'Take it back'}</button>
    </Dialog>
  );
}

function NewChat({ admin, onClose, onOpen }: { admin: boolean; onClose: () => void; onOpen: (key: string) => void }) {
  const people = usePeople();
  const [name, setName] = useState('');
  const [members, setMembers] = useState<string[]>([]);
  const [err, setErr] = useState('');
  const go = async (action: 'direct' | 'group_create', p: Record<string, unknown>) => {
    try { const r = await msgDo<{ key: string }>('staff', action, p); onOpen(r.key); } catch (e) { setErr(e instanceof Error ? e.message : 'That did not work'); }
  };
  return (
    <Dialog title="New chat" onClose={onClose}>
      <p className="small muted">Write to a colleague. Your team groups are already in your list.</p>
      <ul className="msg__menu" style={{ position: 'static', width: '100%', boxShadow: 'none' }}>
        {people === null ? <li className="small">Loading</li> : people.map((p) => (
          <li key={p.id}><button type="button" onClick={() => void go('direct', { to: p.id })} data-testid="msg-person">{p.name}</button></li>))}
      </ul>
      {admin && (<details><summary className="small">Make a named group (Admin)</summary>
        <div className="stack">
          <label className="label" htmlFor="msg-gn">Group name</label>
          <input id="msg-gn" className="input" value={name} maxLength={80} onChange={(e) => setName(e.target.value)} />
          {(people ?? []).map((p) => (<label key={p.id} className="check small"><input type="checkbox" checked={members.includes(p.id)}
            onChange={(e) => setMembers(e.target.checked ? [...members, p.id] : members.filter((x) => x !== p.id))} /><span>{p.name}</span></label>))}
          <button type="button" className="btn btn--primary btn--sm" disabled={!name.trim()} onClick={() => void go('group_create', { name, members })} aria-describedby="why-msg-group">Make the group</button>
          <WhyDisabled id="why-msg-group" why={!name.trim() && 'Give the group a name first.'} />
        </div></details>)}
      {err && <p className="msg__err" role="alert">{err}</p>}
    </Dialog>
  );
}
