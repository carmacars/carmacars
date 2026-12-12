'use client';
import { useState } from 'react';

/** A select that can be searched (REQ-911, Dec 8: "when swapping cars or putting somebody into a car ... they should be able
 *  to filter through the cars or search for a car"). With more than `min` options a box above it filters them by the words
 *  typed (make, model, plate, any part); the chosen option always stays in the list. Every long list uses this one. */
export function FilterSelect({ id, value, onChange, options, none, min = 8, className = 'select', testId, required, describedBy, invalid }: {
  id: string; value: string; onChange: (v: string) => void; options: Array<[string, string]>; none?: string; min?: number; className?: string;
  testId?: string; required?: boolean; describedBy?: string; invalid?: boolean;
}) {
  const [q, setQ] = useState('');
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  const shown = words.length ? options.filter(([v, l]) => v === value || words.every((w) => l.toLowerCase().includes(w))) : options;
  return (
    <>
      {options.length > min && (
        <input type="search" className="input input--sm" aria-label="Search the list" placeholder="Type to search" value={q} autoComplete="off"
          onChange={(e) => setQ(e.target.value)} data-testid={testId ? `${testId}-search` : undefined} />
      )}
      <select className={className} id={id} value={value} onChange={(e) => onChange(e.target.value)} data-testid={testId} required={required} aria-describedby={describedBy} aria-invalid={invalid ? true : undefined}>
        {none !== undefined && <option value="">{none}</option>}
        {shown.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
      </select>
      {words.length > 0 && shown.length <= (value ? 1 : 0) && <p className="hint" role="status">Nothing matches &quot;{q}&quot;.</p>}
    </>
  );
}
