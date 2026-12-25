'use client';
import { useEffect, useRef, useState } from 'react';
import Link from '@/components/Link';
import { DateInput } from '@/components/DateInput';
import { useRouter } from 'next/navigation';
import { opsAct } from '@/server/actions/ops';
import { PriceBreakdown } from '@/features/portal/Blocks';
import { LateReturnChoice } from '@/features/handover/LateReturnChoice';
import { blocker, choiceWhy, inboxAt, lateValue, press, sideOf, switched, widgetProblem, type Inbox, type Mode, type Run, type Values, type Widget } from './model';
import './practice.css';

/** whole seconds since a time (the run's length, sent with its done) */
const secondsSince = (t: number) => Math.round((Date.now() - t) / 1000);

// REQ-786: one practice run, played on a copy of the real screen. Every button here changes only this page's state; the one
// call to the server is "done" at the end (academy_practice_done: how, mistakes, seconds), so no offer, booking, payment,
// email, text or notice is ever made. "Show me" points at what to do next; "On my own" gives the hint only after a mistake.
// REQ-794: a run goes back and forth between the renter's phone and the staff portal, and the texts, emails and codes the
// real system would send pop up on the phone that gets them (a fake inbox). The price box and the late return choice are
// the real components, fed sample data.
export function Practice({ run, base, done }: { run: Run; base: string; done: boolean }) {
  const router = useRouter();
  const [mode, setMode] = useState<Mode | null>(null);
  const [i, setI] = useState(0);
  const [v, setV] = useState<Values>({});
  const [mistakes, setMistakes] = useState(0);
  const [msg, setMsg] = useState<{ tone: 'ok' | 'warn'; text: string } | null>(null);
  const [wrongPicks, setWrongPicks] = useState<Record<string, string>>({});
  const [finished, setFinished] = useState<null | 'saving' | 'saved' | 'error'>(null);
  const [opened, setOpened] = useState(false);
  const [inboxOpen, setInboxOpen] = useState(false);
  const [toastGone, setToastGone] = useState(-1);
  const started = useRef(0);
  const step = run.steps[i]!;
  const side = sideOf(step);
  const left = mode ? blocker(step, v) : null;
  const showTarget = mode === 'show';
  const heading = useRef<HTMLHeadingElement>(null);
  // a new step: focus its heading, so a keyboard or screen reader user starts there (not at the top of the page)
  useEffect(() => { if (mode && i > 0) heading.current?.focus(); }, [i, mode]);
  const right = step.buttons.find((b) => b.right)?.label;
  const next = !showTarget ? '' : left ? left.hint : right ? `Press ${right}.` : 'Press Continue.';
  const arrived = (step.inbox ?? []).filter((m) => m.to === side);
  const toasts = toastGone === i ? [] : arrived;
  const box = inboxAt(run.steps, i, side);
  const who = side === 'renter' ? `${run.renter ?? 'The renter'}'s phone` : `${run.role} portal`;

  const start = (m: Mode) => { setMode(m); setI(0); setV({}); setMistakes(0); setMsg(null); setWrongPicks({}); setFinished(null); setInboxOpen(false); setToastGone(-1); started.current = Date.now(); };
  const set = (id: string, value: Values[string]) => { setV((x) => ({ ...x, [id]: value })); setMsg(null); };
  const pick = (w: Extract<Widget, { kind: 'choice' }>, n: number) => {
    set(w.id, String(n));
    const why = choiceWhy(w, n);
    if (why) { setMistakes((m) => m + 1); setWrongPicks((x) => ({ ...x, [w.id]: why })); }
    else setWrongPicks((x) => { const y = { ...x }; delete y[w.id]; return y; });
  };
  const [why, setWhy] = useState(''); // the server's own reason (a run finished under 15 seconds is refused)
  const finish = async () => {
    setFinished('saving');
    const r = await opsAct<{ academy_done: boolean; opened: boolean }>('academy_practice_done', { run: run.code, mode, mistakes, seconds: secondsSince(started.current) });
    if (r.ok) { setFinished('saved'); setOpened(Boolean(r.data.opened)); router.refresh(); } else { setWhy(r.message); setFinished('error'); }
  };
  const go = (label: string | null) => {
    const r = press(step, v, label);
    if (r.mistake) setMistakes((m) => m + 1);
    if (!r.ok) { if (r.message) setMsg({ tone: 'warn', text: r.message }); return; }
    if (i + 1 < run.steps.length) { setI(i + 1); setInboxOpen(false); setMsg(r.message ? { tone: 'ok', text: r.message } : null); setWrongPicks({}); window.scrollTo({ top: 0, behavior: 'smooth' }); }
    else { setMsg(r.message ? { tone: 'ok', text: r.message } : null); void finish(); }
  };

  if (!mode) {
    const both = run.steps.some((s) => sideOf(s) === 'renter');
    return (
      <section className="pt-card stack" aria-labelledby="pr-start" data-testid="practice-start">
        <h2 className="d4" id="pr-start">{run.title}</h2>
        <p>{run.blurb}</p>
        <p className="small muted">{run.steps.length} steps on a copy of {run.real}{both ? `, switching between the renter's phone and your portal so you see both sides` : ''}, with a sample customer and car. Nothing you do here is saved or sent: no offer, booking, payment, email or text. Codes and messages show up on the sample phone.{done ? ' You finished this run before; do it again any time.' : ''}</p>
        <div className="pr-row">
          <button type="button" className="btn btn--primary" onClick={() => start('show')} data-testid="practice-show">Show me each step</button>
          <button type="button" className="btn btn--ghost" onClick={() => start('own')} data-testid="practice-own">Try it on my own</button>
        </div>
      </section>
    );
  }

  if (finished) return (
    <section className="pt-card stack" aria-labelledby="pr-done" data-testid="practice-done" role="status">
      <h2 className="d4" id="pr-done">{finished === 'error' ? 'Not recorded' : 'Practice done'}</h2>
      {msg?.tone === 'ok' && <p className="pr-result">{msg.text}</p>}
      <p>{run.title}: {mistakes === 0 ? 'no mistakes' : `${mistakes} mistake${mistakes === 1 ? '' : 's'}`}, {mode === 'own' ? 'on your own' : 'with each step shown'}.</p>
      {finished === 'saving' && <p className="small muted">Recording that you finished it…</p>}
      {finished === 'error' && <p className="alert alert--error"><span>{why || 'Your run could not be recorded. Check your connection.'} Then press Try again.</span></p>}
      {finished === 'saved' && opened && <p className="alert alert--ok" data-testid="practice-opened"><span>Your academy is done: your portal is open.</span></p>}
      <div className="pr-row">
        {finished === 'error' && <button type="button" className="btn btn--primary" onClick={() => void finish()}>Try again</button>}
        <Link prefetch={false} className="btn btn--primary" href={base}>Back to the academy</Link>
        <button type="button" className="btn btn--ghost" onClick={() => start(mistakes ? 'own' : mode)} data-testid="practice-again">{mistakes ? 'Do it again on my own' : 'Do it again'}</button>
      </div>
    </section>
  );

  const target = (id: string) => (showTarget && left?.id === id ? ' pr-target' : '');
  const hint = (w: Widget) => { const p = widgetProblem(w, v); return p && (showTarget || msg) ? p : ''; };
  const body = (
    <div className={`${side === 'renter' ? 'pr-phone__body' : 'pr-screen__body'} stack`}>
      <h3 className="pr-h" ref={heading} tabIndex={-1}>{step.heading}</h3>
      {step.widgets.map((w, k) => <WidgetView key={`${step.id}-${k}`} w={w} v={v} set={set} pick={pick} cls={'id' in w ? target(w.id) : ''} hint={hint(w)} wrong={'id' in w ? wrongPicks[w.id] : undefined} />)}
      <div className="pr-row pr-actions">
        {step.buttons.length === 0
          ? <button type="button" className={`btn btn--primary${showTarget && !left ? ' pr-target' : ''}`} onClick={() => go(null)} data-testid="practice-continue">Continue</button>
          : step.buttons.map((b) => <button key={b.label} type="button" className={`btn ${b.tone === 'primary' ? 'btn--primary' : 'btn--ghost'}${showTarget && b.right && !left ? ' pr-target' : ''}`} onClick={() => go(b.label)} data-testid="practice-button">{b.label}</button>)}
      </div>
    </div>
  );
  const inbox = (
    <>
      {toasts.map((m, k) => <InboxToast key={k} m={m} onClose={() => setToastGone(i)} />)}
      {inboxOpen && <InboxList items={box} onClose={() => setInboxOpen(false)} />}
    </>
  );
  return (
    <div className="stack" data-testid={`practice-${run.code}`}>
      <p className="alert alert--warn pr-banner" role="note"><span className="alert__title">Practice</span><span>Sample customer and car. Nothing here is saved or sent.</span></p>
      <section className="pr-coach" data-testid="practice-coach">
        <p className="pr-coach__n">Step {i + 1} of {run.steps.length} · {mistakes} mistake{mistakes === 1 ? '' : 's'}</p>
        {switched(run.steps, i) && <p className="pr-msg pr-msg--side" data-testid="practice-switch">{side === 'renter' ? `Now you are ${run.renter ?? 'the renter'}, on their phone.` : `Back to you, in the ${run.role} portal.`}</p>}
        <p className="pr-coach__say">{step.say}</p>
        {next && !msg && <p className="pr-msg pr-msg--next" data-testid="practice-next">Next: {next}</p>}
        {msg && <p className={`pr-msg pr-msg--${msg.tone}`} role="status" data-testid="practice-msg">{msg.text}</p>}
        <div className="pr-bar" aria-hidden="true"><span style={{ inlineSize: `${(i / run.steps.length) * 100}%` }} /></div>
      </section>
      {side === 'renter' ? (
        <div className="pr-phone" role="group" aria-label={who} data-testid="practice-phone">
          <div className="pr-phone__status"><span>9:41</span><span className="pr-phone__who">{who}</span>
            <button type="button" className="pr-phone__inbox" aria-expanded={inboxOpen} aria-controls="pr-inbox" onClick={() => setInboxOpen(!inboxOpen)} data-testid="practice-inbox">Messages{box.length ? ` (${box.length})` : ''}</button></div>
          <div className="pr-phone__url">carmacars.ca{step.at}</div>
          {inbox}
          {body}
        </div>
      ) : (
        <div className="pr-screen" role="group" aria-label={who}>
          <div className="pr-screen__bar"><span className="pr-dot" /><span className="pr-dot" /><span className="pr-dot" /><span className="pr-url">{step.at}</span>
            <button type="button" className="pr-phone__inbox" aria-expanded={inboxOpen} aria-controls="pr-inbox" onClick={() => setInboxOpen(!inboxOpen)} data-testid="practice-inbox">Your phone{box.length ? ` (${box.length})` : ''}</button>
            <span className="pr-role">{run.role}</span></div>
          {inbox}
          {body}
        </div>
      )}
    </div>
  );
}

/** A text, email or call as it pops up on the phone: the code big, so it can be typed into the screen. */
function InboxToast({ m, onClose }: { m: Inbox; onClose: () => void }) {
  return (
    <div className="pr-toast" role="status" data-testid="practice-toast">
      <p className="pr-toast__from"><b>{m.via === 'text' ? 'Text' : m.via === 'email' ? 'Email' : 'Incoming call'}</b> · {m.from}</p>
      {m.subject && <p className="pr-toast__subject">{m.subject}</p>}
      <p className="pr-toast__body">{m.body}</p>
      {m.code && <p className="pr-toast__code" data-testid="practice-code">Code: <span className="num">{m.code}</span></p>}
      <button type="button" className="btn btn--quiet btn--sm" onClick={onClose}>Dismiss</button>
    </div>
  );
}

function InboxList({ items, onClose }: { items: Inbox[]; onClose: () => void }) {
  return (
    <section className="pr-inbox" id="pr-inbox" aria-label="Messages" data-testid="practice-inbox-list">
      <div className="pr-row"><b>Messages</b><button type="button" className="btn btn--quiet btn--sm" onClick={onClose}>Close</button></div>
      {items.length === 0 ? <p className="small muted">Nothing yet.</p> : (
        <ul className="pr-inbox__list">{items.map((m, k) => (
          <li key={k}><p className="small muted">{m.via === 'text' ? 'Text' : m.via === 'email' ? 'Email' : 'Call'} from {m.from}</p>
            {m.subject && <p className="small"><b>{m.subject}</b></p>}<p className="small">{m.body}</p>{m.code && <p className="pr-toast__code">Code: <span className="num">{m.code}</span></p>}</li>))}</ul>)}
    </section>
  );
}

function WidgetView({ w, v, set, pick, cls, hint, wrong }: { w: Widget; v: Values; set: (id: string, x: Values[string]) => void; pick: (w: Extract<Widget, { kind: 'choice' }>, n: number) => void; cls: string; hint: string; wrong?: string }) {
  const id = 'id' in w ? `pr-${w.id}` : '';
  const hintId = `${id}-hint`;
  const hintEl = hint ? <p className="small pr-hint" id={hintId}>{hint}</p> : null;
  const described = hint ? hintId : undefined;
  switch (w.kind) {
    case 'info': return (
      <div className="pr-info"><p className="pr-info__h">{w.heading}</p><dl>{w.rows.map(([k, x]) => <div key={k}><dt>{k}</dt><dd>{x}</dd></div>)}</dl></div>);
    case 'price': return (
      <section className="pt-card" aria-label={w.heading}><h4 className="d4">{w.heading}</h4>
        <PriceBreakdown lines={w.lines} hst={w.hst} total={w.total} totalLabel={w.totalLabel} deposit={w.deposit} /></section>);
    case 'changes': return (
      <section className="pt-card" aria-label={w.heading}><h4 className="d4">{w.heading}</h4>
        <ul className="pt-changes">{w.rows.map(([k, a, b]) => <li key={k}><span className="small muted">{k}</span><span><del>{a}</del> <span className="vh">changed to</span> <ins>{b}</ins></span></li>)}</ul></section>);
    case 'late': return (
      <div className={cls.trim()}>
        <LateReturnChoice late={w.late} value={lateValue(v[w.id])} onChange={(c) => set(w.id, JSON.stringify(c))} name={id} />
        {hintEl}</div>);
    case 'text': return (
      <div className={`field${cls}`}><label className="label" htmlFor={id}>{w.label}{w.optional ? ' (optional)' : ''}</label>
        {w.multiline ? <textarea id={id} aria-describedby={described} className="input" rows={3} value={String(v[w.id] ?? '')} onChange={(e) => set(w.id, e.target.value)} />
          : <input id={id} aria-describedby={described} className="input" type={w.type === 'date' ? 'date' : 'text'} inputMode={w.type === 'number' ? 'numeric' : undefined} value={String(v[w.id] ?? '')} onChange={(e) => set(w.id, e.target.value)} />}
        {hintEl}</div>);
    case 'dates': return (
      <div className={`pr-row2${cls}`}>
        <div className="field"><label className="label" htmlFor={`${id}-from`}>{w.from}</label><DateInput id={`${id}-from`} className="input" type="datetime-local" value={String(v[`${w.id}.from`] ?? '')} onChange={(e) => set(`${w.id}.from`, e.target.value)} /></div>
        <div className="field"><label className="label" htmlFor={`${id}-to`}>{w.to}</label><DateInput id={`${id}-to`} className="input" type="datetime-local" value={String(v[`${w.id}.to`] ?? '')} onChange={(e) => set(`${w.id}.to`, e.target.value)} /></div>
        {hintEl}</div>);
    case 'choice': return (
      <fieldset className={`ui-group${cls}`}><legend>{w.label}</legend>
        {w.options.map((o, n) => {
          const on = v[w.id] === String(n);
          return <label key={o} className={`option${on ? (n === w.answer ? ' is-right' : ' is-wrong') : ''}`}><input type="radio" name={id} checked={on} onChange={() => pick(w, n)} /><span className="option__title">{o}</span></label>;
        })}
        {wrong ? <p className="small pr-hint" role="status">{wrong}</p> : hintEl}</fieldset>);
    case 'check': return (
      <div className={cls.trim()}><label className="option"><input type="checkbox" checked={v[w.id] === true} onChange={(e) => set(w.id, e.target.checked)} /><span className="option__title">{w.label}</span></label>{hintEl}</div>);
    case 'photos': {
      const got = (v[w.id] as string[] | undefined) ?? [];
      return (
        <div className={`stack${cls}`}><p className="label">{w.label} ({got.length} of {w.shots.length})</p>
          <ul className="pr-shots">{w.shots.map((s) => {
            const taken = got.includes(s);
            return <li key={s}><button type="button" className={`pr-shot${taken ? ' is-taken' : ''}`} aria-pressed={taken} onClick={() => set(w.id, taken ? got.filter((x) => x !== s) : [...got, s])}>
              <span className="pr-shot__img" aria-hidden="true">{taken ? '✓' : '+'}</span><span>{s}</span><span className="small muted">{taken ? 'Taken' : 'Take photo'}</span></button></li>;
          })}</ul>{hintEl}</div>);
    }
  }
}
