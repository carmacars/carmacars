'use client';
import { useEffect, useId, useMemo, useState } from 'react';
import { CarFilterFields } from './CarFilter';
import { loadIndex, type CarIndex } from './facts';
import { carChosen, filterCars, haystack, NO_CAR_CHOICE, type PickCar } from './model';

// REQ-1078: the one car picker for every staff screen. A search box (make, model, year, plate, car code, fleet number, owner),
// the car filter (REQ-1356: whose car, make, model, class) and the car list, which keeps the plain select so every form and test
// that reads it still works. The facts come from one read, kept for the page.
export function useCarIndex(read = true): CarIndex {
  const [m, setM] = useState<CarIndex>(new Map());
  useEffect(() => { if (!read) return; let on = true; void loadIndex().then((x) => { if (on) setM(x); }); return () => { on = false; }; }, [read]);
  return m;
}

export type CarPickerProps = {
  cars: readonly PickCar[]; value?: string; defaultValue?: string; onChange?: (id: string) => void; label?: string; id?: string; name?: string; testId?: string;
  /** the first, empty choice, e.g. "Choose the car" */ placeholder?: string; required?: boolean; disabled?: boolean; invalid?: boolean; describedBy?: string;
  /** a line of text for an option the label does not already carry (e.g. "Free") */ extra?: (c: PickCar) => string; compact?: boolean;
  /** outside the staff portals: the list as given, no read of the staff car index */ plain?: boolean;
};
export function CarPicker({ cars, value: valueProp, defaultValue = '', onChange, label = 'Car', id, name, testId, placeholder = 'Choose the car', required, disabled, invalid, describedBy, extra, compact, plain }: CarPickerProps) {
  const uid = useId(); const sid = id ?? `cp${uid}`;
  const index = useCarIndex(!plain);
  const [own, setOwn] = useState(defaultValue); const value = valueProp ?? own;
  const pick = (v: string) => { setOwn(v); onChange?.(v); };
  const [q, setQ] = useState(''); const [choice, setChoice] = useState(NO_CAR_CHOICE);
  const facts = useMemo(() => cars.map((c) => index.get(c.id)), [cars, index]);
  const shown = useMemo(() => filterCars(cars, index, q, choice, value), [cars, index, q, choice, value]);
  const narrowed = q.trim() !== '' || carChosen(choice);
  return (
    <div className="cpk" data-testid={testId ? `${testId}-picker` : undefined}>
      <label className="label" htmlFor={sid}>{label}</label>
      {cars.length > 6 && <div className="cpk__bar">
        <input className="input cpk__q" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search make, model, year, plate or car ID" aria-label={`Search ${label.toLowerCase()}`} autoComplete="off" disabled={disabled} data-testid={testId ? `${testId}-search` : 'car-search'} />
        <div className="carf"><CarFilterFields facts={facts} value={choice} onChange={setChoice} disabled={disabled} testId={testId ?? 'car'} /></div>
      </div>}
      <select className={`select${invalid ? ' is-invalid' : ''}`} id={sid} name={name} value={value} onChange={(e) => pick(e.target.value)} required={required} disabled={disabled} aria-invalid={invalid || undefined} aria-describedby={describedBy} data-testid={testId}>
        <option value="">{placeholder}</option>
        {shown.map((c) => <option key={c.id} value={c.id} data-find={haystack(c, index.get(c.id)).words}>{extra?.(c) ? `${extra(c)} · ` : ''}{c.label}</option>)}
      </select>
      {narrowed && !compact && <p className="hint" role="status" data-testid={testId ? `${testId}-count` : undefined}>{shown.filter((c) => c.id !== value || filterCars([c], index, q, choice).length > 0).length} of {cars.length} cars</p>}
    </div>
  );
}
