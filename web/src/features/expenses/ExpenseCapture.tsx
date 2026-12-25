'use client';
import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { money } from '@/lib/format';
import { staffRead } from '@/server/actions/staff-tools';
import { logExpense, receiptInboxPhoto } from '@/server/actions/ops-uploads';
import { PHOTO_ACCEPT } from '@/features/uploads/formats';
import { mergeReads, normalizeReceipt, type ReceiptRead } from './receipt-read';
import { WhyDisabled } from '@/components/WhyDisabled';
import { DateInput } from '@/components/DateInput';
import { CarPicker } from '@/features/car-picker/CarPicker';
import { VoiceFillAs } from '@/features/dictation/VoiceFill';
import { expenseFinds, spokenExpense } from '@/features/dictation/extract-forms';

// Log an expense from its receipt (migration 5143), phone first: take the photo (or several, or upload them), the vision model
// reads the amount, the tax, the date, the vendor, the category and the car; the person checks the fields and saves. The car's
// program owner pays by default (the owner's next statement); "CarmaCars pays" makes it a company expense on the car.
type Car = { id: string; name: string; plate: string | null; vin: string | null; owner_id: string | null; owner_name: string | null; owner_pays: boolean };
type Ctx = { categories: Array<{ code: string; label: string; group_label?: string }>; cars: Car[]; vision: boolean; me?: string; finance?: boolean; people?: Array<{ id: string; name: string }>; claims?: Array<{ id: string; name: string; vehicle_id: string }> };
type Shot = { key: string; blob: Blob; url: string; state: 'reading' | 'read' | 'not_read'; read?: ReceiptRead; note?: string };
type Form = { amount: string; tax: string; date: string; vendor: string; category: string; car: string; payer: 'owner' | 'company'; paid: 'company_card' | 'own' | 'cash'; reimburse: string; spent_by: string; booking: string; claim: string };
const today = () => new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Toronto' }).format(new Date());
const dollars = (c: number | null | undefined) => (c == null ? '' : (c / 100).toFixed(2));
const cents = (s: string) => { const t = s.replace(/[$,\s]/g, ''); return /^\d+(\.\d{0,2})?$/.test(t) ? Math.round(Number(t) * 100) : null; };
const EMPTY: Form = { amount: '', tax: '', date: '', vendor: '', category: '', car: '', payer: 'company', paid: 'company_card', reimburse: 'yes', spent_by: '', booking: '', claim: '' };

/** inbox: a receipt sent in by email or text (6463), opened from Receipts sent in: its photo is read like a taken one. */
export function ExpenseCapture({ inbox }: { inbox?: string } = {}) {
  const router = useRouter();
  const [ctx, setCtx] = useState<Ctx | null>(null);
  const [shots, setShotsState] = useState<Shot[]>([]);
  const shotsRef = useRef<Shot[]>([]);
  const setShots = (next: Shot[]) => { shotsRef.current = next; setShotsState(next); };
  const [f, setF] = useState<Form>({ ...EMPTY, date: today() });
  const touched = useRef(new Set<keyof Form>());
  const [busy, setBusy] = useState(false);
  // one id per expense on the screen: a double tap or a retry logs it once (5143)
  const [entryId, setEntryId] = useState(() => crypto.randomUUID());
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  useEffect(() => { void staffRead<Ctx>('expense_context').then((r) => (r.ok ? setCtx(r.data) : setMsg({ ok: false, text: r.message }))); }, []);
  useEffect(() => () => { for (const s of shotsRef.current) URL.revokeObjectURL(s.url); }, []);

  const set = (k: keyof Form, v: string) => { touched.current.add(k); setF((x) => { const n = { ...x, [k]: v } as Form; if (k === 'car') n.payer = ctx?.cars.find((c) => c.id === v)?.owner_pays ? 'owner' : 'company'; return n; }); };
  // what was read fills the fields the person has not typed in
  const fill = (all: Shot[]) => {
    const m = mergeReads(all.filter((s) => s.read).map((s) => s.read!));
    if (!m || !ctx) return;
    setF((x) => {
      const n = { ...x };
      const put = (k: keyof Form, v: string | null | undefined) => { if (v && !touched.current.has(k)) (n as Record<string, string>)[k] = v; };
      put('amount', dollars(m.amount_cents)); put('tax', dollars(m.hst_cents)); put('date', m.expense_on); put('vendor', m.vendor); put('category', m.category);
      if (m.vehicle_id && !touched.current.has('car')) { n.car = m.vehicle_id; n.payer = ctx.cars.find((c) => c.id === m.vehicle_id)?.owner_pays ? 'owner' : 'company'; }
      return n;
    });
  };

  async function add(files: FileList | File[] | null) {
    if (!files?.length || !ctx) return;
    // copy first: the input clears its list (e.target.value = '') before the awaits below, and a live FileList empties with it
    const picked = Array.from(files);
    setMsg(null);
    const { toStandardImage } = await import('@/features/uploads/standard-image');
    const { askVision, imageJpeg } = await import('@/features/tolls/pdf');
    for (const file of picked.slice(0, 10 - shotsRef.current.length)) {
      let blob: Blob;
      try { blob = await toStandardImage(file); } catch { setMsg({ ok: false, text: `${file.name} could not be opened: take the photo again, or upload a JPEG, PNG, HEIC or PDF.` }); continue; }
      const shot: Shot = { key: crypto.randomUUID(), blob, url: URL.createObjectURL(blob), state: ctx.vision ? 'reading' : 'not_read', note: ctx.vision ? undefined : 'Reading is off: type the details' };
      setShots([...shotsRef.current, shot]);
      if (!ctx.vision) continue;
      const img = await imageJpeg(blob, 1600);
      const r = await askVision('receipt_read', img.dataUrl);
      const next = shotsRef.current.map((x) => (x.key !== shot.key ? x : r.ok
        ? { ...x, state: 'read' as const, read: normalizeReceipt(r.data, { cars: ctx.cars, categories: ctx.categories.map((c) => c.code), today: today() }) }
        : { ...x, state: 'not_read' as const, note: r.message }));
      setShots(next);
      fill(next);
    }
  }
  const remove = (key: string) => { const x = shotsRef.current.find((y) => y.key === key); if (x) URL.revokeObjectURL(x.url); setShots(shotsRef.current.filter((y) => y.key !== key)); };
  const opened = useRef<string | null>(null);
  useEffect(() => {
    if (!ctx || !inbox || opened.current === inbox) return;
    opened.current = inbox;
    void receiptInboxPhoto(inbox).then(async (r) => {
      if (!r.ok) { setMsg({ ok: false, text: r.message }); return; }
      const blob = await (await fetch(r.data.data_url)).blob();
      await add([new File([blob], r.data.name, { type: blob.type })]);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ctx, inbox]);

  const amount = cents(f.amount), tax = f.tax.trim() ? cents(f.tax) : 0;
  const car = ctx?.cars.find((c) => c.id === f.car) ?? null;
  const why = !shots.length ? 'Add a photo of the receipt first' : shots.some((s) => s.state === 'reading') ? 'Wait for the photos to be read'
    : amount == null || amount <= 0 ? 'Type the amount before tax' : tax == null ? 'Type the tax in dollars and cents' : !f.category ? 'Choose the category'
    : f.payer === 'owner' && !car?.owner_pays ? 'Choose a car with an owner, or CarmaCars pays' : null;
  const problems = [...new Set(shots.flatMap((s) => s.read?.problems ?? []))];

  async function save() {
    if (why || busy) return;
    setBusy(true); setMsg(null);
    const fd = new FormData();
    shots.forEach((s, i) => fd.append('photos', new File([s.blob], `receipt-${i + 1}.jpg`, { type: 'image/jpeg' })));
    const m = mergeReads(shots.filter((s) => s.read).map((s) => s.read!));
    fd.set('expense', JSON.stringify({ client_entry_id: entryId, amount_cents: amount, hst_cents: tax ?? 0, expense_on: f.date || today(), vendor: f.vendor.trim() || null, category: f.category,
      vehicle_id: f.car || null, payer: f.payer, paid_how: f.payer === 'owner' ? 'company_card' : f.paid, reimburse: f.paid === 'own' && f.reimburse === 'yes',
      spent_by: f.spent_by || null, booking_number: f.booking.trim() || null, company_claim_id: f.claim || null, description: m?.what ? `${m.what}${f.vendor.trim() ? `: ${f.vendor.trim()}` : ''}` : null,
      read: m ? { what: m.what, confidence: m.confidence, problems: m.problems, photos: shots.length } : {}, ...(inbox ? { inbox_id: inbox } : {}) }));
    const r = await logExpense(fd);
    setBusy(false);
    if (!r.ok) { setMsg({ ok: false, text: r.message }); return; }
    setMsg({ ok: true, text: `Saved: ${money(r.data.total_cents, { cents: true })}${r.data.vehicle_name ? ` for the ${r.data.vehicle_name}` : ''}, ${r.data.owner_charge?.invoice_number ? `a company expense, and the owner is charged ${money(Number(r.data.owner_charge.charge_cents ?? 0), { cents: true })} + HST on draft ${r.data.owner_charge.invoice_number} (nothing sent)` : 'a company expense'}${r.data.reimbursement_status ? `, ${r.data.reimbursement_status === 'owed' ? 'owed back' : 'to be paid back once Finance approves'}` : ''}.` });
    for (const s of shots) URL.revokeObjectURL(s.url);
    setShots([]); setF({ ...EMPTY, date: today() }); touched.current.clear(); setEntryId(crypto.randomUUID());
    if (inbox) { router.replace(location.pathname, { scroll: false }); return; }
    router.refresh();
  }

  return (
    <section className="pt-card adm-card stack ex-cap" aria-labelledby="ex-cap-h" data-testid="expense-capture">
      <div className="pt-card__head"><h2 className="d4" id="ex-cap-h">Log an expense from the receipt</h2></div>
      <p className="small muted">Take a photo of the receipt, or upload it. We read the amount, the tax, the date, the shop and the car: check them, then save. Several photos for one expense are fine.</p>
      <div className="row ex-cap__pick">
        <label className="btn btn--primary" data-testid="expense-take">Take a photo
          <input className="vh" type="file" accept="image/*" capture="environment" disabled={!ctx || busy || shots.length >= 10} onChange={(e) => { void add(e.target.files); e.target.value = ''; }} /></label>
        <label className="btn btn--ghost" data-testid="expense-upload-label">Upload photos
          <input className="vh" type="file" accept={PHOTO_ACCEPT} multiple disabled={!ctx || busy || shots.length >= 10} data-testid="expense-upload" onChange={(e) => { void add(e.target.files); e.target.value = ''; }} /></label>
      </div>
      {shots.length > 0 && <ul className="ex-cap__shots" aria-label="Receipt photos" data-testid="expense-shots">{shots.map((s, i) => (
        <li key={s.key} className="ex-cap__shot" data-state={s.state}>
          {/* a local photo before it is uploaded */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={s.url} alt={`Receipt photo ${i + 1}`} />
          <span className="small">{s.state === 'reading' ? 'Reading' : s.state === 'read' ? 'Read' : s.note ?? 'Not read: type the details'}</span>
          <button type="button" className="btn btn--quiet btn--sm" onClick={() => remove(s.key)} disabled={busy}>Remove<span className="vh"> photo {i + 1}</span></button>
        </li>))}</ul>}
      <VoiceFillAs testId="expense-voice" as={{ read: (t) => spokenExpense(t, ctx?.categories), finds: expenseFinds(ctx?.categories ?? []), say: 'Say the shop, the amount, the tax, the date and what it was for.' }}
        onApply={(v) => { for (const [k, x] of [['amount', v.amount?.toFixed(2)], ['tax', v.tax?.toFixed(2)], ['date', v.on], ['vendor', v.vendor], ['category', v.category], ['booking', v.booking]] as const) if (x) set(k, x); }} />
      {problems.length > 0 && <ul className="small adm-late" data-testid="expense-problems">{problems.map((p) => <li key={p}>{p}</li>)}</ul>}
      <div className="adm-fields">
        <div className="field adm-field"><label className="label" htmlFor="ex-amount">Amount before tax ($)</label>
          <input className="input" id="ex-amount" inputMode="decimal" value={f.amount} onChange={(e) => set('amount', e.target.value)} data-testid="expense-amount" /></div>
        <div className="field adm-field"><label className="label" htmlFor="ex-tax">HST ($)</label>
          <input className="input" id="ex-tax" inputMode="decimal" value={f.tax} onChange={(e) => set('tax', e.target.value)} data-testid="expense-tax" /></div>
        <div className="field adm-field"><label className="label" htmlFor="ex-date">Date on the receipt</label>
          <DateInput className="input" id="ex-date" type="date" max={today()} value={f.date} onChange={(e) => set('date', e.target.value)} data-testid="expense-date" /></div>
        <div className="field adm-field"><label className="label" htmlFor="ex-vendor">Shop or vendor</label>
          <input className="input" id="ex-vendor" value={f.vendor} maxLength={160} onChange={(e) => set('vendor', e.target.value)} data-testid="expense-vendor" /></div>
        <div className="field adm-field"><label className="label" htmlFor="ex-cat">Category</label>
          <select className="select" id="ex-cat" value={f.category} onChange={(e) => set('category', e.target.value)} data-testid="expense-category">
            <option value="">Choose</option>{ctx?.categories.map((c) => <option key={c.code} value={c.code}>{c.group_label && c.group_label !== c.label ? `${c.group_label}: ${c.label}` : c.label}</option>)}</select></div>
        <div className="field adm-field"><CarPicker id="ex-car" label="Car" placeholder="No car" testId="expense-car" cars={(ctx?.cars ?? []).map((c) => ({ id: c.id, label: [c.name, c.plate].filter(Boolean).join(', ') }))} value={f.car} onChange={(v) => set('car', v)} /></div>
      </div>
      <fieldset className="stack ex-cap__payer"><legend className="label">Who pays</legend>
        <div className="seg">
          <label><input type="radio" name="ex-payer" checked={f.payer === 'owner'} disabled={!car?.owner_pays} onChange={() => set('payer', 'owner')} data-testid="expense-payer-owner" />
            <span>{car?.owner_pays ? `${car.owner_name ?? 'The owner'}: our invoice with markup` : 'The car\'s owner'}</span></label>
          <label><input type="radio" name="ex-payer" checked={f.payer === 'company'} onChange={() => set('payer', 'company')} data-testid="expense-payer-company" /><span>CarmaCars</span></label>
        </div>
      </fieldset>
      {/* REQ-977 (the co-owner doc 2 edit 20): who spent, how it was paid, whether to pay it back, and what it is for */}
      <div className="adm-fields">
        {ctx?.finance && (ctx.people?.length ?? 0) > 1 && <div className="field adm-field"><label className="label" htmlFor="ex-who">Who spent the money</label>
          <select className="select" id="ex-who" value={f.spent_by || ctx.me || ''} onChange={(e) => set('spent_by', e.target.value)} data-testid="expense-spent-by">
            {ctx.people!.map((p) => <option key={p.id} value={p.id}>{p.id === ctx.me ? `${p.name} (me)` : p.name}</option>)}</select></div>}
        {f.payer === 'company' && <div className="field adm-field"><label className="label" htmlFor="ex-how">How it was paid</label>
          <select className="select" id="ex-how" value={f.paid} onChange={(e) => set('paid', e.target.value)} data-testid="expense-paid-how">
            <option value="company_card">The company card</option><option value="cash">Cash</option><option value="own">Own money</option></select></div>}
        {f.payer === 'company' && f.paid === 'own' && <div className="field adm-field"><label className="label" htmlFor="ex-back">Pay it back</label>
          <select className="select" id="ex-back" value={f.reimburse} onChange={(e) => set('reimburse', e.target.value)} data-testid="expense-reimburse">
            <option value="yes">Yes, pay it back</option><option value="no">No</option></select></div>}
        <div className="field adm-field"><label className="label" htmlFor="ex-booking">Booking (optional)</label>
          <input className="input" id="ex-booking" value={f.booking} placeholder="CC-10000" onChange={(e) => set('booking', e.target.value)} data-testid="expense-booking" /></div>
        {(ctx?.claims?.length ?? 0) > 0 && <div className="field adm-field"><label className="label" htmlFor="ex-claim">Claim (optional)</label>
          <select className="select" id="ex-claim" value={f.claim} onChange={(e) => set('claim', e.target.value)} data-testid="expense-claim">
            <option value="">None</option>{ctx!.claims!.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></div>}
      </div>
      <div className="row">
        <button className="btn btn--primary btn--block" type="button" disabled={!!why || busy} onClick={() => void save()} aria-describedby="why-expense-save" data-testid="expense-save">
          {busy ? 'Saving' : amount ? `Save ${money(amount + (tax ?? 0), { cents: true })}` : 'Save the expense'}</button>
        <WhyDisabled id="why-expense-save" why={why} />
      </div>
      {msg && <p className={`alert ${msg.ok ? 'alert--ok' : 'alert--error'}`} role={msg.ok ? 'status' : 'alert'} data-testid="expense-msg"><span>{msg.text}</span></p>}
    </section>
  );
}
