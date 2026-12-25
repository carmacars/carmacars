/* eslint-disable @next/next/no-img-element -- private signed photos, not optimised */
'use client';
import { isNetworkError, LOST_CONNECTION } from '@/lib/client-error/network';
import { useId, useState } from 'react';
import { useRouter } from 'next/navigation';
import { toStandardImage } from '@/features/uploads/standard-image';
import { PHOTO_ACCEPT } from '@/features/uploads/formats';
import { attachBookingFile, bookingFileTargets, removeBookingFile, type FileTargets } from '@/server/actions/booking-files';
import { FILE_KINDS, type BookingFileRow } from './types';
import './booking-files.css';

// REQ-987 (Mahad edit 17): the files on a booking, one component for the renter's page and the Admin and staff pages.
// Add: pick what it is, one or many photos or PDFs at once (camera or library), an amount and a note. The gallery shows the
// check-in and check-out photos under their stage next to what was added. Staff can tie a file to a toll, claim or cost line.
const money = (c: number) => `$${(c / 100).toFixed(2)}`;
const day = (s: string) => new Date(s).toLocaleString('en-CA', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'America/Toronto' });
const ATTACH: Record<string, string> = { toll_tickets: 'Toll', claims: 'Claim', expense_entries: 'Cost line' };

export function BookingFiles({ booking, files, staff }: { booking: string; files: BookingFileRow[]; staff: boolean }) {
  const id = useId();
  const router = useRouter();
  const [kind, setKind] = useState(FILE_KINDS[0]!.kind);
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [targets, setTargets] = useState<FileTargets | null>(null);
  const money_ = FILE_KINDS.find((k) => k.kind === kind)?.money ?? false;

  const send = async (list: FileList | null) => {
    if (!list || list.length === 0) return;
    const picked = Array.from(list);
    setError('');
    const batch = crypto.randomUUID();
    let failed = '';
    for (let i = 0; i < picked.length; i += 1) {
      const f = picked[i]!;
      setBusy(`Uploading ${i + 1} of ${picked.length}`);
      try {
        const isPdf = f.type === 'application/pdf' || f.name.toLowerCase().endsWith('.pdf');
        const body: Blob = isPdf ? f : await toStandardImage(f);
        const fd = new FormData();
        fd.set('booking', booking); fd.set('kind', kind); fd.set('batch', batch); fd.set('note', note);
        if (money_ && amount.trim()) fd.set('amount', amount);
        fd.set('file', body, isPdf ? 'file.pdf' : 'file.jpg');
        const res = await fetch('/api/booking-files', { method: 'POST', body: fd });
        const j = (await res.json().catch(() => null)) as { ok: boolean; message?: string } | null;
        if (!res.ok || !j?.ok) { failed = j?.message ?? 'The upload did not finish. Try again.'; break; }
      } catch (e) { failed = isNetworkError(e) ? LOST_CONNECTION : e instanceof Error ? e.message : 'The upload did not finish. Try again.'; break; }
    }
    setBusy('');
    if (failed) setError(failed); else { setNote(''); setAmount(''); }
    router.refresh();
  };
  const remove = async (f: BookingFileRow) => {
    setError('');
    const r = await removeBookingFile(booking, f.id);
    if (!r.ok) setError(r.message); else router.refresh();
  };
  const loadTargets = async () => { if (!targets) { const r = await bookingFileTargets(booking); if (r.ok) setTargets(r.data); } };
  const attach = async (f: BookingFileRow, value: string) => {
    const [table, target] = value.split(':');
    if (!table || !target) return;
    const r = await attachBookingFile(booking, f.id, table, target);
    if (!r.ok) setError(r.message); else router.refresh();
  };

  const stages = Array.from(new Set(files.map((f) => f.stage)));
  return (
    <div className="bf stack" data-testid="booking-files">
      <form className="bf__add stack" onSubmit={(e) => e.preventDefault()}>
        <div className="field"><label className="label" htmlFor={`${id}-kind`}>What is it</label>
          <select className="select" id={`${id}-kind`} value={kind} onChange={(e) => setKind(e.target.value)} data-testid="bf-kind">
            {FILE_KINDS.map((k) => <option key={k.kind} value={k.kind}>{k.label}</option>)}
          </select></div>
        {money_ && <div className="field"><label className="label" htmlFor={`${id}-amt`}>Amount (optional)</label>
          <input className="input" id={`${id}-amt`} inputMode="decimal" placeholder="24.50" value={amount} onChange={(e) => setAmount(e.target.value)} data-testid="bf-amount" /></div>}
        <div className="field"><label className="label" htmlFor={`${id}-note`}>Note{kind === 'other' ? '' : ' (optional)'}</label>
          <input className="input" id={`${id}-note`} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} data-testid="bf-note" /></div>
        <div className="bf__buttons">
          <label className="btn btn--primary btn--sm" htmlFor={`${id}-cam`}>{busy || 'Take photos'}</label>
          <input id={`${id}-cam`} className="bf__file" type="file" accept="image/*" capture="environment" multiple disabled={!!busy} aria-label="Take photos" data-testid="bf-camera"
            onChange={(e) => { const l = e.target.files; void send(l).finally(() => { e.target.value = ''; }); }} />
          <label className="btn btn--quiet btn--sm" htmlFor={`${id}-lib`}>Choose photos or PDFs</label>
          <input id={`${id}-lib`} className="bf__file" type="file" accept={PHOTO_ACCEPT} multiple disabled={!!busy} aria-label="Choose photos or PDFs" data-testid="bf-library"
            onChange={(e) => { const l = e.target.files; void send(l).finally(() => { e.target.value = ''; }); }} />
        </div>
        <p className="hint small">Photos and PDFs up to 10 MB each. Pick many at once. Do not upload a credit card: we never ask for one here.</p>
        {error && <p className="alert alert--warn" role="alert"><span>{error}</span></p>}
      </form>
      {files.length === 0 && <p className="small muted" data-testid="bf-empty">Nothing added yet.</p>}
      {/* order: pickup, trip, return */ stages.map((st) => (
        <section key={st} className="stack" aria-label={st}>
          <h4 className="d5">{st}</h4>
          <ul className="bf__grid">
            {/* order: the photos in the order taken */ files.filter((f) => f.stage === st).map((f) => {
              const href = `/api/booking-files?booking=${booking}&source=${f.source}&id=${f.id}`;
              return (
                <li key={`${f.source}-${f.id}`} className="bf__item" data-testid="bf-item">
                  {f.mime_type === 'application/pdf'
                    ? <a className="bf__pdf" href={href} target="_blank" rel="noreferrer">PDF</a>
                    : <a href={href} target="_blank" rel="noreferrer"><img className="bf__img" src={href} alt={f.label} loading="lazy" /></a>}
                  <div className="bf__meta small">
                    <b>{f.label}</b>{f.amount_cents != null ? ` ${money(f.amount_cents)}` : ''}
                    <span className="muted"> {day(f.created_at)}{f.uploaded_by_name ? `, ${f.uploaded_by_name}` : ''}</span>
                    {f.note && <span> {f.note}</span>}
                    {f.attached_table && <span className="badge badge--outline">{ATTACH[f.attached_table] ?? 'Attached'}</span>}
                  </div>
                  <div className="bf__row">
                    {staff && f.source === 'upload' && !f.attached_table && (
                      <select className="select" aria-label="Attach to" onFocus={loadTargets} onChange={(e) => void attach(f, e.target.value)} defaultValue="">
                        <option value="">Attach to...</option>
                        {targets && (Object.keys(ATTACH) as Array<keyof FileTargets>).flatMap((t) => targets[t].map((x) => <option key={x.id} value={`${t}:${x.id}`}>{ATTACH[t]}: {x.label}</option>))}
                      </select>)}
                    {f.can_delete && <button className="btn btn--ghost btn--sm" type="button" onClick={() => void remove(f)}>Remove</button>}
                  </div>
                </li>);
            })}
          </ul>
        </section>
      ))}
    </div>
  );
}
