import { newestFirst } from '@/ui/clients/common/rules';
import { useEffect, useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { color, font, space, TOUCH, type } from '@/theme';
import { Appear, Badge, Button, Check, Field, Notice, Row } from '@/ui/kit';
import { WhenField } from '@/ui/inputs';
import { ANGLES } from '@/shared';
import type { ClientComp, ClientCtx } from '../types';
import { Line, Msg, Section, Select, Sheet, pickPhotos, torontoInstant, torontoNow, useCall, useRun, wire, type Picked, type Res } from './parts';
import { CarPick } from '../common/car-pick';
import { VinScan } from '../fleet/VinScan';

// A vehicle's page (REQ-842): the native counterparts of the website's client components on Admin > Vehicles > a car.

/** A date field that may be left empty (the website's empty date input): the picker, and Clear when set. */
function DateOpt({ label, value, onChange, min, hint, testID }: { label: string; value: string; onChange: (v: string) => void; min?: string; hint?: string; testID?: string }) {
  return (
    <View>
      <Row style={{ alignItems: 'flex-end' }}>
        <WhenField label={label} mode="date" value={value} onChange={onChange} min={min} testID={testID} />
        {value ? <Button label="Clear" variant="ghost" onPress={() => onChange('')} style={{ marginBottom: space.md }} /> : null}
      </Row>
      {hint ? <Line muted>{hint}</Line> : null}
    </View>
  );
}
/** A photo of a document or receipt (the website also takes a PDF; the app takes a photo). */
function PhotoPick({ label, file, onPick, testID }: { label: string; file: Picked | null; onPick: (f: Picked | null) => void; testID?: string }) {
  const [err, setErr] = useState<string | null>(null);
  const pick = async (camera: boolean) => { const r = await pickPhotos({ camera, name: 'document' }); if (r.ok) { onPick(r.files[0] ?? null); setErr(null); } else if (r.text) setErr(r.text); };
  return (
    <View style={{ marginBottom: space.md }} testID={testID}>
      <Text style={[type.label, { marginBottom: space.xs }]}>{label}</Text>
      <Row style={{ flexWrap: 'wrap' }}>
        <Button label="Take a photo" variant="outline" onPress={() => void pick(true)} />
        <Button label="From photos" variant="outline" onPress={() => void pick(false)} />
      </Row>
      {file ? <Line>Chosen: {file.name} <Text style={{ color: color.red }} onPress={() => onPick(null)} accessibilityRole="button">Remove</Text></Line> : null}
      {err ? <Line>{err}</Line> : null}
    </View>
  );
}

// ---------------------------------------------------------------- seo/CarCopyPanel.tsx
export interface CarCopyData {
  vehicle_id: string; vehicle: string; eligible: boolean; is_sample: boolean; status: string | null; source: string | null;
  copy: Record<string, unknown> | null; locked: string[]; problems: string[]; last_error: string | null;
  generated_at: string | null; published_at: string | null; next_attempt_at: string | null; model: string | null; runs: number | null; up_to_date: boolean;
}
const CAR_FIELDS = ['seo_title', 'meta_description', 'h1', 'intro', 'highlights', 'good_for', 'included', 'pickup_delivery', 'requirements', 'faq', 'alt_texts'] as const;
type CarField = (typeof CAR_FIELDS)[number];
const CAR_FIELD_LABEL: Record<CarField, string> = {
  seo_title: 'Search title', meta_description: 'Search description', h1: 'Heading', intro: 'Introduction', highlights: 'Highlights',
  good_for: 'Good for', included: "What's included", pickup_delivery: 'Pickup and delivery', requirements: 'Requirements', faq: 'Questions', alt_texts: 'Photo descriptions'
};
type Faq = { question: string; answer: string };
const LIST: CarField[] = ['highlights', 'good_for', 'included', 'requirements'];
const whenLong = (iso: string | null) => (iso ? new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Toronto', dateStyle: 'medium', timeStyle: 'short' }).format(new Date(iso)) : '');
function toText(f: CarField, v: unknown): string {
  if (LIST.includes(f)) return ((v as string[] | undefined) ?? []).join('\n');
  if (f === 'faq') return ((v as Faq[] | undefined) ?? []).map((q) => `${q.question} | ${q.answer}`).join('\n');
  if (f === 'alt_texts') return Object.entries((v as Record<string, string> | undefined) ?? {}).map(([k, x]) => `${k}: ${x}`).join('\n');
  return String(v ?? '');
}
function fromText(f: CarField, t: string): unknown {
  const lines = t.split('\n').map((x) => x.trim()).filter(Boolean);
  if (LIST.includes(f)) return lines;
  if (f === 'faq') return lines.map((x) => x.split('|')).filter((x) => x[0]?.trim() && x[1]?.trim()).map(([q, a]) => ({ question: q!.trim(), answer: a!.trim() }));
  if (f === 'alt_texts') return Object.fromEntries(lines.map((x) => [x.slice(0, x.indexOf(':')).trim(), x.slice(x.indexOf(':') + 1).trim()]).filter(([k, x]) => k && x));
  return t.trim();
}
export function CarCopyView({ d, slug, ctx }: { d: CarCopyData | null; slug?: string | null; ctx: ClientCtx }) {
  const { fn } = useCall();
  const { pending, run } = useRun();
  const [editing, setEditing] = useState<CarField | null>(null);
  const [text, setText] = useState('');
  const [msg, setMsg] = useState<Res>(null);
  if (!d) return null;
  const paths = slug ? [`/cars/${slug}`] : [];
  const go = (action: 'car_copy_edit' | 'car_copy_regenerate', p: Record<string, unknown>, ok: string) => run(async () => {
    const r = await fn('seoAct', { action, p: { vehicle: d.vehicle_id, ...p }, refresh: paths });
    setMsg(r.ok ? { ok: true, text: ok } : { ok: false, text: r.message });
    if (r.ok) { setEditing(null); ctx.reload(); }
  });
  const status = !d.eligible ? (d.is_sample ? 'A sample car: its copy is not written (it is not shown to search engines).' : 'No listing yet: the copy is written once the car has one.')
    : d.status === 'published' && d.source === 'ai' ? `Written by Workers AI${d.generated_at ? ` on ${whenLong(d.generated_at)}` : ''} and published. Nothing to review.`
    : d.status === 'published' && d.source === 'claude-batch' ? `Written by the daily Claude batch${d.generated_at ? ` on ${whenLong(d.generated_at)}` : ''}, checked and published. Nothing to review.`
    : d.status === 'failed' ? `The last rewrite did not pass the checks; the page keeps its current text, and it is tried again ${d.next_attempt_at ? `after ${whenLong(d.next_attempt_at)}` : 'later'}.`
    : d.source === 'template' ? 'A plain copy from the facts is live while the written copy is prepared (by the next daily batch).'
    : 'Being written now.';
  const copy = d.copy ?? {};
  return (
    <Section title="Copy (written automatically)" testID="car-copy">
      <Line>{status}</Line>
      {!d.up_to_date && d.eligible ? <Line muted>The car&apos;s facts changed since this text was written; a new version is on its way.</Line> : null}
      {d.problems.length > 0 && d.status === 'failed' ? <View><Line bold>What the checks found</Line>{d.problems.map((x) => <Line key={x}>{'•'} {x}</Line>)}</View> : null}
      {d.eligible ? CAR_FIELDS.map((f) => {
        const locked = d.locked.includes(f);
        return (
          <View key={f} style={s.field} testID={`cc-${f}`}>
            <Text style={[type.label, { fontSize: 15 }]}>{CAR_FIELD_LABEL[f]}</Text>
            {locked ? <Badge tone="muted" label="Locked: kept by every rewrite" /> : null}
            {editing === f ? (
              <Appear>
                <Field label={CAR_FIELD_LABEL[f]} multiline value={text} onChangeText={setText} help={LIST.includes(f) ? 'One a line.' : f === 'faq' ? 'One a line: question | answer.' : f === 'alt_texts' ? 'One a line: photo: description.' : undefined} />
                <Row style={{ flexWrap: 'wrap' }}>
                  <Button label="Save and lock" disabled={pending} onPress={() => go('car_copy_edit', { field: f, value: fromText(f, text) }, 'Saved and locked.')} testID={`cc-save-${f}`} />
                  <Button label="Cancel" variant="ghost" onPress={() => setEditing(null)} />
                </Row>
              </Appear>
            ) : (
              <>
                {LIST.includes(f) ? ((copy[f] as string[] | undefined) ?? []).map((x) => <Line key={x}>{'•'} {x}</Line>)
                  : f === 'faq' ? ((copy[f] as Faq[] | undefined) ?? []).map((q) => <Line key={q.question}><Text style={{ fontFamily: font.semi }}>{q.question}</Text> {q.answer}</Line>)
                  : f === 'alt_texts' ? Object.entries((copy[f] as Record<string, string> | undefined) ?? {}).map(([k, x]) => <Line key={k}><Text style={{ fontFamily: font.semi }}>{k.replace(/_/g, ' ')}</Text>: {x}</Line>)
                  : <Line>{String(copy[f] ?? '')}</Line>}
                <Row style={{ flexWrap: 'wrap' }}>
                  <Button label="Change" variant="outline" onPress={() => { setText(toText(f, copy[f])); setEditing(f); setMsg(null); }} />
                  {locked ? <Button label="Unlock" variant="outline" disabled={pending} onPress={() => go('car_copy_edit', { field: f, unlock: true }, 'Unlocked: the next version writes it again.')} testID={`cc-unlock-${f}`} /> : null}
                </Row>
              </>
            )}
          </View>);
      }) : null}
      {d.eligible ? <><Button label="Write again" variant="outline" disabled={pending} onPress={() => go('car_copy_regenerate', {}, 'Asked for: a new version is written in a minute or two.')} testID="cc-regenerate" /><Line muted>Locked fields are kept.</Line></> : null}
      <Msg r={msg} />
    </Section>
  );
}
export const CarCopyPanel: ClientComp<{ d: CarCopyData | null; slug?: string | null }> = ({ p, ctx }) => <CarCopyView d={p.d} slug={p.slug} ctx={ctx} />;

// ---------------------------------------------------------------- vehicles/Registration.tsx
type RegistrationData = { vehicle_id: string; vin: string | null; year: number | null; body_type: string | null; trim: string | null; permit_number: string | null; sticker_expires_on: string | null;
  ssc?: { number: string | null; issued_on: string | null; expires_on: string | null }; documents: Array<{ id: string; kind: string; title: string; created_at: string; by: string | null }> };
const KINDS: Array<[string, string]> = [['ownership_permit', 'Registration (ownership permit)'], ['safety_certificate', 'Safety Standards Certificate'], ['owner_insurance_proof', 'Owner’s insurance'], ['other', 'Other document']];

/** Upload one document of a car (vehicle-registration.ts uploadVehicleDocument), as the website's form sends it. */
export async function uploadDoc(fn: ReturnType<typeof useCall>['fn'], vehicle: string, kind: string, file: Picked, ssc?: { number: string; issued_on: string; expires_on: string }) {
  return fn('uploadVehicleDocument', { vehicle, kind, file: wire(file), ...(kind === 'safety_certificate' && ssc ? ssc : {}) });
}

export const Registration: ClientComp<{ d: RegistrationData }> = ({ p: { d }, ctx }) => {
  const { fn } = useCall();
  const [f, setF] = useState({ vin: d.vin ?? '', year: d.year ? String(d.year) : '', body_type: d.body_type ?? '', permit_number: d.permit_number ?? '', sticker_expires_on: d.sticker_expires_on ?? '' });
  const [msg, setMsg] = useState<Res>(null);
  const [kind, setKind] = useState('ownership_permit');
  const [file, setFile] = useState<Picked | null>(null);
  const [ssc, setSsc] = useState({ number: '', issued_on: '', expires_on: '' });
  const [up, setUp] = useState<Res>(null);
  const { pending, run } = useRun();
  const set = (k: keyof typeof f) => (v: string) => setF((x) => ({ ...x, [k]: v }));
  return (
    <Section title="Registration" testID="vehicle-registration">
      <Field label="VIN" value={f.vin} onChangeText={(v) => setF((x) => ({ ...x, vin: v.toUpperCase() }))} autoCapitalize="characters" autoCorrect={false} testID="reg-vin"
        help="Checked (17 characters, the check digit, not on another car) and decoded again for the body style and trim." />
      <VinScan prefix="reg" onVin={(vin) => setF((x) => ({ ...x, vin }))} />
      <Field label="Year" value={f.year} onChangeText={set('year')} keyboardType="number-pad" testID="reg-year" />
      <Field label="Body style" value={f.body_type} onChangeText={set('body_type')} help={d.trim ? `Trim: ${d.trim}` : undefined} testID="reg-body_type" />
      <Field label="Ontario permit number" value={f.permit_number} onChangeText={set('permit_number')} testID="reg-permit_number" />
      <DateOpt label="Plate sticker expires" value={f.sticker_expires_on} onChange={set('sticker_expires_on')} hint="Fleet gets a task 30 and 7 days before." testID="reg-sticker_expires_on" />
      <Button label={pending ? 'Saving' : 'Save the registration'} busy={pending} testID="reg-save" onPress={() => run(async () => {
        setMsg(null);
        const r = await fn<{ vin_changed: boolean; decoded: boolean }>('saveRegistration', { vehicle_id: d.vehicle_id, ...f });
        setMsg(r.ok ? { ok: true, text: r.data.vin_changed ? `Saved. The VIN changed${r.data.decoded ? ' and was decoded again' : ''}.` : 'Saved.' } : { ok: false, text: r.message });
        if (r.ok) ctx.reload();
      })} />
      <Msg r={msg} />
      <Text accessibilityRole="header" style={[type.h3, { marginVertical: space.sm }]}>Documents</Text>
      {d.documents.length ? <View testID="reg-docs">{newestFirst(d.documents, 'created_at').map((x) => (
        <Pressable key={x.id} accessibilityRole="link" onPress={() => ctx.open(`/admin/documents/${x.id}`)} style={{ minHeight: TOUCH, justifyContent: 'center' }}>
          <Text style={type.small}><Text style={{ color: color.red, fontFamily: font.semi }}>{x.title}</Text> ({new Date(x.created_at).toLocaleDateString('en-CA', { timeZone: 'America/Toronto' })}{x.by ? `, ${x.by}` : ''})</Text>
        </Pressable>))}</View> : <Line muted>No document on the car yet.</Line>}
      <Select label="Document" value={kind} options={KINDS} onChange={setKind} testID="reg-doc-kind" />
      <PhotoPick label="Photo or PDF" file={file} onPick={setFile} testID="reg-doc-file" />
      {kind === 'safety_certificate' ? <>
        <Field label="Certificate number" value={ssc.number} onChangeText={(v) => setSsc((x) => ({ ...x, number: v }))} testID="reg-ssc-number" />
        <DateOpt label="Issued on" value={ssc.issued_on} onChange={(v) => setSsc((x) => ({ ...x, issued_on: v }))} testID="reg-ssc-issued" />
        <DateOpt label="Expires on" value={ssc.expires_on} onChange={(v) => setSsc((x) => ({ ...x, expires_on: v }))} hint="Fleet gets a task 30 and 7 days before." testID="reg-ssc-expires" />
      </> : null}
      {d.ssc?.expires_on ? <Line>Safety Standards Certificate{d.ssc.number ? ` ${d.ssc.number}` : ''}: issued {d.ssc.issued_on ?? 'date not recorded'}, expires {d.ssc.expires_on}.</Line> : null}
      <Button label="Upload" variant="dark" disabled={pending} testID="reg-doc-upload" onPress={() => run(async () => {
        setUp(null);
        if (!file) { setUp({ ok: false, text: 'Choose the file first.' }); return; }
        const r = await uploadDoc(fn, d.vehicle_id, kind, file, ssc);
        setUp(r.ok ? { ok: true, text: 'Uploaded.' } : { ok: false, text: r.message });
        if (r.ok) { setFile(null); ctx.reload(); }
      })} />
      <Msg r={up} />
      <Button label="Upload registrations for many cars" variant="ghost" onPress={() => ctx.open('/admin/ownership-documents')} testID="reg-many-link" />
    </Section>
  );
};

// ---------------------------------------------------------------- supply/DeleteCar.tsx
type Removed = { booking_number: string; status: string; text: string };
export const DeleteCar: ClientComp<{ vehicleId: string; name: string; plate: string | null; blockers: string[]; removes?: Removed[] }> = ({ p: { vehicleId, name, plate, blockers, removes = [] }, ctx }) => {
  const { fn } = useCall();
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const { pending, run } = useRun();
  if (blockers.length) return <Line muted>Delete is not possible: this car has {blockers.join(', ')}. Retire it instead; its history stays. If the bookings are only tests, mark each one as a test on its booking page and the car can be deleted with them.{removes.length ? ` Requests that never confirmed (${removes.map((r) => r.booking_number).join(', ')}) do not stop a delete.` : ''}</Line>;
  return (
    <>
      <Button label="Delete this car" variant="danger" testID="vehicle-delete" onPress={() => { setErr(null); setOpen(true); }} />
      <Sheet open={open} title={`Delete ${name}`} onClose={() => setOpen(false)}>
        <Line>The car, its listing, rates, photos and calendar blocks are deleted for good. Nothing about money is tied to it. This cannot be undone.</Line>
        {removes.length > 0 ? <View testID="vehicle-delete-removes"><Line>These are booking requests that never confirmed or took money, or bookings marked as tests. They are removed with the car (a copy is kept in the archive of deleted requests); the renters stay on file:</Line>
          {removes.map((r) => <Line key={r.booking_number}>{'•'} {r.text}</Line>)}</View> : null}
        <Field label={`Type the plate${plate ? ` (${plate})` : ''} or the name (${name}) to confirm`} value={typed} onChangeText={setTyped} autoCorrect={false} autoCapitalize="none" error={err} testID="vehicle-delete-confirm" />
        <Button label={pending ? 'Deleting' : 'Delete for good'} variant="danger" busy={pending} disabled={!typed.trim()} hint={!typed.trim() ? 'Type the plate or the name above first' : undefined} testID="vehicle-delete-submit"
          onPress={() => run(async () => {
            const r = await fn('deleteVehicle', { vehicle: vehicleId, confirm: typed });
            if (!r.ok) { setErr(r.message); return; }
            setOpen(false);
            ctx.open('/admin/vehicles?deleted=1');
          })} />
        <Button label="Cancel" variant="ghost" onPress={() => setOpen(false)} />
      </Sheet>
    </>
  );
};

export const DeleteSampleCars: ClientComp<{ count: number }> = ({ p: { count }, ctx }) => {
  const { fn } = useCall();
  const [typed, setTyped] = useState('');
  const [res, setRes] = useState<(Res & { kept?: Array<{ name: string; why: string }> }) | null>(null);
  const { pending, run } = useRun();
  return (
    <View testID="delete-samples">
      <Line>Deletes each of the {count} sample cars that has nothing tied to money (no confirmed or paid booking, payment, issued invoice, statement or stored document).</Line>
      <Field label="Type DELETE SAMPLE CARS to confirm" value={typed} onChangeText={setTyped} autoCapitalize="characters" autoCorrect={false} testID="delete-samples-confirm" />
      <Msg r={res} />
      {res?.kept?.length ? <View testID="delete-samples-kept">{res.kept.map((k) => <Line key={k.name}>{'•'} {k.name}: kept ({k.why})</Line>)}</View> : null}
      <Button label={pending ? 'Deleting' : 'Delete all sample cars'} variant="danger" busy={pending} disabled={!typed.trim()} hint={!typed.trim() ? 'Type DELETE SAMPLE CARS above first' : undefined} testID="delete-samples-submit"
        onPress={() => run(async () => {
          const r = await fn<{ deleted: number; kept: Array<{ name: string; why: string }>; files: number; requests_removed: Array<{ booking_number: string }> }>('deleteSampleCars', { confirm: typed });
          if (!r.ok) { setRes({ ok: false, text: r.message }); return; }
          const n = r.data.requests_removed?.length ?? 0;
          setRes({ ok: true, text: `${r.data.deleted} sample car${r.data.deleted === 1 ? '' : 's'} deleted, ${r.data.files} photo file${r.data.files === 1 ? '' : 's'} removed${n ? `, ${n} booking request${n === 1 ? '' : 's'} that never confirmed removed with them` : ''}.`, kept: r.data.kept });
          ctx.reload();
        })} />
    </View>
  );
};

// ---------------------------------------------------------------- vehicle-page/HashTab.tsx
const HASH_TAB: Record<string, string> = { maintenance: 'maintenance', rates: 'rates', fees: 'rates', listing: 'listing', documents: 'records', records: 'records', calendar: 'calendar', profit: 'profit' };
export const HashTab: ClientComp<{ tabs: string[]; current: string }> = ({ p: { tabs, current }, ctx }) => {
  useEffect(() => {
    const [base, hash] = ctx.path.split('#');
    const t = hash ? HASH_TAB[hash] : undefined;
    if (!t || !tabs.includes(t) || t === current) return;
    const [path, query = ''] = (base ?? '').split('?');
    const q = new URLSearchParams(query); q.set('tab', t);
    ctx.open(`${path}?${q.toString()}`);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tabs, current]);
  return null;
};

// ---------------------------------------------------------------- onboarding/MakeAgain.tsx
export const MakeAgain: ClientComp<{ vehicleId: string; name: string; refresh: string[] }> = ({ p: { vehicleId, name, refresh }, ctx }) => {
  const { fn } = useCall();
  const { pending, run } = useRun();
  const [msg, setMsg] = useState<Res>(null);
  const [discard, setDiscard] = useState(false);
  return (
    <View>
      <Button label={pending ? 'Making' : 'Make again'} variant="outline" busy={pending} hint={`Make the government forms of the ${name} again`} testID="government-forms-make-again"
        onPress={() => run(async () => {
          const r = await fn<{ made: number; kept?: number; discarded?: number; forms: Array<{ form_code: string; made: boolean; why?: string }> }>('governmentFormsMakeAgain', { vehicle: vehicleId, refresh, discard });
          if (r.ok) {
            const kept = r.data.forms.filter((f) => !f.made).map((f) => `${f.form_code} (${(f.why ?? '').replace(/^kept: /, '')})`);
            setMsg({ ok: true, text: `Made again: ${r.data.made}.${kept.length ? ` Kept: ${kept.join(', ')}.` : ''}${r.data.discarded ? ` Values changed by hand discarded: ${r.data.discarded}.` : r.data.kept ? ` Values changed by hand kept: ${r.data.kept}.` : ''}` });
            ctx.reload();
          } else setMsg({ ok: false, text: r.message });
        })} />
      <Check label="Discard the values changed by hand" on={discard} onChange={setDiscard} testID="government-forms-discard" />
      <Msg r={msg} />
    </View>
  );
};

// ---------------------------------------------------------------- profit-extras/RepairCostForm.tsx
const UPKEEP: Array<[string, string]> = [['engine', 'Engine'], ['transmission', 'Transmission'], ['shocks', 'Shocks and struts'], ['rustproofing', 'Rustproofing'],
  ['refurbishment', 'Refurbishment not part of a claim'], ['tires', 'Tires'], ['brakes', 'Brakes'], ['oil_change', 'Oil changes'], ['ball_joints', 'Ball joints']];
const PAID_BY: Array<[string, string]> = [['company', 'CarmaCars'], ['owner', 'The owner'], ['insurer', 'The insurer']];
type Repair = { id: string; vehicle_id: string | null; claim_id: string | null; on_date: string | null; vendor: string | null; description: string; cents: number; tax_cents: number; paid_by: string; receipt?: unknown };
export const RepairCostForm: ClientComp<{ vehicleId?: string | null; claimId?: string | null; partners: Array<{ id: string; name: string }>; claims?: Array<{ id: string; claim_number: string }> | null;
  cars?: Array<{ id: string; name: string }> | null; edit?: Repair & { vendor_partner_id?: string | null }; refresh: string[] }> = ({ p: { vehicleId, claimId, partners, claims, cars, edit, refresh }, ctx }) => {
  const { fn } = useCall();
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({ vehicle_id: edit?.vehicle_id ?? vehicleId ?? '', claim_id: edit?.claim_id ?? claimId ?? '', spent_on: edit?.on_date ?? '', vendor_partner_id: '',
    vendor_name: edit?.vendor ?? '', description: edit?.description ?? '', amount: edit ? (edit.cents / 100).toFixed(2) : '', tax: edit ? (edit.tax_cents / 100).toFixed(2) : '', paid_by: edit?.paid_by ?? 'company', cost_type: '' });
  const [file, setFile] = useState<Picked | null>(null);
  const [msg, setMsg] = useState<Res>(null);
  const { pending, run } = useRun();
  const set = (k: keyof typeof f) => (v: string) => setF((x) => ({ ...x, [k]: v }));
  const cents = (v: string) => Math.round(Number(v.replace(/[$,\s]/g, '') || '0') * 100);
  const save = () => run(async () => {
    setMsg(null);
    if (!f.vehicle_id && !f.claim_id) { setMsg({ ok: false, text: 'Choose the car.' }); return; }
    if (!Number.isFinite(cents(f.amount)) || !f.amount) { setMsg({ ok: false, text: 'Enter the amount.' }); return; }
    let receipt_path: string | null = null;
    if (file) {
      const j = (await fn<never>('receiptUpload', { vehicle: f.vehicle_id, file: wire({ ...file, name: 'receipt.jpg' }) })) as unknown as { ok?: boolean; path?: string; message?: string };
      if (!j?.ok || !j.path) { setMsg({ ok: false, text: j?.message ?? 'The receipt could not be uploaded.' }); return; }
      receipt_path = j.path;
    }
    const r = await fn('staffDo', { action: 'repair_cost_save', refresh, p: { id: edit?.id, vehicle_id: f.vehicle_id || null, claim_id: f.claim_id || null, spent_on: f.spent_on || null,
      vendor_partner_id: f.vendor_partner_id || null, vendor_name: f.vendor_partner_id ? null : f.vendor_name, description: f.description, amount_cents: cents(f.amount), tax_cents: cents(f.tax),
      paid_by: f.paid_by, receipt_path, ...(f.cost_type ? { cost_type: f.cost_type } : {}) } });
    if (!r.ok) { setMsg({ ok: false, text: r.message }); return; }
    setOpen(false); setFile(null); setMsg({ ok: true, text: 'Saved.' });
    ctx.reload();
  });
  const id = edit?.id ?? 'new';
  if (!open) return (
    <View>
      <Button label={edit ? 'Change' : 'Add a repair cost'} variant={edit ? 'outline' : 'primary'} onPress={() => setOpen(true)} testID={`rc-open-${id}`} />
      {msg?.ok ? <Text accessibilityLiveRegion="polite" style={type.small}>{msg.text}</Text> : null}
    </View>);
  return (
    <Appear>
      <View testID={`rc-form-${id}`}>
        {cars && cars.length > 0 && !vehicleId ? <CarPick label="Car" value={f.vehicle_id} none="Choose" options={cars.map((c) => [c.id, c.name] as const)} onChange={set('vehicle_id')} /> : null}
        <DateOpt label="Date (empty: today)" value={f.spent_on} onChange={set('spent_on')} />
        <Select label="Shop (a partner)" value={f.vendor_partner_id} none="Another vendor (type it)" options={partners.map((x) => [x.id, x.name] as const)} onChange={set('vendor_partner_id')} />
        {!f.vendor_partner_id ? <Field label="Vendor" value={f.vendor_name} onChangeText={set('vendor_name')} testID="rc-vendor" /> : null}
        <Field label="What was done" value={f.description} onChangeText={set('description')} testID="rc-description" />
        <Field label="Amount before tax ($)" value={f.amount} onChangeText={set('amount')} keyboardType="decimal-pad" testID="rc-amount" />
        <Field label="Tax ($)" value={f.tax} onChangeText={set('tax')} keyboardType="decimal-pad" />
        <Select label="Paid by" value={f.paid_by} options={PAID_BY} onChange={set('paid_by')} testID="rc-paid-by" />
        <Select label="Upkeep type (fleet lease cars)" value={f.cost_type} none="Not an upkeep cost" options={UPKEEP} onChange={set('cost_type')} testID="rc-cost-type" />
        {claims && claims.length > 0 && !claimId ? <Select label="Claim" value={f.claim_id} none="None" options={claims.map((c) => [c.id, c.claim_number] as const)} onChange={set('claim_id')} /> : null}
        <PhotoPick label={`Receipt (photo or PDF)${edit?.receipt ? ': a new one replaces it' : ''}`} file={file} onPick={setFile} />
        {msg && !msg.ok ? <Msg r={msg} /> : null}
        <Button label={pending ? 'Saving' : 'Save the repair cost'} busy={pending} onPress={save} testID="rc-save" />
        <Button label="Cancel" variant="ghost" onPress={() => setOpen(false)} />
      </View>
    </Appear>
  );
};

// ---------------------------------------------------------------- handover/OwnerHandoffForm.tsx (and PhotoPicker.tsx)
type Shot = { bucket: string; path: string; angle: string | null; name: string };
const FUEL_LEVELS: ReadonlyArray<readonly [string, number]> = [['Full', 100], ['7/8', 88], ['3/4', 75], ['5/8', 63], ['1/2', 50], ['3/8', 38], ['1/4', 25], ['1/8', 13], ['Empty', 0]];
function PhotoPicker({ scope, id, photos, onChange, onBusy, max = 40, label = 'Photos of the car', testId = 'photo-picker' }: {
  scope: string; id: string; photos: Shot[]; onChange: (p: Shot[]) => void; onBusy?: (n: number) => void; max?: number; label?: string; testId?: string }) {
  const { fn } = useCall();
  const [busy, setBusy0] = useState(0);
  const setBusy = (f: (n: number) => number) => setBusy0((n) => { const v = f(n); onBusy?.(v); return v; });
  const [err, setErr] = useState<string | null>(null);
  const add = async (camera: boolean) => {
    const r = await pickPhotos({ camera, many: true, limit: Math.max(1, max - photos.length) });
    if (!r.ok) { if (r.text) setErr(r.text); return; }
    setErr(null);
    const list = r.files.slice(0, Math.max(0, max - photos.length));
    setBusy((n) => n + list.length);
    const got: Shot[] = [];
    const failed: string[] = [];
    await Promise.all(list.map(async (x) => {
      try {
        const j = (await fn<never>('handoverPhoto', { scope, id, file: wire({ ...x, name: 'photo.jpg' }) })) as unknown as { ok?: boolean; bucket?: string; path?: string; message?: string };
        if (!j?.ok || !j.path) throw new Error(j?.message ?? 'The photo could not be uploaded.');
        got.push({ bucket: j.bucket ?? 'condition-photos', path: j.path, angle: null, name: x.name });
      } catch (e) { failed.push(`${x.name || 'A file'}: ${e instanceof Error ? e.message : 'it could not be uploaded.'}`); }
      finally { setBusy((n) => n - 1); }
    }));
    onChange([...photos, ...got]);
    if (failed.length) setErr(`${failed.length} not added. ${failed.join(' ')}`);
  };
  return (
    <View testID={testId}>
      <Text style={[type.label, { marginBottom: space.xs }]}>{label}</Text>
      <Row style={{ flexWrap: 'wrap' }}>
        <Button label="Take photos" variant="outline" onPress={() => void add(true)} testID={`${testId}-input`} />
        <Button label="From photos" variant="outline" onPress={() => void add(false)} />
      </Row>
      <Line muted>Pick many at once from the camera roll or Files (photos or PDF scans), or take them now. {photos.length ? `${photos.length} added.` : ''}{busy ? ` Uploading ${busy}.` : ''}</Line>
      {photos.map((x, i) => (
        <View key={x.path} style={s.field}>
          <Text style={type.small}>{x.name || `Photo ${i + 1}`}</Text>
          <Select label={`Angle of ${x.name || `photo ${i + 1}`}`} value={x.angle ?? ''} none="Angle (optional)" options={ANGLES} onChange={(v) => onChange(photos.map((y) => (y.path === x.path ? { ...y, angle: v || null } : y)))} />
          <Button label="Remove" variant="outline" onPress={() => onChange(photos.filter((y) => y.path !== x.path))} />
        </View>))}
      <Line bold>Suggested angles</Line>
      <View accessibilityRole="list">{ANGLES.map(([k, l]) => <Text key={k} style={type.small}>{l}</Text>)}</View>
      {err ? <Notice tone="bad">{err}</Notice> : null}
    </View>
  );
}
export const OwnerHandoffForm: ClientComp<{ vehicleId: string; addTo?: string; refresh?: string[] }> = ({ p: { vehicleId, addTo, refresh = [] }, ctx }) => {
  const { fn } = useCall();
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState<'pickup_from_owner' | 'return_to_owner'>('pickup_from_owner');
  const now = useMemo(() => torontoNow(), []);
  const [day, setDay] = useState(now.day);
  const [time, setTime] = useState(now.time);
  const [km, setKm] = useState('');
  const [fuel, setFuel] = useState('');
  const [notes, setNotes] = useState('');
  const [photos, setPhotos] = useState<Shot[]>([]);
  const [busy, setBusy] = useState(0);
  const [msg, setMsg] = useState<Res>(null);
  const { pending, run } = useRun();
  const save = () => run(async () => {
    const ph = photos.map(({ bucket, path, angle }) => ({ bucket, path, angle }));
    const r = await fn('staffDo', { action: 'owner_handoff_save', refresh, p: addTo ? { vehicle: vehicleId, id: addTo, photos: ph, notes }
      : { vehicle: vehicleId, kind, at: day ? torontoInstant(day, time) : null, odometer_km: km.replace(/[\s,]/g, '') || null, fuel_pct: fuel || null, notes, photos: ph } });
    setMsg(r.ok ? { ok: true, text: 'Saved.' } : { ok: false, text: r.message });
    if (r.ok) { setPhotos([]); setNotes(''); ctx.reload(); }
  });
  return (
    <View testID={addTo ? 'owner-handoff-add' : 'owner-handoff-new'}>
      <Button label={addTo ? 'Add photos' : 'Record an owner handoff'} variant={addTo ? 'ghost' : 'outline'} onPress={() => setOpen(!open)} />
      {open ? <Appear>
        {!addTo ? <>
          <Select label="What" value={kind} options={[['pickup_from_owner', 'Pickup from owner'], ['return_to_owner', 'Return to owner']]} onChange={(v) => setKind(v as typeof kind)} />
          <Row><WhenField label="When" mode="date" value={day} onChange={setDay} /><WhenField label="Time" mode="time" value={time} onChange={setTime} /></Row>
          <Field label="Odometer (km)" value={km} onChangeText={setKm} keyboardType="number-pad" />
          <Select label="Fuel" value={fuel} none="Not given" options={FUEL_LEVELS.map(([l, p]) => [String(p), l] as const)} onChange={setFuel} />
        </> : null}
        <PhotoPicker scope="owner-handoff" id={vehicleId} photos={photos} onChange={setPhotos} onBusy={setBusy} max={60} testId={addTo ? `ohf-photos-${addTo}` : `ohf-photos-${vehicleId}`} />
        <Field label="Notes" multiline maxLength={2000} value={notes} onChangeText={setNotes} />
        <Msg r={msg} />
        <Button label={pending ? 'Saving' : 'Save'} busy={pending} disabled={busy > 0 || (!!addTo && !photos.length)} hint={!!addTo && !photos.length ? 'Add the photos first' : undefined} onPress={save} />
      </Appear> : null}
    </View>
  );
};

// ---------------------------------------------------------------- maintenance/RecordService.tsx
type Status = 'overdue' | 'due_soon' | 'unknown' | 'ok' | 'none' | 'off';
type Season = 'summer' | 'all_season' | 'winter' | 'all_weather';
type Payer = 'company' | 'owner' | 'claim' | 'renter' | 'none';
type Item = { code: string; label: string; kind: 'interval' | 'record' | 'expiry' | 'tires' | 'seasonal'; interval_months: number | null; active: boolean; status: Status };
type CarMaintenance = { vehicle_id: string; name: string; plate: string | null; supply_type: string; today: string; current_km: number | null; items: Item[];
  tire_sets: Array<{ id: string; season: Season; brand: string | null; storage_location: string | null; on_car: boolean; retired_on: string | null }>;
  payers: Array<[Payer, string]>; default_payer: Payer; claims: Array<{ id: string; claim_number: string; status: string }>;
  bookings: Array<{ id: string; booking_number: string; pickup_at: string; return_at: string }>; limit_cents: number | null; hst_bps: number };
type Extra = { expires_on?: string; tread_mm?: string; tire_set_id?: string; store_removed_at?: string; new_tires?: boolean; season?: Season; size?: string; brand?: string; made_on?: string };
const STATUS_LABEL: Record<Status, string> = { overdue: 'Overdue', due_soon: 'Due soon', unknown: 'Unknown', ok: 'OK', none: 'No schedule', off: 'Off' };
const STATUS_TONE: Record<Status, 'red' | 'dark' | 'muted'> = { overdue: 'red', due_soon: 'dark', unknown: 'muted', ok: 'muted', none: 'muted', off: 'muted' };
const SEASON_LABEL: Record<Season, string> = { summer: 'Summer', all_season: 'All-season', winter: 'Winter', all_weather: 'All-weather' };
const SEASONS = (Object.keys(SEASON_LABEL) as Season[]).map((k) => [k, SEASON_LABEL[k]] as const);
const hstOf = (costCents: number, bps = 1300) => Math.round((costCents * bps) / 10000);
const kmText = (n: number | null | undefined) => (n === null || n === undefined ? '' : `${Math.round(n).toLocaleString('en-CA')} km`);
const preselect = (items: Array<Pick<Item, 'code' | 'status'>>, only?: string[]) => (only?.length ? items.filter((i) => only.includes(i.code)).map((i) => i.code) : items.filter((i) => i.status === 'overdue' || i.status === 'due_soon').map((i) => i.code));
function billingWords(payer: Payer, billed: boolean, totalCents: number, limitCents: number | null, supply: string): string {
  if (payer === 'none' || totalCents === 0) return 'No bill: the service is recorded and the timers reset.';
  if (payer === 'owner' && supply === 'partner') return 'The partner pays the shop directly: nothing is billed here.';
  if (!billed) return 'Recorded now, billed later: press Bill now on the record when the bill comes in.';
  if (limitCents !== null && totalCents > limitCents) return 'Above your single limit: the service is recorded and an Admin bills it.';
  return { company: 'Entered as a company expense under the matching service category.', owner: 'Deducted from the owner\'s next statement as an owner cost (owner agreement 11.1).',
    claim: 'Added to the claim as a repair cost.', renter: 'Charged to the renter at cost on the booking, as a post-rental charge.', none: '' }[payer];
}
const dollars = (c: number) => (c / 100).toFixed(2);
const centsOf = (v: string) => { const n = Number(v.replace(/[$,\s]/g, '')); return Number.isFinite(n) && v.trim() !== '' ? Math.round(n * 100) : null; };

export const RecordService: ClientComp<{ vehicleId: string; car?: CarMaintenance | null; label?: string; only?: string[]; variant?: 'primary' | 'ghost'; testId?: string; autoOpen?: boolean }> = ({ p, ctx }) => {
  const { vehicleId, car: given, label = 'Record a service', only, variant = 'primary', testId = 'record-service', autoOpen = false } = p;
  const { fn } = useCall();
  const [car, setCar] = useState<CarMaintenance | null>(given ?? null);
  const { pending, run } = useRun();
  const [err, setErr] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [shown, setShown] = useState(false);
  const [picked, setPicked] = useState<string[]>([]);
  const [extra, setExtra] = useState<Record<string, Extra>>({});
  const [receipt, setReceipt] = useState<Picked | null>(null);
  const [f, setF] = useState({ done_on: '', odometer: '', shop: '', cost: '', hst: '', hstTouched: false, payer: '' as Payer | '', billed: true, claim_id: '', booking_id: '', notes: '' });
  const begin = (c: CarMaintenance) => {
    setCar(c);
    setPicked(preselect(c.items.filter((i) => i.active), only));
    setExtra({}); setReceipt(null);
    setF({ done_on: c.today, odometer: c.current_km ? String(c.current_km) : '', shop: '', cost: '', hst: '', hstTouched: false, payer: c.default_payer, billed: true, claim_id: '', booking_id: '', notes: '' });
    setErr(null); setDone(null);
    setShown(true);
  };
  const open = () => {
    if (given ?? car) { begin((given ?? car)!); return; }
    run(async () => {
      const r = await fn<CarMaintenance>('maintCar', { vehicle: vehicleId });
      if (!r.ok) { setErr(r.message); return; }
      begin(r.data);
    });
  };
  useEffect(() => { if (autoOpen) open(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [autoOpen]);
  const costC = centsOf(f.cost) ?? 0;
  const hstC = f.hstTouched ? centsOf(f.hst) ?? 0 : hstOf(costC, car?.hst_bps ?? 1300);
  const total = costC + hstC;
  const items = (car?.items ?? []).filter((i) => i.active);
  const kinds = new Set(items.filter((i) => picked.includes(i.code)).map((i) => i.kind));
  const otherSets = (car?.tire_sets ?? []).filter((t) => !t.on_car && !t.retired_on);
  const ex = (code: string) => extra[code] ?? {};
  const setEx = (code: string, v: Extra) => setExtra((x) => ({ ...x, [code]: { ...x[code], ...v } }));
  const toggle = (code: string, on: boolean) => setPicked((x) => (on ? [...x, code] : x.filter((y) => y !== code)));
  const payer = (f.payer || car?.default_payer) as Payer;
  const submit = () => {
    if (!car) return;
    if (!picked.length) { setErr('Tick what was done (at least one item).'); return; }
    const payload = {
      vehicle_id: car.vehicle_id, done_on: f.done_on, odometer_km: f.odometer ? Number(f.odometer.replace(/\D/g, '')) : null, shop: f.shop, notes: f.notes,
      cost_cents: costC, hst_cents: hstC, payer: f.payer || car.default_payer, billed: f.billed,
      claim_id: f.payer === 'claim' ? f.claim_id : null, booking_id: f.payer === 'renter' ? f.booking_id : null,
      items: picked.map((code) => {
        const it = items.find((i) => i.code === code)!; const e = ex(code);
        return {
          code,
          expires_on: it.kind === 'expiry' ? e.expires_on || null : null,
          tread_mm: it.kind === 'tires' && !e.new_tires ? e.tread_mm || null : null,
          tire_set_id: it.kind === 'seasonal' ? e.tire_set_id || null : null,
          store_removed_at: it.kind === 'seasonal' ? e.store_removed_at || null : null,
          new_set: it.kind === 'tires' && e.new_tires ? { season: e.season ?? 'all_season', size: e.size ?? '', brand: e.brand ?? '', tread_mm: e.tread_mm ?? '', made_on: e.made_on ?? '' } : undefined
        };
      })
    };
    run(async () => {
      const r = await fn<{ id: string; billing_status: string }>('recordService', { p: payload, receipt: receipt ? wire({ ...receipt, name: 'receipt.jpg' }) : undefined });
      if (!r.ok) { setErr(r.message); return; }
      setDone(r.data.billing_status === 'needs_admin' ? 'Recorded. An Admin bills it (above your single limit).' : 'Recorded. The timers are reset.');
      setShown(false);
      ctx.reload();
    });
  };
  return (
    <>
      <Button label={pending && !car ? 'Opening' : label} variant={variant === 'primary' ? 'primary' : 'outline'} disabled={pending} onPress={open} testID={testId} />
      {done ? <Text accessibilityLiveRegion="polite" style={type.small} testID={`${testId}-done`}>{done}</Text> : null}
      {!car && err ? <Notice tone="bad">{err}</Notice> : null}
      <Sheet open={!!car && shown} title={`Record a service${car ? `: ${car.name}${car.plate ? ` ${car.plate}` : ''}` : ''}`} onClose={() => setShown(false)}>
        {car ? <View testID={`${testId}-form`}>
          <Text style={[type.label, { marginBottom: space.xs }]}>What was done</Text>
          {items.map((i) => (
            <View key={i.code}>
              <Row><View style={{ flex: 1 }}><Check label={i.label} on={picked.includes(i.code)} onChange={(v) => toggle(i.code, v)} /></View><Badge tone={STATUS_TONE[i.status]} label={STATUS_LABEL[i.status]} /></Row>
              {picked.includes(i.code) && i.kind === 'expiry' ? <View style={s.sub}><DateOpt label="New expiry date" value={ex(i.code).expires_on ?? ''} onChange={(v) => setEx(i.code, { expires_on: v })} hint={`Empty: ${i.interval_months ?? 12} months from the service date.`} /></View> : null}
              {picked.includes(i.code) && i.kind === 'tires' ? <View style={s.sub}>
                <Check label="New tires put on (the old set is retired)" on={Boolean(ex(i.code).new_tires)} onChange={(v) => setEx(i.code, { new_tires: v })} />
                {ex(i.code).new_tires ? <>
                  <Select label="Kind" value={ex(i.code).season ?? 'all_season'} options={SEASONS} onChange={(v) => setEx(i.code, { season: v as Season })} />
                  <Field label="Size" value={ex(i.code).size ?? ''} placeholder="225/45R17" onChangeText={(v) => setEx(i.code, { size: v })} />
                  <Field label="Brand and model" value={ex(i.code).brand ?? ''} onChangeText={(v) => setEx(i.code, { brand: v })} />
                  <Field label="Tread depth (mm)" keyboardType="decimal-pad" value={ex(i.code).tread_mm ?? ''} onChangeText={(v) => setEx(i.code, { tread_mm: v })} />
                  <DateOpt label="Made (DOT date)" value={ex(i.code).made_on ?? ''} onChange={(v) => setEx(i.code, { made_on: v })} />
                </> : <Field label="Tread depth measured (mm)" keyboardType="decimal-pad" value={ex(i.code).tread_mm ?? ''} onChangeText={(v) => setEx(i.code, { tread_mm: v })} />}
              </View> : null}
              {picked.includes(i.code) && i.kind === 'seasonal' ? <View style={s.sub}>
                <Select label="Set that went on" value={ex(i.code).tire_set_id ?? ''} none={otherSets.length ? 'Choose the set' : 'No other set on file'}
                  options={otherSets.map((t) => [t.id, `${SEASON_LABEL[t.season]}${t.brand ? `, ${t.brand}` : ''}${t.storage_location ? ` (from ${t.storage_location})` : ''}`] as const)} onChange={(v) => setEx(i.code, { tire_set_id: v })} />
                <Line muted>Add a set under Tires first if it is not listed.</Line>
                <Field label="Where the removed set is stored" value={ex(i.code).store_removed_at ?? ''} onChangeText={(v) => setEx(i.code, { store_removed_at: v })} />
              </View> : null}
            </View>))}
          <WhenField label="Date done" mode="date" value={f.done_on} onChange={(v) => setF({ ...f, done_on: v > car.today ? car.today : v })} />
          <Field label="Odometer (km)" keyboardType="number-pad" value={f.odometer} onChangeText={(v) => setF({ ...f, odometer: v.replace(/[^\d]/g, '') })} help={`Now about ${kmText(car.current_km) || 'unknown'}. Empty: the reading of that day.`} testID={`${testId}-km`} />
          <Field label="Shop" value={f.shop} onChangeText={(v) => setF({ ...f, shop: v })} testID={`${testId}-shop`} />
          <Field label="Cost before HST ($)" keyboardType="decimal-pad" value={f.cost} onChangeText={(v) => setF({ ...f, cost: v })} testID={`${testId}-cost`} />
          <Field label="HST ($)" keyboardType="decimal-pad" value={f.hstTouched ? f.hst : costC ? dollars(hstC) : ''} onChangeText={(v) => setF({ ...f, hst: v, hstTouched: true })} help={`Worked out at ${(car.hst_bps / 100).toFixed(0)}%; change it to match the receipt.`} />
          <Select label="Who pays" value={payer} options={car.payers} onChange={(v) => setF({ ...f, payer: v as Payer })} testID={`${testId}-payer`} />
          {payer === 'claim' ? <Select label="Claim" value={f.claim_id} none={car.claims.length ? 'Choose the claim' : 'No open claim on this car'} options={car.claims.map((c) => [c.id, `${c.claim_number} (${c.status.replace(/_/g, ' ')})`] as const)} onChange={(v) => setF({ ...f, claim_id: v })} /> : null}
          {payer === 'renter' ? <Select label="Rental" value={f.booking_id} none={car.bookings.length ? 'Choose the rental' : 'No rental of this car yet'} options={car.bookings.map((b) => [b.id, `${b.booking_number}, ${b.pickup_at.slice(0, 10)} to ${b.return_at.slice(0, 10)}`] as const)} onChange={(v) => setF({ ...f, booking_id: v })} /> : null}
          <Check label="The bill is in: bill it now" on={f.billed} onChange={(v) => setF({ ...f, billed: v })} testID={`${testId}-billed`} />
          <PhotoPick label="Receipt (PDF or photo)" file={receipt} onPick={setReceipt} />
          <Field label="Notes" multiline value={f.notes} onChangeText={(v) => setF({ ...f, notes: v })} />
          <Text style={[type.small, { marginBottom: space.md }]} testID={`${testId}-summary`}>{billingWords(payer, f.billed, total, car.limit_cents, car.supply_type)}
            {total > 0 ? <> Total <Text style={{ fontFamily: font.semi, color: color.ink }}>${dollars(total)}</Text>.</> : null}{kinds.has('seasonal') || kinds.has('tires') ? ' The tire set on the car is updated.' : ''}</Text>
          {err ? <Notice tone="bad">{err}</Notice> : null}
          <Button label={pending ? 'Saving' : 'Record the service'} busy={pending} onPress={submit} testID={`${testId}-submit`} />
          <Button label="Cancel" variant="ghost" onPress={() => setShown(false)} />
        </View> : null}
      </Sheet>
    </>
  );
};

const s = StyleSheet.create({
  field: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: color.line, paddingTop: space.sm, marginTop: space.sm },
  sub: { paddingLeft: space.lg }
});
