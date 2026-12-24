'use client';
import { useEffect, useId, useRef, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { offersDo, offersRead } from '@/server/actions/offers';
import { carChangePayload, carLabel, previewLine, typedRental, type CarOptions, type CarPreview, type PriceChoice } from './car-change';

// REQ-293 (Nov 29): "Change the car" before pickup (Admin, customer service, Fleet; Sales on a request or an offer).
// "Keep the same price" (the default) leaves the rental, the fees and the total as booked; "Adjust the price" takes the
// new car's rate sheet or a rental charge typed for the whole trip. The preview is the database's own result of the
// change, rolled back (app.car_change_preview). A lower price only prepares the refund To do; money never goes by itself.
// REQ-1053 (6612): the cars and their prices are read when the form opens, not with the page.
export function CarChange({ booking, refresh }: { booking: string; refresh: string[] }) {
  const router = useRouter();
  const id = useId().replace(/:/g, '');
  const dlg = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);
  const [f, setF] = useState<{ vehicle: string; price: PriceChoice; rental: string; reason: string }>({ vehicle: '', price: 'keep', rental: '', reason: '' });
  const [preview, setPreview] = useState<{ key: string; data: CarPreview } | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, run] = useTransition();
  const [find, setFind] = useState('');
  const [cars, setCars] = useState<CarOptions['cars'] | null>(null);
  useEffect(() => {
    if (!open || cars) return;
    let live = true;
    void offersRead<CarOptions>('car_change_options', { booking }).then((r) => {
      if (!live) return;
      if (r.ok) setCars(r.data.cars); else setMsg({ ok: false, text: r.message });
    });
    return () => { live = false; };
  }, [open, cars, booking]);
  const shownCars = (cars ?? []).filter((v) => { const hay = `${v.name} ${v.plate ?? ''}`.toLowerCase(); return !find.trim() || find.trim().toLowerCase().split(/\s+/).every((w) => hay.includes(w)); });
  const badRental = f.price === 'adjust' && Number.isNaN(typedRental(f.rental) ?? 0);

  // the preview of what is in the form now (one that answers for an older choice is not shown)
  const ask = open && f.vehicle && !badRental ? JSON.stringify(carChangePayload({ booking, ...f, reason: 'Preview' })) : null;
  const shown = ask && preview?.key === ask ? preview.data : null;
  useEffect(() => {
    if (!ask) return;
    let live = true;
    const t = setTimeout(async () => {
      const r = await offersRead<CarPreview>('car_change_preview', JSON.parse(ask) as Record<string, unknown>);
      if (live && r.ok) setPreview({ key: ask, data: r.data });
    }, 300);
    return () => { live = false; clearTimeout(t); };
  }, [ask]);

  const save = () => run(async () => {
    setMsg(null);
    if (!f.vehicle) { setMsg({ ok: false, text: 'Choose the car.' }); return; }
    if (f.reason.trim().length < 3) { setMsg({ ok: false, text: 'Say why the car changes (the history keeps it).' }); return; }
    if (badRental) { setMsg({ ok: false, text: 'Type the rental charge as an amount, or leave it empty for the new car\'s rate sheet.' }); return; }
    const r = await offersDo<{ total_cents: number; old_total_cents: number }>('car_change', carChangePayload({ booking, ...f }), refresh);
    if (!r.ok) { setMsg({ ok: false, text: r.message }); return; }
    setMsg({ ok: true, text: f.price === 'keep' ? 'Car changed at the same price. The renter gets one email.' : 'Car changed at the new price. The renter gets one email.' });
    dlg.current?.close(); setF({ vehicle: '', price: 'keep', rental: '', reason: '' }); router.refresh();
  });

  return (
    <>
      <button type="button" className="btn btn--ghost btn--sm" aria-haspopup="dialog" onClick={() => { setMsg(null); setOpen(true); dlg.current?.showModal(); }} data-testid="car-change">Change the car</button>
      {msg?.ok && <span className="small" role="status" data-testid="car-change-done">{msg.text}</span>}
      <dialog ref={dlg} className="adm-dialog" aria-labelledby={`cc-${id}-h`} onClose={() => setOpen(false)} data-testid="car-change-form">
        <h2 className="d4" id={`cc-${id}-h`}>Change the car before pickup</h2>
        <div className="stack">
        <div className="field adm-field adm-field--wide"><label className="label" htmlFor={`cc-${id}-find`}>Find the car</label>
          <input className="input" id={`cc-${id}-find`} type="search" placeholder="Make, model, year or plate" value={find} onChange={(e) => setFind(e.target.value)} data-testid="car-change-find" /></div>
        <div className="field adm-field adm-field--wide"><label className="label" htmlFor={`cc-${id}-car`}>The new car (free for these dates)</label>
          <select className="select" id={`cc-${id}-car`} value={f.vehicle} onChange={(e) => setF((s) => ({ ...s, vehicle: e.target.value }))} data-testid="car-change-vehicle">
            <option value="">{!cars ? 'Finding the free cars' : cars.length ? 'Choose the car' : 'No other car is free for these dates'}</option>
            {shownCars.map((v) => <option key={v.vehicle_id} value={v.vehicle_id}>{carLabel(v)}</option>)}
          </select></div>
        <fieldset className="field adm-field adm-field--wide"><legend className="label">The price</legend>
          <label className="check" htmlFor={`cc-${id}-keep`}><input id={`cc-${id}-keep`} type="radio" name={`cc-${id}-price`} checked={f.price === 'keep'} onChange={() => setF((s) => ({ ...s, price: 'keep' }))} data-testid="car-change-keep" />
            <span>Keep the same price (rental, fees and total as booked)</span></label>
          <label className="check" htmlFor={`cc-${id}-adjust`}><input id={`cc-${id}-adjust`} type="radio" name={`cc-${id}-price`} checked={f.price === 'adjust'} onChange={() => setF((s) => ({ ...s, price: 'adjust' }))} data-testid="car-change-adjust" />
            <span>Adjust the price</span></label></fieldset>
        {f.price === 'adjust' && <div className="field adm-field"><label className="label" htmlFor={`cc-${id}-rental`}>Rental charge for the whole trip, before fees and tax ($)</label>
          <input className="input" id={`cc-${id}-rental`} inputMode="decimal" value={f.rental} onChange={(e) => setF((s) => ({ ...s, rental: e.target.value }))} aria-describedby={`cc-${id}-rental-hint`} data-testid="car-change-rental" />
          <p className="hint" id={`cc-${id}-rental-hint`}>Empty: the new car&apos;s rate sheet.</p></div>}
        <div className="field adm-field adm-field--wide"><label className="label" htmlFor={`cc-${id}-why`}>Why the car changes</label>
          <input className="input" id={`cc-${id}-why`} value={f.reason} onChange={(e) => setF((s) => ({ ...s, reason: e.target.value }))} data-testid="car-change-reason" /></div>
        {shown && <p className="alert alert--info small" role="status" data-testid="car-change-preview"><span>{previewLine(shown, f.price)}</span></p>}
        <p className="small muted">An offer is sent again. A confirmed booking gets one email to the renter with the change, and the history and the audit log keep it.</p>
        <div className="row"><button type="button" className="btn btn--primary btn--sm" disabled={pending} aria-busy={pending || undefined} onClick={save} data-testid="car-change-save">{pending ? 'Saving' : 'Change the car'}</button>
          <button type="button" className="btn btn--quiet btn--sm" onClick={() => dlg.current?.close()}>Cancel</button></div>
        {msg && !msg.ok && <p className="alert alert--error small" role="alert" data-testid="car-change-msg"><span>{msg.text}</span></p>}
        </div>
      </dialog>
    </>
  );
}
