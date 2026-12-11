'use client';
import { useEffect, useId, useRef, useState } from 'react';
import { EMPTY, type Quiz } from './quiz';
import { QUIZ, QUIZ_QUESTIONS as Q } from './quiz-words';

// "Not sure which car?" (owner request, Dec 9 2026): six short questions, then the fleet shows the cars that fit,
// best match first. Plain code (quiz.ts), no model. A native modal dialog, a sheet on phones.

export function FleetQuiz({ open, initial, onClose, onApply }: { open: boolean; initial: Quiz | null; onClose: () => void; onApply: (a: Quiz) => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  const [a, setA] = useState<Quiz>(initial ?? EMPTY);
  useEffect(() => {
    const d = ref.current; if (!d) return;
    if (open && !d.open) { setA(initial ?? EMPTY); d.showModal(); } else if (!open && d.open) d.close();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);
  return (
    <dialog ref={ref} className="modal modal--sheet fleet-quiz" aria-labelledby={`${id}-t`} onClose={onClose} data-testid="fleet-quiz">
      <form method="dialog" onSubmit={(e) => { e.preventDefault(); onApply(a); }}>
        <div className="modal__head"><h2 className="d3" id={`${id}-t`}>{QUIZ.title}</h2><button type="button" className="modal__close" aria-label={QUIZ.close} onClick={onClose}>×</button></div>
        <div className="modal__body stack">
          {Q.map((q) => (
            <fieldset className="filters__group" key={q.key}><legend>{q.label}</legend>
              <div className="seg seg--wrap">{q.opts.map(([v, l]) => (
                <label key={String(v)}><input type="radio" name={`${id}-${q.key}`} value={String(v)} checked={String(a[q.key]) === String(v)}
                  onChange={() => setA({ ...a, [q.key]: v } as Quiz)} />{l}</label>
              ))}</div>
            </fieldset>
          ))}
        </div>
        <div className="modal__foot"><button type="button" className="btn btn--quiet" onClick={() => setA(EMPTY)}>{QUIZ.reset}</button><button type="submit" className="btn btn--primary" data-testid="fleet-quiz-go">{QUIZ.go}</button></div>
      </form>
    </dialog>
  );
}
