'use client';
import { useEffect, useState, useSyncExternalStore, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { DateInput } from '@/components/DateInput';
import { instantOfTorontoInput, shortDate, torontoInputOf, torontoParts } from '@/lib/dates';
import { PhotoPicker, photoGroup } from './PhotoPicker';
import { outbox, useOutbox } from '@/features/uploads/outbox';
import { DashReading } from './DashReading';
import { emptyReading, readingPayload, readingPhotos, readingProblem, readingValues, renterDone } from './reading';
import type { PickedPhoto } from './angles';
import { handoverFieldPeople, oneScreenHandover, selfPickup, trayWaiting } from '@/server/actions/self-handover';
import { PickupIdentityStep } from '@/features/pickup-identity/PickupIdentityStep';
import { reuseFuel, reuseNote } from './reuse';
import { ReusePreview, type PreviewItem } from './ReusePreview';
import { SkipPhotos } from './SkipPhotos';
import { RETURN_SURE, isOdometerDoubt, isReturnDoubt } from './skip';
import { GuidedShots } from './GuidedShots';
import type { GuidedStep } from './steps';
import { ConditionFound, anyFound, noneFound } from './ConditionFound';
import { SpeakButton } from '@/features/dictation/SpeakButton';

// One screen for a check-in or a check-out (migration 0545): the time (now unless changed), many photos at once with the
// suggested angles, a note; 0910: the odometer and fuel from a required dashboard photo (read, then confirmed or typed) and
// a selfie in front of the car taken live. Staff (Admin, Fleet, Sales, Customer service, field) on the
// booking page; the renter's own check-in at pickup with the same screen. The renter's photos join the same report.
// r48: Toronto time (as every date and time box), set once the page is in the browser: the time on the server and in the
// browser differ by the seconds between them, and a different minute was a hydration error (#418) on the pickup page
function localNow(): string {
  return torontoInputOf(new Date());
}
// REQ-1433: the renter is told what happens next, never the team's reason for holding it
const noop = () => () => {};
const yes = () => true;
const no = () => false;

export function HandoverOneScreen({ booking, number, kind, who, refresh = [], isAdmin = false, initialPhotos = [], steps, onSaved, identityKnown = false }: {
  booking: string; number: string; kind: 'pickup' | 'return'; who: 'staff' | 'renter'; refresh?: string[]; isAdmin?: boolean;
  /** 6415: photos already uploaded (the bulk upload matched them to this booking) */
  initialPhotos?: PickedPhoto[];
  /** 7591 (REQ-955): the guided steps (an Admin's list; left out, the standard one) */
  steps?: readonly GuidedStep[];
  /** REQ-1433: the renter's licence and selfie are already on file: not asked for again */
  identityKnown?: boolean;
  /** the check-in or check-out is saved */
  onSaved?: () => void;
}) {
  const router = useRouter();
  // the server and the first render in the browser show no time (#418 when the minute differed); then the time the page opened
  const hydrated = useSyncExternalStore(noop, yes, no);
  const [openedAt] = useState(localNow);
  const [typed, setAt] = useState<string | null>(null);
  const at = typed ?? (hydrated ? openedAt : '');
  const [reading, setReading] = useState(emptyReading());
  const [readingBusy, setReadingBusy] = useState(false);
  const [note, setNote] = useState('');
  const [photos, setPhotos] = useState<PickedPhoto[]>(initialPhotos);
  const [found, setFound] = useState(noneFound());
  // 6416 (REQ-955): the guided photos, one step at a time (the renter's own check-in offers it first)
  const [guided, setGuided] = useState(false);
  const [skipped, setSkipped] = useState('');
  const [dep, setDep] = useState('');
  const [owed, setOwed] = useState('');
  const [sig, setSig] = useState('');
  // 6090: a fleet role enters the check-in or check-out for the field person who sent the photos (the list is empty for anyone else)
  const [people, setPeople] = useState<Array<{ id: string; name: string }>>([]);
  const [onBehalf, setOnBehalf] = useState('');
  useEffect(() => { if (who === 'staff') void handoverFieldPeople().then(setPeople); }, [who]);
  // 7591 (REQ-953): photos put on this booking from the Unsorted tray are here already
  useEffect(() => { if (who === 'staff') void trayWaiting(booking, kind).then((t) => { if (t.length) setPhotos((cur) => [...cur, ...t.filter((x) => !cur.some((y) => y.path === x.path))]); }); }, [who, booking, kind]);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [done, setDone] = useState('');
  const [pending, start] = useTransition();
  const [queued, setQueued] = useState(false);
  const pickup = kind === 'pickup';
  // a queued save that was refused: the button works again, with the reason
  const box = useOutbox();
  const held = box.waiting(photoGroup(who === 'renter' ? 'self-pickup' : 'one-screen', booking, `os-${kind}-photos`));
  const refused = held?.state === 'failed' && !held.retry ? held.error : undefined;
  // REQ-684: one button reuses the other side's photos, odometer and fuel (the check-out from the check-in; the check-in
  // from the car's last check-out); the note carries where they came from
  const [reusedFrom, setReusedFrom] = useState('');
  const [reusing, startReuse] = useTransition();
  // the owner, Dec 4: look at the photos before they are reused, to be sure they can be
  const [prev, setPrev] = useState<{ items: PreviewItem[]; from: string; readings: string } | null>(null);
  const showPreview = (quiet = false) => startReuse(async () => {
    setMsg(null);
    const r = await fetch('/api/handover-photo/reuse', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ booking, kind, preview: true }) })
      .then((x) => x.json()).catch(() => ({ ok: false, message: 'No connection. Try again.' })) as { ok: boolean; message?: string; booking_number?: string | null; completed_at?: string;
        odometer_km?: number | null; fuel_pct?: number | null; items?: Array<{ i: number; angle: string | null; ok: boolean }> };
    if (!r.ok || !r.items) { if (!quiet) setMsg({ ok: false, text: r.message ?? 'Nothing to reuse.' }); return; }
    const day = r.completed_at ? shortDate(torontoParts(r.completed_at).date) : '';
    setPrev({ items: r.items.map((x) => ({ i: x.i, ok: x.ok, label: x.angle ? x.angle.replace(/_/g, ' ') : `Photo ${x.i + 1}` })),
      from: kind === 'return' ? `this booking's check-in${day ? ` of ${day}` : ''}` : `the last check-out${r.booking_number ? ` (${r.booking_number})` : ''}${day ? ` of ${day}` : ''}`,
      readings: `Odometer ${typeof r.odometer_km === 'number' ? `${r.odometer_km.toLocaleString('en-CA')} km` : 'not recorded'}, fuel ${typeof r.fuel_pct === 'number' ? `${r.fuel_pct}%` : 'not recorded'}.` });
  });
  // REQ-1433: the renter is shown the car's last check-out as soon as the page opens
  // eslint-disable-next-line react-hooks/exhaustive-deps -- once, for this booking
  useEffect(() => { if (who === 'renter' && pickup) showPreview(true); }, [booking]);
  const reuse = () => startReuse(async () => {
    setMsg(null);
    const r = await fetch('/api/handover-photo/reuse', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ booking, kind }) })
      .then((x) => x.json()).catch(() => ({ ok: false, message: 'No connection. Try again.' })) as { ok: boolean; message?: string; booking_number?: string | null; completed_at?: string;
        odometer_km?: number | null; fuel_pct?: number | null; photos?: Array<{ bucket: string; path: string; angle: string | null; name: string }>; missing?: number };
    if (!r.ok || !r.photos) { setMsg({ ok: false, text: r.message ?? 'Nothing to reuse.' }); return; }
    const dash = r.photos.find((x) => x.angle === 'dashboard');
    setPhotos((cur) => [...cur, ...r.photos!.filter((x) => x !== dash)]);
    setReading((cur) => ({ ...cur, dash: dash ? { bucket: dash.bucket, path: dash.path } : cur.dash, ai: null, confirmed: false, reused: true,
      km: typeof r.odometer_km === 'number' ? String(r.odometer_km) : cur.km, fuel: reuseFuel(r.fuel_pct) || cur.fuel }));
    setPrev(null);
    setReusedFrom(reuseNote(kind, r, (iso) => shortDate(torontoParts(iso).date)));
    // REQ-1433: "Yes, this is accurate" records it at once; anything missing is asked for in the form
    if (who === 'renter' && typeof r.odometer_km === 'number' && reuseFuel(r.fuel_pct)) {
      const s = await selfPickup({ number, at: instantOfTorontoInput(at) ?? undefined, odometer_km: String(r.odometer_km), fuel_pct: reuseFuel(r.fuel_pct), note, reused: true, photos: r.photos.map(({ bucket, path, angle }) => ({ bucket, path, angle })) });
      if (s.ok) { setDone(renterDone(s.data.status)); router.refresh(); } else setMsg({ ok: false, text: s.message });
      return;
    }
    setMsg({ ok: true, text: `${r.photos.length} photos added${r.missing ? ` (${r.missing} could not be found)` : ''}. Check the odometer and fuel, then save.` });
  });
  const thumb = (i: number) => `/api/handover-photo/reuse?booking=${encodeURIComponent(booking)}&kind=${kind}&i=${i}`;
  // REQ-1300: the reading was refused as too far for the days: a tick keeps it
  const [doubted, setDoubted] = useState(false);
  const [sure, setSure] = useState(false);
  // REQ-1546: the time is a day or more from the booked end: a tick says the car is here
  const [timeDoubted, setTimeDoubted] = useState(false);
  const [here, setHere] = useState(false);
  const go = () => start(async () => {
    setMsg(null);
    const problem = readingProblem(reading);
    if (problem) { setMsg({ ok: false, text: problem }); return; }
    const ph = [...photos.map(({ bucket, path, angle }) => ({ bucket, path, angle })), ...readingPhotos(reading)];
    const { odometer_km: km, fuel_pct: fuel } = readingValues(reading);
    const rd = readingPayload(reading);
    const group = photoGroup(who === 'renter' ? 'self-pickup' : 'one-screen', booking, `os-${kind}-photos`);
    const payload = who === 'renter' ? { number, at: instantOfTorontoInput(at) ?? undefined, odometer_km: km, fuel_pct: fuel, note: [note, skipped].filter(Boolean).join(' '), reading: rd, reused: !!reusedFrom }
      : { booking, kind, at: instantOfTorontoInput(at) ?? '', odometer_km: km, fuel_pct: fuel, note, reading: rd, deposit_waiver_reason: dep, deposit_pending_reason: owed, signature_override_reason: sig, on_behalf_of: onBehalf || undefined, reused: !!reusedFrom, odometer_confirmed: sure || undefined, return_confirmed: here || undefined, condition: kind === 'return' && anyFound(found) ? found : undefined };
    // photos still on their way: the save waits for them in the queue and the person goes on
    if (outbox.unsent(group)) {
      const tail = readingPhotos(reading);
      await outbox.finishWhenSent({ group, kind: 'handover', label: `${pickup ? 'Check-in' : 'Check-out'} ${number}`, href: window.location.pathname + window.location.search,
        args: { who, payload: who === 'renter' ? payload : { ...payload, refresh }, kept: photos.map(({ bucket, path, angle }) => ({ bucket, path, angle })), tail } });
      setMsg({ ok: true, text: 'Carry on: this saves by itself when the photos arrive. Keep the site open; the line at the bottom shows progress.' });
      setQueued(true);
      return;
    }
    if (who === 'renter') {
      const r = await selfPickup({ ...(payload as Omit<Parameters<typeof selfPickup>[0], 'photos'>), photos: ph });
      if (r.ok) setDone(renterDone(r.data.status)); else setMsg({ ok: false, text: r.message });
      setDoubted(!r.ok && isOdometerDoubt(r.message));
    if (r.ok) { void outbox.clear(group); router.refresh(); }
      return;
    }
    const r = await oneScreenHandover({ ...(payload as Omit<Parameters<typeof oneScreenHandover>[0], 'photos'>), photos: ph, refresh });
    setMsg(r.ok ? { ok: true, text: (onBehalf ? `Entered for ${people.find((x) => x.id === onBehalf)?.name ?? 'the field person'}, who gets the credit. ` : '') + (pickup ? 'Checked in: the rental has started.' : 'Checked out: the trip is completed; any extra km and fuel are charged from the rate sheet and shown on the return receipt.') } : { ok: false, text: r.message });
    if (!r.ok && isOdometerDoubt(r.message)) setDoubted(true);
    if (!r.ok && isReturnDoubt(r.message)) setTimeDoubted(true);
    if (r.ok) { void outbox.clear(group); setDoubted(false); setSure(false); setTimeDoubted(false); setHere(false); onSaved?.(); setPhotos([]); setReading(emptyReading()); setReusedFrom(''); setFound(noneFound()); router.refresh(); }
  });
  if (done) return <p className="alert alert--ok" role="status" data-testid={`os-${kind}-done`}><span>{done}</span></p>;
  return (<>
    <form className="stack" data-testid={`one-screen-${kind}`} onSubmit={(e) => { e.preventDefault(); go(); }}>
      {who === 'staff' && people.length > 0 && <div className="field"><label className="label" htmlFor={`os-${kind}-behalf`}>Entering this for a field person (optional)</label>
        <select className="input" id={`os-${kind}-behalf`} value={onBehalf} onChange={(e) => setOnBehalf(e.target.value)} data-testid={`os-${kind}-behalf`}>
          <option value="">No: I did it myself</option>{people.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select>
        <p className="small muted">Upload the photos and the selfie they sent you (for example on WhatsApp). They get the credit; the report shows you entered it.</p></div>}
      {who === 'staff' && <div className="stack">
        <button className="btn btn--ghost btn--sm" type="button" onClick={() => showPreview()} disabled={reusing || pending || !!reusedFrom || !!prev} title={reusedFrom ? "Already added below" : reusing || pending ? "Wait for the save to finish" : undefined} data-testid={`os-${kind}-reuse`}>
          {reusing ? 'Working' : pickup ? 'Car not driven since the last check-out: use those photos' : 'Car came back as it left: use the check-in photos'}</button>
        {prev && <ReusePreview items={prev.items} from={prev.from} readings={prev.readings} busy={reusing} testId={`os-${kind}-preview`}
          thumb={thumb} onUse={reuse} onCancel={() => setPrev(null)}
          note="The photos are copied under this booking. You can still add or remove photos before saving." />}
        {reusedFrom && <p className="small" data-testid={`os-${kind}-reused`}>{reusedFrom}</p>}</div>}
      {who === 'renter' && prev && <ReusePreview items={prev.items} from={prev.from} readings={prev.readings} busy={reusing} testId={`os-${kind}-preview`}
        thumb={thumb} onUse={reuse} onCancel={() => setPrev(null)} useLabel="Yes, this is accurate" cancelLabel="No, upload my own check-in" />}
      {who === 'renter' && <div className="row"><button className="btn btn--ghost btn--sm" type="button" onClick={() => setGuided((g) => !g)} aria-pressed={guided} data-testid={`os-${kind}-guided-toggle`}>{guided ? 'Hide the step-by-step guide' : 'Guide me step by step'}</button></div>}
      {guided && <GuidedShots scope="self-pickup" id={booking} photos={photos} pickerId={`os-${kind}-photos`} onSkips={setSkipped} steps={steps} testId={`os-${kind}-guided`} />}
      <PhotoPicker scope={who === 'renter' ? 'self-pickup' : 'one-screen'} id={booking} photos={photos} onChange={setPhotos}
        label={who === 'renter' ? 'Photos of the car as you get it (all sides, inside, any damage)' : 'Photos (add to the renter\'s, if they took some)'} testId={`os-${kind}-photos`} />
      {pickup && !(who === 'renter' && identityKnown) && <PickupIdentityStep booking={booking} who={who} call="ops_read" />}
      <div className="field-row">
        <div className="field"><label className="label" htmlFor={`os-${kind}-at`}>{pickup ? 'Picked up at' : 'Returned at'}</label>
          <DateInput className="input" id={`os-${kind}-at`} type="datetime-local" value={at} max={hydrated ? localNow() : undefined} onChange={(e) => { setAt(e.target.value); setHere(false); }} /></div>
      </div>
      <DashReading scope={who === 'renter' ? 'self-pickup' : 'one-screen'} id={booking} read={{ booking }} value={reading} onChange={setReading} onBusy={setReadingBusy} onBehalf={!!onBehalf} testId={`os-${kind}-reading`} />
      {who === 'staff' && !pickup && <ConditionFound value={found} onChange={setFound} testId={`os-${kind}-found`} />}
      <div className="field"><label className="label" htmlFor={`os-${kind}-note`}>Note (optional)</label>
        <textarea className="textarea" id={`os-${kind}-note`} maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} />
        <SpeakButton value={note} onText={setNote} testId={`os-${kind}-speak`} /></div>
      {/* r48 (2970): the deposit still owed, for anyone who checks a car out: it is asked for each morning */}
      {who === 'staff' && pickup && <details><summary className="small link" data-testid="os-owed-toggle">Deposit not taken yet: let the car go owing it</summary>
        <div className="field"><label className="label" htmlFor="os-owed">Why the car goes before the deposit is taken</label><input className="input" id="os-owed" value={owed} onChange={(e) => setOwed(e.target.value)} data-testid="os-owed" />
          <p className="small muted">The renter is asked for it each morning. After 48 hours an Admin gets a To do.</p></div></details>}
      {who === 'staff' && pickup && isAdmin && <details><summary className="small link">Admin: without the deposit or the renter&apos;s signature</summary>
        <div className="field"><label className="label" htmlFor="os-dep">Deposit not taken: the reason it is waived</label><input className="input" id="os-dep" value={dep} onChange={(e) => setDep(e.target.value)} /></div>
        <div className="field"><label className="label" htmlFor="os-sig">Without the renter&apos;s signature on the report: the reason</label><input className="input" id="os-sig" value={sig} onChange={(e) => setSig(e.target.value)} /></div></details>}
      {!pickup && (timeDoubted || (refused && isReturnDoubt(refused))) && <label className="check"><input type="checkbox" checked={here} onChange={(e) => setHere(e.target.checked)} data-testid={`os-${kind}-here`} /> <span>{RETURN_SURE}</span></label>}
      {(doubted || (refused && isOdometerDoubt(refused))) && <label className="check"><input type="checkbox" checked={sure} onChange={(e) => setSure(e.target.checked)} data-testid={`os-${kind}-sure`} /> <span>I checked the dash: the odometer is right</span></label>}
      {refused && <p className="alert alert--error" role="alert"><span>{refused}</span></p>}
      {msg && !refused && <p className={`alert ${msg.ok ? 'alert--ok' : 'alert--error'}`} role={msg.ok ? 'status' : 'alert'}><span>{msg.text}</span></p>}
      <button className="btn btn--primary" type="submit" disabled={pending || (queued && !refused) || readingBusy} data-testid={`os-${kind}-go`} data-guide={`os-${kind}-go`}>{pending ? 'Saving' : who === 'renter' ? 'Check in' : pickup ? 'Check in on one screen' : 'Check out on one screen'}</button>
    </form>
    {who === 'staff' && <SkipPhotos booking={booking} kind={kind} at={instantOfTorontoInput(at) ?? undefined} refresh={refresh} testId={`os-${kind}-skip`}
      extra={{ deposit_pending_reason: owed || null, ...(isAdmin ? { deposit_waiver_reason: dep || null, signature_override_reason: sig || null } : {}) }} />}
  </>);
}
