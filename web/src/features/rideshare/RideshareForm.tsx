'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { useAct } from '@/features/portal/useAct';
import { requestRideshareDocs } from '@/server/actions/renter-extras';
import { RIDESHARE_MADE_NOTE, RIDESHARE_PLATFORMS, RIDESHARE_WAIT_NOTE, rideshareProblem, type RidesharePlatform } from './model';

// r35a (1303): the renter picks the platforms; the letters are made at once; the insurance slip and safety certificate are made by our team (REQ-1024).
export function RideshareForm({ number }: { number: string }) {
  const [picked, setPicked] = useState<RidesharePlatform[]>([]);
  const [other, setOther] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  const a = useAct();
  const router = useRouter();
  const toggle = (k: RidesharePlatform) => setPicked((p) => (p.includes(k) ? p.filter((x) => x !== k) : [...p, k]));
  return (
    <form className="stack" data-testid="rideshare-form" onSubmit={(e) => {
      e.preventDefault(); if (a.pending) return;
      const p = rideshareProblem(picked, other); setProblem(p); if (p) return;
      a.run(() => requestRideshareDocs(number, picked, other), (r) => { if (r.ok) router.refresh(); });
    }}>
      <fieldset className="field" style={{ border: 0, padding: 0, margin: 0 }}><legend className="label">Which platforms?</legend>
        <div className="row" style={{ gap: 'var(--s-3)', flexWrap: 'wrap' }}>
          {RIDESHARE_PLATFORMS.map(([k, l]) => <label key={k} className="check" htmlFor={`rs-${k}`}><input id={`rs-${k}`} type="checkbox" checked={picked.includes(k)} onChange={() => toggle(k)} data-testid={`rideshare-${k}`} /> <span>{l}</span></label>)}
        </div></fieldset>
      {picked.includes('other') && <div className="field"><label className="label" htmlFor="rs-other">The other platform</label><input className="input" id="rs-other" maxLength={80} value={other} onChange={(e) => setOther(e.target.value)} data-testid="rideshare-other-name" /></div>}
      {(problem || (a.res && !a.res.ok)) && <p className="alert alert--warn" role="alert"><span>{problem ?? (a.res && !a.res.ok ? a.res.message : '')}</span></p>}
      {a.res?.ok && <p className="alert alert--ok" role="status" data-testid="rideshare-made"><span>{RIDESHARE_MADE_NOTE}</span></p>}
      <p className="small muted" data-testid="rideshare-wait">{RIDESHARE_WAIT_NOTE}</p>
      <p><button className="btn btn--primary btn--sm" type="submit" disabled={a.pending} data-testid="rideshare-make">{a.pending ? 'Sending' : 'Request my documents'}</button></p>
    </form>
  );
}
