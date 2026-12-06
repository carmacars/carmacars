'use client';
import { useEffect, useRef, useState } from 'react';
import Link from '@/components/Link';
import { DateInput } from '@/components/DateInput';
import { useRouter } from 'next/navigation';
import { opsAct } from '@/server/actions/ops';
import { blocker, choiceWhy, press, widgetProblem, type Mode, type Run, type Values, type Widget } from './model';
import './practice.css';

/** whole seconds since a time (the run's length, sent with its done) */
const secondsSince = (t: number) => Math.round((Date.now() - t) / 1000);

// REQ-786: one practice run, played on a copy of the real screen. Every button here changes only this page's state; the one
// call to the server is "done" at the end (academy_practice_done: how, mistakes, seconds), so no offer, booking, payment,
// email, text or notice is ever made. "Show me" points at what to do next; "On my own" gives the hint only after a mistake.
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
  const started = useRef(0);
  const step = run.steps[i]!;
  const left = mode ? blocker(step, v) : null;
  const showTarget = mode === 'show';
  const heading = useRef<HTMLHeadingElement>(null);
  // a new step: focus its heading, so a keyboard or screen reader user starts there (not at the top of the page)
  useEffect(() => { if (mode && i > 0) heading.current?.focus(); }, [i, mode]);
  const right = step.buttons.find((b) => b.right)?.label;
  const next = !showTarget ? '' : left ? left.hint : right ? `Press ${right}.` : 'Press Continue.';

  const start = (m: Mode) => { setMode(m); setI(0); setV({}); setMistakes(0); setMsg(null); setWrongPicks({}); setFinished(null); started.current = Date.now(); };
  const set = (id: string, value: Values[string]) => { setV((x) => ({ ...x, [id]: value })); setMsg(null); };
  const pick = (w: Extract<Widget, { kind: 'choice' }>, n: number) => {
    set(w.id, String(n));
    const why = choiceWhy(w, n);
    if (why) { setMistakes((m) => m + 1); setWrongPicks((x) => ({ ...x, [w.id]: why })); }
    else setWrongPicks((x) => { const y = { ...x }; delete y[w.id]; return y; });
  };
  const finish = async () => {
    setFinished('saving');
    const r = await opsAct<{ academy_done: boolean; opened: boolean }>('academy_practice_done', { run: run.code, mode, mistakes, seconds: secondsSince(started.current) });
    if (r.ok) { setFinished('saved'); setOpened(Boolean(r.data.opened)); router.refresh(); } else setFinished('error');
  };
  const go = (label: string | null) => {
    const r = press(step, v, label);
    if (r.mistake) setMistakes((m) => m + 1);
    if (!r.ok) { if (r.message) setMsg({ tone: 'warn', text: r.message }); return; }
    if (i + 1 < run.steps.length) { setI(i + 1); setMsg(r.message ? { tone: 'ok', text: r.message } : null); setWrongPicks({}); window.scrollTo({ top: 0, behavior: 'smooth' }); }
    else { setMsg(r.message ? { tone: 'ok', text: r.message } : null); void finish(); }
  };

  if (!mode) return (
    <section className="pt-card stack" aria-labelledby="pr-start" data-testid="practice-start">
      <h2 className="d4" id="pr-start">{run.title}</h2>
      <p>{run.blurb}</p>
      <p className="small muted">{run.steps.length} steps on a copy of {run.real}, with a sample customer and car. Nothing you do here is saved or sent: no offer, booking, payment, email or text.{done ? ' You finished this run before; do it again any time.' : ''}</p>
      <div className="pr-row">
        <button type="button" className="btn btn--primary" onClick={() => start('show')} data-testid="practice-show">Show me each step</button>
        <button type="button" className="btn btn--ghost" onClick={() => start('own')} data-testid="practice-own">Try it on my own</button>
      </div>
    </section>
  );

  if (finished) return (
    <section className="pt-card stack" aria-labelledby="pr-done" data-testid="practice-done" role="status">
      <h2 className="d4" id="pr-done">{finished === 'error' ? 'Not recorded' : 'Practice done'}</h2>
      {msg?.tone === 'ok' && <p className="pr-result">{msg.text}</p>}
      <p>{run.title}: {mistakes === 0 ? 'no mistakes' : `${mistakes} mistake${mistakes === 1 ? '' : 's'}`}, {mode === 'own' ? 'on your own' : 'with each step shown'}.</p>
      {finished === 'saving' && <p className="small muted">Recording that you finished it…</p>}
      {finished === 'error' && <p className="alert alert--error"><span>Your run could not be recorded. Check your connection and press Try again.</span></p>}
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
  return (
    <div className="stack" data-testid={`practice-${run.code}`}>
      <p className="alert alert--warn pr-banner" role="note"><span className="alert__title">Practice</span><span>Sample customer and car. Nothing here is saved or sent.</span></p>
      <section className="pr-coach" data-testid="practice-coach">
        <p className="pr-coach__n">Step {i + 1} of {run.steps.length} · {mistakes} mistake{mistakes === 1 ? '' : 's'}</p>
        <p className="pr-coach__say">{step.say}</p>
        {next && !msg && <p className="pr-msg pr-msg--next" data-testid="practice-next">Next: {next}</p>}
        {msg && <p className={`pr-msg pr-msg--${msg.tone}`} role="status" data-testid="practice-msg">{msg.text}</p>}
        <div className="pr-bar" aria-hidden="true"><span style={{ inlineSize: `${(i / run.steps.length) * 100}%` }} /></div>
      </section>
      <div className="pr-screen">
        <div className="pr-screen__bar"><span className="pr-dot" /><span className="pr-dot" /><span className="pr-dot" /><span className="pr-url">{step.at}</span><span className="pr-role">{run.role}</span></div>
        <div className="pr-screen__body stack">
          <h3 className="pr-h" ref={heading} tabIndex={-1}>{step.heading}</h3>
          {step.widgets.map((w, k) => <WidgetView key={`${step.id}-${k}`} w={w} v={v} set={set} pick={pick} cls={'id' in w ? target(w.id) : ''} hint={hint(w)} wrong={'id' in w ? wrongPicks[w.id] : undefined} />)}
          <div className="pr-row pr-actions">
            {step.buttons.length === 0
              ? <button type="button" className={`btn btn--primary${showTarget && !left ? ' pr-target' : ''}`} onClick={() => go(null)} data-testid="practice-continue">Continue</button>
              : step.buttons.map((b) => <button key={b.label} type="button" className={`btn ${b.tone === 'primary' ? 'btn--primary' : 'btn--ghost'}${showTarget && b.right && !left ? ' pr-target' : ''}`} onClick={() => go(b.label)} data-testid="practice-button">{b.label}</button>)}
          </div>
        </div>
      </div>
    </div>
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
