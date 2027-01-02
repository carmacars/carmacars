/* eslint-disable @next/next/no-img-element -- private signed photos, not optimised */
'use client';
import { dateClockTo } from '@/lib/clock';
import { useId, useState } from 'react';
import { useRouter } from 'next/navigation';
import { outbox, sendPhotos, useOutbox } from '@/features/uploads/outbox';
import { PHOTO_ACCEPT } from '@/features/uploads/formats';
import { attachBookingFile, bookingFileTargets, removeBookingFile, type FileTargets } from '@/server/actions/booking-files';
import { FILE_KINDS, type BookingFileRow } from './types';
import './booking-files.css';

// REQ-987 (the co-owner edit 17): the files on a booking, one component for the renter's page and the Admin and staff pages.
// Add: pick what it is, one or many photos or PDFs at once (camera or library), an amount and a note. The gallery shows the
// check-in and check-out photos under their stage next to what was added. Staff can tie a file to a toll, claim or cost line.
const money = (c: number) => `$${(c / 100).toFixed(2)}`;
const day = (s: string) => dateClockTo(s);
const ATTACH: Record<string, string> = { toll_tickets: 'Toll', claims: 'Claim', expense_entries: 'Cost line' };

export function BookingFiles({ booking, files, staff }: { booking: string; files: BookingFileRow[]; staff: boolean }) {
  const id = useId();
  const router = useRouter();
  const [kind, setKind] = useState(FILE_KINDS[0]!.kind);
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  // REQ-1370: many at once, sent in the background (features/uploads); the page is read again as they arrive
  const box = useOutbox();
  const group = `booking-files:${booking}`;
  const jobs = box.group(group);
  const sending = jobs.filter((j) => j.state !== 'done' && !(j.state === 'failed' && !j.retry)).length;
  const refused = jobs.find((j) => j.state === 'failed' && !j.retry);
  const [error, setError] = useState('');
  const [targets, setTargets] = useState<FileTargets | null>(null);
  const money_ = FILE_KINDS.find((k) => k.kind === kind)?.money ?? false;

  const send = (list: FileList | null) => {
    if (!list || list.length === 0) return;
    setError('');
    sendPhotos(group, Array.from(list), '/api/booking-files', { booking, kind, batch: crypto.randomUUID(), note, ...(money_ && amount.trim() ? { amount } : {}), keepPdf: '1' });
    void outbox.finishWhenSent({ group, kind: 'sent', args: null, label: 'Booking files', href: window.location.pathname + window.location.search });
    setNote(''); setAmount('');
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
          <label className="btn btn--primary btn--sm" htmlFor={`${id}-cam`}>Take photos</label>
          <input id={`${id}-cam`} className="bf__file" type="file" accept="image/*" capture="environment" multiple aria-label="Take photos" data-testid="bf-camera"
            onChange={(e) => { send(e.target.files); e.target.value = ''; }} />
          <label className="btn btn--quiet btn--sm" htmlFor={`${id}-lib`}>Choose photos or PDFs</label>
          <input id={`${id}-lib`} className="bf__file" type="file" accept={PHOTO_ACCEPT} multiple aria-label="Choose photos or PDFs" data-testid="bf-library"
            onChange={(e) => { send(e.target.files); e.target.value = ''; }} />
        </div>
        <p className="hint small">Photos and PDFs up to 10 MB each. Pick many at once; they send in the background. Do not upload a credit card: we never ask for one here.</p>
        {sending > 0 && <p className="small" role="status" data-testid="bf-sending">Sending {sending}: carry on.</p>}
        {(error || refused) && <p className="alert alert--warn" role="alert"><span>{error || `${refused!.name}: ${refused!.error}`}</span></p>}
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
