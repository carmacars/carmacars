'use client';
import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { renterRequestEtransfer } from '@/server/actions/etransfer-renter';

// 5350 (REQ-127): on Sign and pay with card payments on, the renter can pay by e-Transfer instead. One tap emails the
// exact amount, the e-Transfer email and the booking number as the message, and the e-Transfer box opens here.
export function EtransferChoose({ number }: { number: string }) {
  const router = useRouter();
  const [msg, setMsg] = useState<string | null>(null);
  const [pending, run] = useTransition();
  const go = () => run(async () => {
    setMsg(null);
    const r = await renterRequestEtransfer(number);
    if (!r.ok) { setMsg(r.message); return; }
    router.refresh();
  });
  return (
    <div className="stack" data-testid="etp-choose">
      <button className="btn btn--ghost btn--block" type="button" onClick={go} disabled={pending} title={pending ? 'Sending the details' : undefined} aria-busy={pending} data-testid="etp-choose-btn">
        {pending ? 'Sending the details' : 'Pay by e-Transfer instead'}</button>
      <p className="small muted">We email you the exact amount and where to send it. Your booking is held while it arrives.</p>
      {msg && <p className="alert alert--error" role="alert"><span>{msg}</span></p>}
    </div>
  );
}
