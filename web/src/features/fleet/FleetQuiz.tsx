'use client';
import { useEffect, useId, useRef, useState } from 'react';
import { EMPTY, type Quiz } from './quiz';

// "Not sure which car?" (owner request, Dec 9 2026): six short questions, then the fleet shows the cars that fit,
// best match first. Plain code (quiz.ts), no model. A native modal dialog, a sheet on phones.
type Opt<T extends string | number> = [T, string];
const Q: { key: keyof Quiz; label: string; opts: Opt<string | number>[] }[] = [
  { key: 'budget', label: 'What is your budget a day?', opts: [[50, 'Up to $50'], [75, 'Up to $75'], [100, 'Up to $100'], [150, 'Up to $150'], [0, 'No limit']] },
  { key: 'age', label: 'How old is the driver?', opts: [['u21', '18 to 20'], ['u25', '21 to 24'], ['25', '25 or older']] },
  { key: 'seats', label: 'How many seats do you need?', opts: [['any', 'Up to 4'], ['5', '5 or more'], ['7', '6 or more']] },
  { key: 'fuel', label: 'Which fuel?', opts: [['any', 'No preference'], ['efficient', 'Fuel efficient (hybrid or electric)'], ['electric', 'Electric only'], ['gas', 'Gas only']] },
  { key: 'trans', label: 'Which gearbox?', opts: [['any', 'No preference'], ['Automatic', 'Automatic'], ['Manual', 'Manual']] },
  { key: 'use', label: 'What is the trip?', opts: [['any', 'Anything'], ['city', 'City driving'], ['highway', 'Long drives'], ['family', 'Family or group'], ['cargo', 'Moving or lots of bags'], ['treat', 'A special treat']] }
];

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
        <div className="modal__head"><h2 className="d3" id={`${id}-t`}>Which car should I rent?</h2><button type="button" className="modal__close" aria-label="Close" onClick={onClose}>×</button></div>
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
        <div className="modal__foot"><button type="button" className="btn btn--quiet" onClick={() => setA(EMPTY)}>Reset</button><button type="submit" className="btn btn--primary" data-testid="fleet-quiz-go">Show my cars</button></div>
      </form>
    </dialog>
  );
}
