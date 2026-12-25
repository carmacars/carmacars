'use client';
import { useTorontoNow } from '@/lib/use-toronto-now';
import { instantOfTorontoInput } from '@/lib/dates';
import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { DateInput } from '@/components/DateInput';
import { staffDo } from '@/server/actions/staff-tools';
import { FUEL_LEVELS } from '@/features/returns/claim';
import { PhotoPicker, photoGroup } from './PhotoPicker';
import { outbox, useOutbox } from '@/features/uploads/outbox';
import type { PickedPhoto } from './angles';

import { WhyDisabled } from '@/components/WhyDisabled';
import { SpeakButton } from '@/features/dictation/SpeakButton';

/** A new pickup from or return to the owner, or (addTo) more photos onto one. */
export function OwnerHandoffForm({ vehicleId, addTo, refresh = [] }: { vehicleId: string; addTo?: string; refresh?: string[] }) {
  const router = useRouter();
  const [kind, setKind] = useState<'pickup_from_owner' | 'return_to_owner'>('pickup_from_owner');
  const now = useTorontoNow();
  const [typed, setAt] = useState<string | null>(null);
  const at = typed ?? now;
  const [km, setKm] = useState('');
  const [fuel, setFuel] = useState('');
  const [notes, setNotes] = useState('');
  const [photos, setPhotos] = useState<PickedPhoto[]>([]);
  const [queued, setQueued] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const pickerId = addTo ? `ohf-photos-${addTo}` : `ohf-photos-${vehicleId}`;
  const box = useOutbox();
  const held = box.waiting(photoGroup('owner-handoff', vehicleId, pickerId));
  const refused = held?.state === 'failed' && !held.retry ? held.error : undefined;
  const save = () => start(async () => {
    const group = photoGroup('owner-handoff', vehicleId, pickerId);
    const ph = photos.map(({ bucket, path, angle }) => ({ bucket, path, angle }));
    const payload = addTo ? { vehicle: vehicleId, id: addTo, notes }
      : { vehicle: vehicleId, kind, at: at ? instantOfTorontoInput(at) : null, odometer_km: km.replace(/[\s,]/g, '') || null, fuel_pct: fuel || null, notes };
    if (outbox.unsent(group)) {
      await outbox.finishWhenSent({ group, kind: 'owner-handoff', label: 'Owner handoff', href: window.location.pathname + window.location.search, args: { payload, refresh, kept: ph, tail: [] } });
      setQueued(true); setMsg({ ok: true, text: 'Carry on: this saves by itself when the photos arrive.' });
      return;
    }
    const r = await staffDo('owner_handoff_save', { ...payload, photos: ph }, refresh);
    setMsg(r.ok ? { ok: true, text: 'Saved.' } : { ok: false, text: r.message });
    if (r.ok) { void outbox.clear(group); setPhotos([]); setNotes(''); router.refresh(); }
  });
  return (
    <details data-testid={addTo ? 'owner-handoff-add' : 'owner-handoff-new'}>
      <summary className={addTo ? 'small link' : 'btn btn--ghost btn--sm'}>{addTo ? 'Add photos' : 'Record an owner handoff'}</summary>
      <div className="stack">
        {!addTo && <div className="field-row">
          <div className="field"><label className="label" htmlFor={`ohf-kind-${vehicleId}`}>What</label>
            <select className="input" id={`ohf-kind-${vehicleId}`} value={kind} onChange={(e) => setKind(e.target.value as typeof kind)}>
              <option value="pickup_from_owner">Pickup from owner</option><option value="return_to_owner">Return to owner</option></select></div>
          <div className="field"><label className="label" htmlFor={`ohf-at-${vehicleId}`}>When</label>
            <DateInput className="input" id={`ohf-at-${vehicleId}`} type="datetime-local" value={at} max={now || undefined} onChange={(e) => setAt(e.target.value)} /></div>
          <div className="field"><label className="label" htmlFor={`ohf-km-${vehicleId}`}>Odometer (km)</label>
            <input className="input" id={`ohf-km-${vehicleId}`} inputMode="numeric" value={km} onChange={(e) => setKm(e.target.value)} /></div>
          <div className="field"><label className="label" htmlFor={`ohf-fuel-${vehicleId}`}>Fuel</label>
            <select className="input" id={`ohf-fuel-${vehicleId}`} value={fuel} onChange={(e) => setFuel(e.target.value)}>
              <option value="">Not given</option>{FUEL_LEVELS.map(([l, p]) => <option key={l} value={String(p)}>{l}</option>)}</select></div>
        </div>}
        <PhotoPicker scope="owner-handoff" id={vehicleId} photos={photos} onChange={setPhotos} max={60} testId={pickerId} />
        <div className="field"><label className="label" htmlFor={`ohf-notes-${addTo ?? vehicleId}`}>Notes</label>
          <textarea className="textarea" id={`ohf-notes-${addTo ?? vehicleId}`} maxLength={2000} value={notes} onChange={(e) => setNotes(e.target.value)} />
          <SpeakButton value={notes} onText={setNotes} max={2000} testId={`ohf-notes-speak-${addTo ?? vehicleId}`} /></div>
        {refused && <p className="alert alert--error" role="alert"><span>{refused}</span></p>}
        {msg && !refused && <p className={`alert ${msg.ok ? 'alert--ok' : 'alert--error'}`} role={msg.ok ? 'status' : 'alert'}><span>{msg.text}</span></p>}
        <><button className="btn btn--primary btn--sm" type="button" disabled={pending || (queued && !refused) || (!!addTo && !photos.length && !outbox.unsent(photoGroup('owner-handoff', vehicleId, pickerId)))} onClick={save} aria-describedby="why-ownerhandoffform-54">{pending ? 'Saving' : 'Save'}</button><WhyDisabled id="why-ownerhandoffform-54" why={(((!!addTo && !photos.length))) ? 'Add the photos first' : null} /></>
      </div>
    </details>
  );
}
