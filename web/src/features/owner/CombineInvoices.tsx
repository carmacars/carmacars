'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { useAct } from '@/features/portal/useAct';
import { combineMyInvoices } from '@/server/actions/owner';
import { INVOICE, INVOICES } from '@/features/app-words/owner-money';

// REQ-1023 (6541): the owner combines their open invoices into one combined invoice, or splits one they combined.
// Two presses: the first says what happens, the second does it. Nothing is emailed.
function TwoStep({ label, how, yes, testId, go }: { label: string; how: string; yes: string; testId: string; go: () => Promise<Awaited<ReturnType<typeof combineMyInvoices>>> }) {
  const [open, setOpen] = useState(false);
  const a = useAct<{ invoice_number: string }>();
  const router = useRouter();
  const run = () => a.run(go, (r) => { if (r.ok) { setOpen(false); router.push(`/owner/invoices/${r.data.invoice_number}`); router.refresh(); } });
  return (
    <div className="stack" data-testid={testId}>
      {!open ? (
        <p><button type="button" className="btn btn--ghost" onClick={() => setOpen(true)} data-testid={`${testId}-open`}>{label}</button></p>
      ) : (
        <div className="pt-card stack" role="group" aria-label={label}>
          <p className="small">{how}</p>
          <div className="row">
            <button type="button" className="btn btn--primary" disabled={a.pending} aria-busy={a.pending} onClick={run} data-testid={`${testId}-yes`}>{yes}</button>
            <button type="button" className="btn btn--ghost" disabled={a.pending} onClick={() => { setOpen(false); a.setRes(null); }}>{INVOICES.cancel}</button>
          </div>
        </div>
      )}
      {a.res && !a.res.ok && <p className="alert alert--error" role="alert">{a.res.message}</p>}
    </div>
  );
}

export function CombineMyInvoices({ count }: { count: number }) {
  if (count < 2) return null;
  return <TwoStep label={INVOICES.combine(count)} how={INVOICES.combineHow} yes={INVOICES.combineYes} testId="owner-combine" go={() => combineMyInvoices('combine')} />;
}

export function SplitMyInvoice({ number }: { number: string }) {
  return <TwoStep label={INVOICE.split} how={INVOICE.splitHow} yes={INVOICE.splitYes} testId="owner-split" go={() => combineMyInvoices('split', number)} />;
}
