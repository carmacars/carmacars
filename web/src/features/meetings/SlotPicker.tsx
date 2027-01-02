'use client';
import { useMemo, useState } from 'react';
import { groupSlots } from './model';

// Meetings (REQ-787): the free times, a day at a time, for the staff form and the owner lead's page.
export function SlotPicker({ slots, value, onPick, testId, none = 'No available time in the next days. Try a shorter meeting or fewer people.' }: { slots: string[]; value: string; onPick: (iso: string) => void; testId: string; none?: string }) {
  const days = useMemo(() => groupSlots(slots), [slots]);
  const [day, setDay] = useState(0);
  if (!days.length) return <p className="small" data-testid={`${testId}-none`}>{none}</p>;
  const d = days[Math.min(day, days.length - 1)]!;
  return (
    <div className="stack" style={{ gap: 'var(--s-2)' }} data-testid={testId}>
      <label className="field small">Day
        <select className="select" value={Math.min(day, days.length - 1)} onChange={(e) => setDay(Number(e.target.value))} data-testid={`${testId}-day`}>
          {days.map((g, i) => <option key={g.key} value={i}>{g.label} ({g.times.length} open)</option>)}
        </select>
      </label>
      <div className="row" style={{ flexWrap: 'wrap', gap: 'var(--s-2)' }}>
        {d.times.map((t) => (
          <button key={t.iso} type="button" className={`btn btn--sm ${value === t.iso ? 'btn--primary' : 'btn--ghost'}`} aria-pressed={value === t.iso} onClick={() => onPick(t.iso)}>{t.label}</button>
        ))}
      </div>
    </div>
  );
}
