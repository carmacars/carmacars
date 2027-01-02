'use client';
import './ask.css';
import { useCallback, useEffect, useRef, useState } from 'react';
import { usePathname } from 'next/navigation';
import { poller } from '@/lib/poll/poll';
import { useLive } from '@/features/live/realtime/useLive';
import { voiceState } from '@/features/phone/voice';
import { adminToast } from '@/features/admin/shell/toast';
import { AskCard } from './AskCard';
import { askView, type Ask } from './model';

// REQ-1560: a question an agent asks a person opens over the whole screen, on every page of the Admin and staff portals. Every
// question also makes an alert (8011), so the person's own live topic says at once that one came, was answered or ended; the
// minute's read brings back what was put off. Drawn as a modal <dialog>: the page below keeps everything typed in it.
const EVERY_MS = 60_000;
const LOOK_MS = 1500;
/** Something typed but not sent, a window of the page that is open, or a call: the question waits in one line. */
function busyNow(self: HTMLDialogElement | null): boolean {
  if (voiceState().phase !== 'idle') return true;
  if ([...document.querySelectorAll('dialog[open]')].some((d) => d !== self && !self?.contains(d))) return true;
  const a = document.activeElement;
  if (!a || self?.contains(a)) return false;
  return a instanceof HTMLTextAreaElement || a instanceof HTMLSelectElement || (a instanceof HTMLElement && a.isContentEditable)
    || (a instanceof HTMLInputElement && !['button', 'submit', 'checkbox', 'radio'].includes(a.type));
}

export function AskScreen({ base, quiet = false, topic }: { base: '/admin' | '/staff'; quiet?: boolean; topic?: string | null }) {
  const [list, setList] = useState<Ask[]>([]);
  const [now, setNow] = useState(0);
  const [busy, setBusy] = useState(false);
  const [aside, setAside] = useState<string | null>(null);
  const [want, setWant] = useState<string | null>(null);   // "Answer" pressed on the line: it opens during a call too
  const dlg = useRef<HTMLDialogElement>(null);
  const shown = useRef<string | null>(null);
  const acted = useRef(false);
  const stopped = useRef(false);
  const onPage = /\/ask\/?$/.test(usePathname());
  const load = useCallback(async () => {
    if (stopped.current) return;
    const r = await fetch('/api/staff/ask', { cache: 'no-store' }).catch(() => null);
    if (r?.status === 401 || r?.status === 403) { stopped.current = true; return; }
    if (!r?.ok) return;   // busy or offline: the next look reads it
    const { questions } = (await r.json()) as { questions: Ask[] };
    // the one on screen was settled by somebody else: say so as it closes
    if (shown.current && !acted.current && !questions.some((q) => q.id === shown.current)) adminToast('Somebody else answered it.');
    acted.current = false;
    setNow(Date.now()); setList(questions);
  }, []);
  useLive(quiet || !topic ? [] : [topic], useCallback(() => { void load(); }, [load]));
  useEffect(() => {
    if (quiet) return;
    const first = setTimeout(() => void load(), 0);
    const due = poller(EVERY_MS);
    const t = setInterval(() => { if (due()) void load(); }, EVERY_MS);
    // an answer or a refusal of the buttons (Act): read again
    const ok = () => { if (shown.current) { acted.current = true; void load(); } };
    const no = () => { if (shown.current) void load(); };
    window.addEventListener('cc:progress', ok); window.addEventListener('cc:error', no);
    return () => { clearTimeout(first); clearInterval(t); window.removeEventListener('cc:progress', ok); window.removeEventListener('cc:error', no); };
  }, [load, quiet]);
  const any = list.length > 0;
  useEffect(() => {
    if (!any) return;
    const look = () => { setBusy(busyNow(dlg.current)); setNow(Date.now()); };
    look();
    const t = setInterval(look, LOOK_MS);
    return () => clearInterval(t);
  }, [any]);

  const { mode, q, more } = askView(list, now, { busy: busy && !list.some((x) => x.id === want), aside, onPage });
  useEffect(() => {
    const d = dlg.current;
    shown.current = mode === 'full' ? q?.id ?? null : null;
    if (!d) return;
    // the keyboard starts on the title, never on an answer: a key meant for the page below answers nothing
    if (mode === 'full') { if (!d.open) d.showModal(); d.querySelector<HTMLElement>('#ask-t')?.focus(); }
    if (mode !== 'full' && d.open) d.close();
  }, [mode, q?.id]);
  if (quiet) return null;
  return (
    <>
      <dialog ref={dlg} className="ask-full" aria-labelledby="ask-t" onCancel={(e) => { if (e.target === e.currentTarget) { e.preventDefault(); setWant(null); if (q) setAside(q.id); } }} data-testid="ask-full">
        {mode === 'full' && q && <div className="ask-full__in">{more > 0 && <p className="small muted">{more} more after this one</p>}<AskCard key={q.id} q={q} base={base} refresh={[]} titleId="ask-t" onRecord={() => { setWant(null); setAside(q.id); }} /></div>}
      </dialog>
      {mode === 'bar' && q && (
        <div className="ask-bar" role="status" data-testid="ask-bar"><span><b>{q.agent_name || q.agent || 'An agent'} needs your answer:</b> {q.title}</span>
          <button type="button" className="btn btn--primary btn--sm" onClick={() => { setAside(null); setWant(q.id); }} data-testid="ask-bar-open">Answer</button></div>)}
    </>
  );
}
