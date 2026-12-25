'use client';
import { useState, useTransition } from 'react';
import { checkNewDamage, moveHandoverPhoto } from '@/server/actions/handover-compare';
import { angleLabel } from './angles';
import { SORT_ANGLES, compareRows, missingLine } from './compare';

// REQ-1371: check-in beside check-out for each angle, for Fleet and Admin. A photo filed wrong is moved with its own list;
// "Look for new damage" only suggests: a person looks and decides, nothing is recorded or charged by it.
export interface ComparePhoto { path: string; src: string | null; angle?: string | null; shot: string }

export function HandoverCompare({ number, before, after, refresh }: { number: string; before: ComparePhoto[]; after: ComparePhoto[]; refresh: string }) {
  const rows = compareRows(before, after);
  const [found, setFound] = useState<Record<string, string>>({});
  const [pending, start] = useTransition();
  const [refused, setRefused] = useState(false);
  const look = (angle: string, a: string, b: string) => start(async () => {
    const r = await checkNewDamage(number, a, b);
    setFound((f) => ({ ...f, [angle]: !r.ok ? 'Could not check. Compare by eye.' : r.found.length ? `Possible new damage, look closely: ${r.found.join('; ')}.` : 'Nothing new seen. Compare by eye too.' }));
  });
  const missing = [['check-in', missingLine(before)], ['check-out', missingLine(after)]].filter((x) => x[1]);
  if (!rows.length) return null;
  const side = (list: ComparePhoto[], label: string) => (
    <div className="hr-cmp__side">
      <span className="xs muted">{label}</span>
      {list.length === 0 && <span className="small muted">No photo</span>}
      {list.map((p) => (
        <figure key={p.path}>
          {/* eslint-disable-next-line @next/next/no-img-element -- signed private photo */}
          {p.src && <a href={p.src} target="_blank" rel="noreferrer"><img src={p.src} alt={`${label}, ${angleLabel(p.angle)}`} loading="lazy" decoding="async" width={320} height={213} /></a>}
          <select className="select" aria-label="Angle of this photo" value="" disabled={pending} onChange={(e) => { const to = e.target.value; if (to) start(async () => { const r = await moveHandoverPhoto(number, p.path, to, refresh); setRefused(!r.ok); }); }}>
            <option value="">Move</option>{SORT_ANGLES.map((a) => <option key={a} value={a}>{a === 'other' ? 'Other' : angleLabel(a)}</option>)}</select>
        </figure>))}
    </div>);
  return (
    <section className="pt-card" aria-labelledby="hr-cmp" data-testid="report-compare">
      <h2 className="d4" id="hr-cmp">Compare by angle</h2>
      {refused && <p className="alert alert--warn" role="alert"><span>Not moved: your role cannot change this report.</span></p>}
      {missing.map(([k, v]) => <p key={k} className="small" data-testid="compare-missing">{k === 'check-in' ? 'Check-in' : 'Check-out'}: {v}</p>)}
      {rows.map((r) => (
        <div key={r.angle} className="hr-cmp" data-testid={`compare-${r.angle}`}>
          <h3 className="pt-kicker">{r.label}</h3>
          <div className="hr-cmp__pair">{side(r.before, 'Check-in')}{side(r.after, 'Check-out')}</div>
          {r.angle !== 'other' && r.before[0] && r.after[0] && <button type="button" className="btn btn--ghost btn--sm" disabled={pending} onClick={() => look(r.angle, r.before[0]!.path, r.after[0]!.path)}>Look for new damage</button>}
          {found[r.angle] && <p className="small" role="status">{found[r.angle]}</p>}
        </div>))}
    </section>
  );
}
