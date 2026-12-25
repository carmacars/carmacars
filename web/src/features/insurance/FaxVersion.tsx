'use client';
import { useEffect, useState, useTransition } from 'react';
import { WhyDisabled } from '@/components/WhyDisabled';
import { useRouter } from 'next/navigation';
import { insuranceFaxInfo, insuranceFaxMarked } from '@/server/actions/insurance';
import { faxCover, FAX_SENDER, FREE_FAX_SITE } from './fax-helper';

function FaxVersionCopy({ label, value, testId }: { label: string; value: string; testId: string }) {
  const [done, setDone] = useState(false);
  return (
    <span className="ins-actions">
      <span className="small"><b>{label}:</b> <span data-testid={`${testId}-value`}>{value || 'type the number above'}</span></span>
      <button type="button" className="btn btn--quiet btn--sm" disabled={!value} title={!value ? 'Nothing to open yet' : undefined} data-testid={testId}
        onClick={() => { void navigator.clipboard?.writeText(value).then(() => { setDone(true); setTimeout(() => setDone(false), 1500); }); }}>{done ? 'Copied' : 'Copy'}</button>
    </span>);
}

// REQ-694: fax one sent version of the invoice or estimate by hand through a free fax site (Dec 4: no paid fax; REQ-689 removed
// the paid fax path), with every field ready to copy; "Mark faxed" writes it to the rental's history like an email send.
export function FaxVersion({ booking, version, invoiceId, invoiceNumber, claim, kind, mayMoney }: { booking: string; version: number; invoiceId: string; invoiceNumber: string; claim: string | null; kind: 'invoice' | 'estimate'; mayMoney: boolean }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [to, setTo] = useState('');
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  useEffect(() => {
    if (!open) return;
    void insuranceFaxInfo(booking).then((r) => { if (r.ok) { setTo((t) => t || r.data.last_to || ''); } });
  }, [open, booking]);
  if (!mayMoney) return null;
  const mark = () => start(async () => {
    const r = await insuranceFaxMarked({ booking, to, version });
    setMsg(r.ok ? { ok: true, text: `Recorded: version ${r.data.version} faxed to ${r.data.to}.` } : { ok: false, text: r.message });
    if (r.ok) router.refresh();
  });
  return (
    <span className="ins-fax" data-testid="ins-fax">
      {!open ? <button type="button" className="link small" onClick={() => setOpen(true)} data-testid="ins-fax-open">Send by fax</button> : (
        <span className="stack">
          <span className="ins-actions">
            <label className="small" htmlFor={`fax-${version}`}>Insurer&apos;s fax number</label>
            <input className="input" id={`fax-${version}`} type="tel" inputMode="tel" value={to} onChange={(e) => setTo(e.target.value)} placeholder="(416) 555-0123" data-testid="ins-fax-number" />
            <button type="button" className="btn btn--quiet btn--sm" onClick={() => { setOpen(false); setMsg(null); }}>Close</button>
          </span>
          <span className="stack" data-testid="ins-fax-free">
            <span className="small">Send it free by hand: open <a className="link" href={FREE_FAX_SITE.url} target="_blank" rel="noopener noreferrer" data-testid="ins-fax-site">{FREE_FAX_SITE.name}</a> (a few pages a day, free), paste each field, attach the PDF, then press Mark faxed.</span>
            <FaxVersionCopy label="To (fax number)" value={to.trim()} testId="ins-fax-copy-number" />
            <FaxVersionCopy label="From (name)" value={FAX_SENDER} testId="ins-fax-copy-sender" />
            <FaxVersionCopy label="Cover text" value={faxCover({ kind, invoiceNumber, version, claim })} testId="ins-fax-copy-cover" />
            <a className="btn btn--ghost btn--sm" href={`/files/insurer_invoice/${invoiceId}:v${version}?download=1`} data-testid="ins-fax-pdf">Download the PDF to attach</a>
            <button type="button" className="btn btn--primary btn--sm" aria-describedby="fax-why" disabled={pending || !to.trim()} onClick={mark} data-testid="ins-fax-mark">{pending ? 'Saving' : 'Mark faxed'}</button><WhyDisabled id="fax-why" why={!to.trim() && 'Type the fax number first.'} />
          </span>
        </span>)}
      {msg && <span className={msg.ok ? 'small' : 'adm-err'} role={msg.ok ? 'status' : 'alert'}>{msg.text}</span>}
    </span>
  );
}
