'use client';
import { Suspense, useCallback, useMemo, useState } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useCarFacts } from './facts';
import { CAR_FILTER_ROWS, CAR_PARAMS, carChosen, carFacets, carPasses, carsOf, NO_CAR_CHOICE, readCarChoice, withCarChoice, type CarChoice, type CarFacts } from './model';

// REQ-1356: the one car filter of every staff list: whose car, make, model and class. Table and SortedList draw it by
// themselves above any list whose rows show a car; a client list uses useCarFilter. Admin and staff pages only: who owns a
// car is never offered to a renter, an owner, a partner or the public.
const STAFF = /^\/(admin|staff)(\/|$)/;
const FIELDS: ReadonlyArray<[keyof CarChoice, string, string]> = [['whose', 'Whose car', 'All cars'], ['make', 'Make', 'Any make'], ['model', 'Model', 'Any model'], ['cls', 'Class', 'Any class']];

/** The fields themselves. A field with nothing to choose between is left out. */
export function CarFilterFields({ facts, value, onChange, disabled, testId = 'car-filter' }: { facts: ReadonlyArray<CarFacts | undefined>; value: CarChoice; onChange: (c: CarChoice) => void; disabled?: boolean; testId?: string }) {
  const facets = useMemo(() => carFacets(facts, value), [facts, value]);
  return <>{FIELDS.filter(([k]) => facets[k].length > 1 || value[k]).map(([k, label, all]) => (
    <select key={k} className="select select--sm" aria-label={label} value={value[k]} disabled={disabled} onChange={(e) => onChange(withCarChoice(value, k, e.target.value))} data-testid={`${testId}-${k}`}>
      <option value="">{all}</option>{facets[k].map((o) => <option key={o.key} value={o.key}>{o.label}</option>)}
    </select>))}</>;
}

/** The choice in the address, and which rows it keeps. While the cars are being read, and for a list with no car, every row stays. */
export function useCarFilter(refs: ReadonlyArray<string | null> | null) {
  const staff = STAFF.test(usePathname() ?? '');
  const sp = useSearchParams();
  const facts = useCarFacts(staff ? refs : null);
  const value = useMemo(() => (staff ? readCarChoice((n) => sp.get(n)) : NO_CAR_CHOICE), [staff, sp]);
  const on = !!facts && facts.some(Boolean) && carChosen(value);
  const keeps = useCallback((i: number) => !on || carPasses(facts![i], value), [on, facts, value]);
  return { facts, value, keeps };
}

/** Takes the car choice out of the address (a screen with its own Clear button). */
export function clearCarFilter() {
  const q = new URLSearchParams(window.location.search);
  for (const n of Object.values(CAR_PARAMS)) q.delete(n);
  window.history.replaceState(null, '', q.size ? `${window.location.pathname}?${q}` : window.location.pathname);
}

function CarFilterControls({ refs, local }: { refs: ReadonlyArray<string | null>; local?: boolean }) {
  const { facts, value, keeps } = useCarFilter(refs);
  const path = usePathname();
  const router = useRouter();
  const sp = useSearchParams();
  const chosen = carChosen(value);
  // REQ-1429: on a phone the four fields are one "Cars: All cars" row, as in the app; a choice keeps them in sight
  const [open, setOpen] = useState(false);
  const cars = new Set((facts ?? []).flatMap((f) => carsOf(f).map((x) => x.id))).size;
  // REQ-1307: while the cars are read the fields stand there, closed: they pushed the list down under a finger
  if (!facts && STAFF.test(path ?? '') && refs.length >= CAR_FILTER_ROWS && refs.some((r) => r?.trim())) {
    return <div className="carf" aria-hidden="true"><button type="button" className="carf__toggle" disabled>Cars: All cars</button>{FIELDS.map(([k, , all]) => <select key={k} className="select select--sm" disabled><option>{all}</option></select>)}</div>;
  }
  // a list the filter left empty (read from the database for the chosen cars) still offers the way back
  if (chosen ? refs.length > 0 && !facts?.some(Boolean) : !cars || refs.length < CAR_FILTER_ROWS || cars < 2) return null;
  const go = (c: CarChoice) => {
    const q = new URLSearchParams(sp.toString());
    for (const [k, name] of Object.entries(CAR_PARAMS)) { const v = c[k as keyof CarChoice]; if (v) q.set(name, v); else q.delete(name); }
    q.delete('page');
    // the rows follow at once; the page is then read again, so its own links and searches carry the choice
    window.history.replaceState(null, '', q.size ? `${path}?${q}` : path);
    if (!local) router.refresh();
  };
  const shown = refs.filter((_, i) => keeps(i)).length;
  return (
    <div className={`carf${open || chosen ? ' is-open' : ''}`} role="group" aria-label="Filter the cars" data-testid="car-filter">
      {refs.length >= CAR_FILTER_ROWS && !chosen && <button type="button" className="carf__toggle" aria-expanded={open} onClick={() => setOpen(!open)} data-testid="car-filter-toggle">Cars: All cars</button>}
      {/* a short or empty list says how many it kept; the fields stand above the page's longer list */}
      {refs.length >= CAR_FILTER_ROWS && <CarFilterFields facts={facts ?? []} value={value} onChange={go} />}
      {chosen && refs.length > 0 && <span className="small muted" role="status" data-testid="car-filter-count">{shown} of {refs.length}</span>}
      {chosen && <button type="button" className="btn btn--ghost btn--sm" onClick={() => go(NO_CAR_CHOICE)} data-testid="car-filter-clear">Clear cars</button>}
    </div>
  );
}

/** The filter above a list; `refs` is the car of each row (carRefs of the rows). `local`: a screen that keeps its own data (the
 *  calendar), which is not read again. */
export function CarFilterBar({ refs, local }: { refs: ReadonlyArray<string | null> | null; local?: boolean }) {
  return refs ? <Suspense fallback={null}><CarFilterControls refs={refs} local={local} /></Suspense> : null;
}
