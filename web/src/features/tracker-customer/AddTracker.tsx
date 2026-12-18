'use client';
import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { joinTracker } from '@/server/actions/tracker-customer';

// REQ-1180: add a tracker by its serial number and the last 6 digits of its IMEI (both are on the box).
export function AddTracker() {
  const router = useRouter();
  const [serial, setSerial] = useState(''); const [imei, setImei] = useState(''); const [label, setLabel] = useState(''); const [ref, setRef] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <form className="pt-card stack" aria-label="Add a tracker" onSubmit={(e) => { e.preventDefault(); setErr(null); start(async () => { const r = await joinTracker(serial, imei, label, ref); if (r.ok) { setSerial(''); setImei(''); setLabel(''); setRef(''); router.refresh(); } else setErr(r.message); }); }}>
      <h2 className="h3">Add a tracker</h2>
      <p className="small muted">The serial number and the last 6 digits of the IMEI are printed on the box and on the tracker.</p>
      <div className="field"><label className="label" htmlFor="tr-serial">Serial number</label><input className="input" id="tr-serial" value={serial} onChange={(e) => setSerial(e.target.value)} autoComplete="off" required data-testid="tracker-serial" /></div>
      <div className="field"><label className="label" htmlFor="tr-imei">Last 6 digits of the IMEI</label><input className="input" id="tr-imei" inputMode="numeric" maxLength={6} pattern="\d{6}" value={imei} onChange={(e) => setImei(e.target.value)} autoComplete="off" required data-testid="tracker-imei" /></div>
      <div className="field"><label className="label" htmlFor="tr-label">Name (for example, My Civic)</label><input className="input" id="tr-label" maxLength={40} value={label} onChange={(e) => setLabel(e.target.value)} data-testid="tracker-label" /></div>
      <div className="field"><label className="label" htmlFor="tr-ref">A friend&apos;s referral code (optional)</label><input className="input" id="tr-ref" maxLength={24} value={ref} onChange={(e) => setRef(e.target.value)} autoComplete="off" data-testid="tracker-ref" /></div>
      {err ? <p className="err" role="alert">{err}</p> : null}
      <button className="btn" type="submit" disabled={pending} data-testid="tracker-add">{pending ? 'Adding…' : 'Add this tracker'}</button>
    </form>
  );
}
