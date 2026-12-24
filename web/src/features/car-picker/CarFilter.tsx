'use client';
import { Suspense, useMemo } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useCarFacts } from './facts';
import { CAR_FILTER_ROWS, CAR_PARAMS, carChosen, carFacets, carPasses, NO_CAR_CHOICE, readCarChoice, withCarChoice, type CarChoice, type CarFacts } from './model';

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
  return { facts, value, keeps: (i: number) => !on || carPasses(facts![i], value) };
}

function Bar({ refs }: { refs: ReadonlyArray<string | null> }) {
  const { facts, value, keeps } = useCarFilter(refs);
  const path = usePathname();
  const router = useRouter();
  const sp = useSearchParams();
  const chosen = carChosen(value);
  if (!facts || (!chosen && (refs.length < CAR_FILTER_ROWS || new Set(facts.map((f) => f?.id).filter(Boolean)).size < 2)) || !facts.some(Boolean)) return null;
  const go = (c: CarChoice) => {
    const q = new URLSearchParams(sp.toString());
    for (const [k, name] of Object.entries(CAR_PARAMS)) { const v = c[k as keyof CarChoice]; if (v) q.set(name, v); else q.delete(name); }
    q.delete('page');
    router.replace(q.size ? `${path}?${q}` : path, { scroll: false });
  };
  const shown = refs.filter((_, i) => keeps(i)).length;
  return (
    <div className="carf" role="group" aria-label="Filter the cars" data-testid="car-filter">
      <CarFilterFields facts={facts} value={value} onChange={go} />
      {chosen && <span className="small muted" role="status" data-testid="car-filter-count">{shown} of {refs.length}</span>}
      {chosen && <button type="button" className="btn btn--ghost btn--sm" onClick={() => go(NO_CAR_CHOICE)} data-testid="car-filter-clear">Clear cars</button>}
    </div>
  );
}

/** The filter above a list; `refs` is the car of each row (carRefs of the rows). */
export function CarFilterBar({ refs }: { refs: ReadonlyArray<string | null> | null }) {
  return refs ? <Suspense fallback={null}><Bar refs={refs} /></Suspense> : null;
}
