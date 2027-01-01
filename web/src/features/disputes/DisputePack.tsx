'use client';
import { stop } from '@/lib/clock';
import { useId, useRef, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { when } from '@/features/agreement/model';
import { DateInput } from '@/components/DateInput';
import { WhyDisabled } from '@/components/WhyDisabled';
import { disputePackAddId, disputePackMarkSubmitted, disputePackPrepare, disputePackSubmitAirwallex } from '@/server/actions/agreements';

// 5350 (REQ-037): the dispute pack with its deadline, what it holds (the renter's licence and selfie, other people's IDs,
// the signed agreement), another person's ID added in one step, and Mark submitted once the owner submitted it in the
// Airwallex dashboard. The database checks who may do each.
export interface DisputePackView {
  booking_id: string; booking_number: string; is_admin: boolean;
  pack: { id: string; status: string; due_at: string | null; built_at: string | null; submitted_at: string | null; document_id: string | null; error: string | null } | null;
  other_ids: Array<{ id: string; whose: string; added_at: string; kind: 'added' | 'driver' }>;
  checklist: Array<{ key: string; label: string; done: boolean }>;
}

export function DisputePack({ v, refresh, docBase }: { v: DisputePackView; refresh: string[]; docBase: string }) {
  const router = useRouter();
  const ids = useId();
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, run] = useTransition();
  const [due, setDue] = useState(v.pack?.due_at ? v.pack.due_at.slice(0, 10) : '');
  const [whose, setWhose] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const done = (r: { ok: true } | { ok: false; message: string }, ok: string) => { setMsg(r.ok ? { ok: true, text: ok } : { ok: false, text: r.message }); if (r.ok) router.refresh(); };
  const prepare = () => run(async () => done(await disputePackPrepare(v.booking_id, `${due} 23:59 America/Toronto`, refresh), 'Prepared. The pack builds in a minute; the Admins have the To do to submit it.'));
  const addId = () => run(async () => {
    const f = new FormData(); f.set('booking', v.booking_id); f.set('whose', whose); if (file) f.set('file', file); f.set('refresh', refresh.join('|'));
    const r = await disputePackAddId(f);
    done(r, 'Added. The pack is built again with it.');
    if (r.ok) { setWhose(''); setFile(null); if (fileRef.current) fileRef.current.value = ''; }
  });
  const toAirwallex = () => run(async () => { const r = await disputePackSubmitAirwallex(v.booking_id, refresh); done(r, r.ok ? `Sent to Airwallex with ${r.data.files} photos and IDs, and marked submitted.` : ''); });
  const submitted = () => run(async () => done(await disputePackMarkSubmitted(v.booking_id, refresh), 'Marked submitted.'));
  const p = v.pack;
  return (
    <section className="stack" aria-labelledby={`${ids}-h`} data-testid="dispute-pack-panel">
      <h3 className="d4" id={`${ids}-h`}>Dispute evidence pack</h3>
      {p ? <p className="small" data-testid="dispute-pack-due">{p.status === 'submitted' ? `Submitted ${stop(when(p.submitted_at))}` : p.due_at ? <>Due <b>{stop(when(p.due_at))}</b> {p.document_id ? 'Send it to Airwallex, or download it and send it where it goes, then mark it submitted.' : 'It is being built.'}</> : 'No deadline set yet.'}
        {docBase && p.document_id && <> <a className="link" href={`${docBase}/${p.document_id}`} target="_blank" rel="noreferrer" data-testid="dispute-pack-download">Download the pack</a></>}</p>
        : <p className="small muted">No pack yet. Set the deadline to prepare it.</p>}
      <ul className="stack" style={{ listStyle: 'none', padding: 0 }} data-testid="dispute-pack-checklist">
        {v.checklist.map((c) => <li key={c.key} className="small" data-done={c.done} data-testid={`dispute-check-${c.key}`}><span aria-hidden="true">{c.done ? '✓' : '•'}</span> {c.label}{c.done ? '' : ': missing'}</li>)}
      </ul>
      {v.other_ids.length > 0 && <p className="small" data-testid="dispute-other-ids">Other IDs: {v.other_ids.map((o) => o.whose).join(', ')}.</p>}
      {p?.status !== 'submitted' && <>
        <div className="row" style={{ flexWrap: 'wrap', gap: 'var(--s-2)', alignItems: 'flex-end' }}>
          <div className="field"><label className="label" htmlFor={`${ids}-due`}>Evidence deadline</label>
            <DateInput className="input" id={`${ids}-due`} type="date" value={due} onChange={(e) => setDue(e.target.value)} data-testid="dispute-pack-due-input" /></div>
          <button className="btn btn--primary btn--sm" type="button" disabled={pending || !due} aria-describedby={!due ? `${ids}-why` : undefined} onClick={prepare} data-testid="dispute-pack-prepare">{p ? 'Save the deadline' : 'Prepare the pack'}</button>
          <WhyDisabled id={`${ids}-why`} why={!due && 'Choose the evidence deadline first.'} />
        </div>
        <div className="row" style={{ flexWrap: 'wrap', gap: 'var(--s-2)', alignItems: 'flex-end' }}>
          <div className="field"><label className="label" htmlFor={`${ids}-who`}>Whose ID</label>
            <input className="input" id={`${ids}-who`} value={whose} onChange={(e) => setWhose(e.target.value)} placeholder="Partner: full name" data-testid="dispute-id-whose" /></div>
          <div className="field"><label className="label" htmlFor={`${ids}-file`}>Photo of the ID</label>
            <input ref={fileRef} className="input" id={`${ids}-file`} type="file" accept="image/jpeg,image/png" onChange={(e) => setFile(e.target.files?.[0] ?? null)} data-testid="dispute-id-file" /></div>
          <button className="btn btn--ghost btn--sm" type="button" disabled={pending || whose.trim().length < 2 || !file} title={whose.trim().length < 2 ? 'Say whose ID it is first' : !file ? 'Choose the photo of the ID first' : undefined} onClick={addId} data-testid="dispute-id-add">Add the ID</button>
        </div>
        {v.is_admin && p?.document_id && <button className="btn btn--primary btn--sm" type="button" disabled={pending} title={pending ? 'Sending' : undefined} onClick={toAirwallex} data-testid="dispute-pack-airwallex">Send to Airwallex</button>}
        {v.is_admin && p?.document_id && <button className="btn btn--ghost btn--sm" type="button" disabled={pending} title={pending ? 'Saving' : undefined} onClick={submitted} data-testid="dispute-pack-mark-submitted">Mark submitted</button>}
      </>}
      {msg && <p className={`alert ${msg.ok ? 'alert--ok' : 'alert--error'}`} role={msg.ok ? 'status' : 'alert'}><span>{msg.text}</span></p>}
    </section>
  );
}
