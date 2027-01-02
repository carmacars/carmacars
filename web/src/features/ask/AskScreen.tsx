'use client';
import './ask.css';
import { useCallback, useEffect, useRef, useState } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { poller } from '@/lib/poll/poll';
import { showPill } from '@/lib/pill';
import { useLive } from '@/features/live/realtime/useLive';
import { voiceState } from '@/features/phone/voice';
import { AskCard } from './AskCard';
import { askOutcome, askView, type Ask } from './model';

// REQ-1560: a question an agent asks a person opens over the whole screen, on every page of the Admin and staff portals. Every
// question also makes an alert (8011), so the person's own live topic says at once that one came, was answered or ended; the
// minute's read brings back what was put off. Drawn as a modal <dialog>: the page below keeps everything typed in it.
const EVERY_MS = 60_000;
const LOOK_MS = 1500;
/** A tap already on its way to the page below, or a second tap on the last answer, answers nothing. */
const GUARD_MS = 700;
/** A call in the browser, or one that rings or runs on the phone line (the caller pop-up). */
const onCall = (): boolean => voiceState().phase !== 'idle' || !!document.querySelector('.cpop-card.is-live, .cpop-chip.is-live');
/** A signature box, the signing steps or a pickup or return checklist on the page (the app's own rule: push/busy.ts). */
const HOLDS = '.sigpad, [data-testid="esign-flow"], [data-testid="sign-doc-form"], [data-testid="checklist"]';
/** Something typed but not sent, a window of the page that is open, or a call: the question waits in one line. `hold`: out of sight. */
function busyNow(self: HTMLDialogElement | null): boolean | 'hold' {
  if (!typed(self) && document.querySelector(HOLDS)) return 'hold';
  if (onCall()) return true;
  if ([...document.querySelectorAll('dialog[open]')].some((d) => d !== self && !self?.contains(d))) return true;
  const a = document.activeElement;
  if (!a || self?.contains(a)) return false;
  return a instanceof HTMLTextAreaElement || a instanceof HTMLSelectElement || (a instanceof HTMLElement && a.isContentEditable)
    || (a instanceof HTMLInputElement && !['button', 'submit', 'checkbox', 'radio'].includes(a.type));
}
/** An answer being typed on the question's own page: it is never taken away. */
const typed = (self: HTMLDialogElement | null): boolean => [...(self?.querySelectorAll<HTMLTextAreaElement>('dialog[open] textarea') ?? [])].some((t) => t.value.trim() !== '');

export function AskScreen({ quiet = false, topic }: { quiet?: boolean; topic?: string | null }) {
  const router = useRouter();
  const [list, setList] = useState<Ask[]>([]);
  const [now, setNow] = useState(0);
  const [busy, setBusy] = useState<boolean | 'hold'>(false);
  const [aside, setAside] = useState<string[]>([]);
  const [want, setWant] = useState<string | null>(null);   // "Answer" pressed on the line: it opens during a call too
  const [shown, setShown] = useState<Ask | null>(null);    // the one on screen, kept while it is open
  const [late, setLate] = useState<Ask | null>(null);      // settled elsewhere while an answer was typed here
  const [note, setNote] = useState<string | null>(null);
  const dlg = useRef<HTMLDialogElement>(null);
  const cur = useRef<Ask | null>(null);
  const since = useRef(0);
  const call = useRef(false);
  const stopped = useRef(false);
  const onPage = /\/ask\/?$/.test(usePathname());
  const load = useCallback(async () => {
    if (stopped.current) return;
    const r = await fetch('/api/staff/ask', { cache: 'no-store' }).catch(() => null);
    if (r?.status === 401 || r?.status === 403) { stopped.current = true; return; }
    if (!r?.ok) return;   // busy or offline: the next look reads it
    const { questions } = (await r.json()) as { questions: Ask[] };
    const at = Date.now(); const was = cur.current;
    const said = was ? askOutcome(questions, was.id, at) : null;
    if (was && said) {
      const q = questions.find((x) => x.id === was.id);
      const keep = typed(dlg.current) && !q?.off_until;
      // nothing follows on the screen: the line shows on the page below
      const more = keep || askView(questions, at, { busy: false, aside: [], onPage: false }).mode !== 'none';
      if (keep) setLate(was);
      setNote(more ? said : null);
      if (!more) showPill({ message: said, tone: 'ok', ms: 5000 });
      cur.current = null;
    }
    setNow(at); setBusy(busyNow(dlg.current)); setList(questions);
  }, []);
  const live = useCallback(() => { void load(); if (onPage && !busyNow(null)) router.refresh(); }, [load, onPage, router]);
  useLive(quiet || !topic ? [] : [topic], live);
  useEffect(() => {
    if (quiet) return;
    const first = setTimeout(() => void load(), 0);
    const due = poller(EVERY_MS);
    const t = setInterval(() => { if (due()) void load(); }, EVERY_MS);
    // an answer or a refusal of the buttons (Act): read again
    const again = () => { if (cur.current) void load(); };
    const sent = () => { setLate(null); again(); };   // what was typed here went through
    window.addEventListener('cc:progress', sent); window.addEventListener('cc:error', again);
    return () => { clearTimeout(first); clearInterval(t); window.removeEventListener('cc:progress', sent); window.removeEventListener('cc:error', again); };
  }, [load, quiet]);
  const any = list.length > 0;
  useEffect(() => {
    if (!any) return;
    const look = () => {
      const c = onCall();
      if (c && !call.current) setWant(null);   // a new call: the page steps back to one line
      call.current = c;
      setBusy(busyNow(dlg.current)); setNow(Date.now());
    };
    look();
    const t = setInterval(look, LOOK_MS);
    return () => clearInterval(t);
  }, [any]);

  const view = askView(list, now, { busy: busy === 'hold' ? busy : busy && !list.some((x) => x.id === want), aside, onPage, shown: shown?.id });
  const q = late ?? view.q;
  const mode = late ? (busy && want !== late.id ? 'bar' : 'full') : view.mode;
  useEffect(() => {
    const d = dlg.current;
    if (!late) cur.current = q;
    if (!d) return;
    if (mode === 'full' && !d.open) {
      const inner = [...d.querySelectorAll<HTMLDialogElement>('dialog[open]')];   // the answer being typed comes back on top
      for (const x of inner) x.close();
      d.showModal();
      for (const x of inner) x.showModal();
    }
    if (mode !== 'full' && d.open) d.close();
  }, [mode, q, late]);
  useEffect(() => {
    if (mode !== 'full') return;
    since.current = Date.now();
    // the keyboard starts on the title, never on an answer: a key meant for the page below answers nothing
    if (!dlg.current?.querySelector('dialog[open]')) dlg.current?.querySelector<HTMLElement>('#ask-t')?.focus();
  }, [mode, q?.id]);
  if (q && mode === 'full' && shown?.id !== q.id) setShown(q);
  if (quiet) return null;
  const putAside = (id: string) => { setWant(null); setNote(null); setAside((a) => (a.includes(id) ? a : [...a, id])); };
  return (
    <>
      <dialog ref={dlg} className="ask-full" aria-labelledby="ask-t" data-testid="ask-full"
        onCancel={(e) => { if (e.target === e.currentTarget) { e.preventDefault(); if (late) setLate(null); else if (q) putAside(q.id); } }}
        onClose={(e) => { if (e.target === e.currentTarget && mode === 'full' && q && !late) putAside(q.id); }}
        onClickCapture={(e) => { if (Date.now() - since.current < GUARD_MS) { e.preventDefault(); e.stopPropagation(); } }}>
        {/* an iPhone has no Esc and no back: the question steps down to one line on the page below */}
        {q && <button type="button" className="btn btn--ghost btn--sm ask-full__x" onClick={() => { if (late) { setLate(null); setNote(null); } else putAside(q.id); }} data-testid="ask-close">Close</button>}
        {q && <div className="ask-full__in">
          {note && <p className="ask__note" role="status" data-testid="ask-note">{note}</p>}
          {!late && view.more > 0 && <p className="small muted">{view.more} more after this one</p>}
          <AskCard key={q.id} q={q} refresh={[]} titleId="ask-t" onRecord={() => putAside(q.id)} />
        </div>}
      </dialog>
      {mode === 'bar' && q && (
        <div className="ask-bar" role="status" data-testid="ask-bar"><span><b>{q.agent_name || q.agent || 'An agent'} needs your answer:</b> {q.title}</span>
          <button type="button" className="btn btn--primary btn--sm" onClick={() => { setAside((a) => a.filter((x) => x !== q.id)); setWant(q.id); }} data-testid="ask-bar-open">Answer</button></div>)}
    </>
  );
}
