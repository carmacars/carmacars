import { useState } from 'react';
import { View } from 'react-native';
import * as DocumentPicker from 'expo-document-picker';
import { useApp } from '@/app-state';
import { space } from '@/theme';
import { Button, Check, Chip, Field, Notice, Small, Wrap } from '@/ui/kit';
import { WhenField } from '@/ui/inputs';
import { useOwnerApi } from '@/ui/owner-docs';
import { VinScan } from '@/ui/vin-scan';
import { BOT_CHECK_FAILED, useBotCheck } from '@/ui/shell';
import { AVAILABILITY_WAYS, PARTNER_PORTAL } from '../../../../web/src/features/partner-portal/rules.ts';

// REQ-989 (6433): the partner desk's forms in the app, the website's features/partner-portal/PartnerForms.tsx. The same
// routes run the same server actions; the database checks the partner and its cars.
type R<T = unknown> = { ok: true; data: T } | { ok: false; code: string; message: string; fieldErrors?: Record<string, string> };
type Picked = { uri: string; name: string; type: string };
export const P = PARTNER_PORTAL;

function useSend() {
  const call = useOwnerApi();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const run = async <T,>(id: string, body: unknown, done?: (d: T) => void) => {
    setBusy(true); setErr(null);
    const r = (await call<T>(id, { body })) as R<T>;
    setBusy(false);
    if (r.ok) done?.(r.data); else setErr(r.message);
    return r.ok;
  };
  return { busy, err, run, setErr };
}
async function pick(types: string[]): Promise<Picked | null> {
  const r = await DocumentPicker.getDocumentAsync({ type: types, copyToCacheDirectory: true });
  const a = r.canceled ? null : r.assets?.[0];
  return a ? { uri: a.uri, name: a.name, type: a.mimeType ?? types[0]! } : null;
}

/** One car: plate or VIN, year, make, model, colour and prices. */
export function CarAdd({ onDone }: { onDone: () => void }) {
  const s = useSend();
  const [v, setV] = useState({ plate: '', vin: '', year: '', make: '', model: '', colour: '', daily: '', three_day: '', weekly: '', note: '' });
  const [added, setAdded] = useState<string | null>(null);
  const f = (k: keyof typeof v, label: string, o: { num?: boolean; caps?: boolean } = {}) => (
    <Field label={label} value={v[k]} onChangeText={(t) => setV({ ...v, [k]: t })} keyboardType={o.num ? 'decimal-pad' : 'default'} autoCapitalize={o.caps ? 'characters' : 'sentences'} testID={`pc-${k}`} />
  );
  if (added) return <View testID="partner-car-added"><Notice tone="ok">{`${added} is added. We review it, add the photos with you and tell you when it is listed.`}</Notice>
    <Wrap><Button label="Add another car" variant="outline" onPress={() => { setAdded(null); setV({ plate: '', vin: '', year: '', make: '', model: '', colour: '', daily: '', three_day: '', weekly: '', note: '' }); }} /><Button label="Back to your cars" variant="outline" onPress={onDone} /></Wrap></View>;
  const body = Object.fromEntries(Object.entries(v).filter(([, x]) => x.trim() !== ''));
  return (
    <View testID="partner-car-add">
      {s.err ? <Notice tone="bad">{s.err}</Notice> : null}
      {f('plate', 'Plate (optional)', { caps: true })}{f('vin', 'VIN (optional)', { caps: true })}
      {/* REQ-194: the VIN by camera or photo, as on every VIN field */}
      <VinScan prefix="pc" onVin={(vin) => setV((x) => ({ ...x, vin }))} />
      {f('year', 'Year', { num: true })}{f('make', 'Make')}{f('model', 'Model')}{f('colour', 'Colour (optional)')}
      {f('daily', 'Your price a day ($)', { num: true })}{f('three_day', 'A day for 3 days or more ($, optional)', { num: true })}{f('weekly', 'A day for a week or more ($, optional)', { num: true })}
      {f('note', 'Anything we should know (optional)')}
      <Button label={s.busy ? 'Adding' : P.addCar} busy={s.busy} onPress={() => void s.run<{ name: string }>('owner.partnerCarAdd', body, (d) => setAdded(d.name))} testID="partner-car-add-submit" />
    </View>
  );
}

/** A spreadsheet of cars (CSV) from the phone's files. */
export function CsvImport() {
  const { api } = useApp();
  const [busy, setBusy] = useState(false);
  const [res, setRes] = useState<R<{ added: number; rows: Array<{ row: number; ok: boolean; error?: string }> }> | null>(null);
  const send = async () => {
    const file = await pick(['text/csv', 'text/comma-separated-values', 'text/plain']);
    if (!file) return;
    setBusy(true);
    const r = (await api.form('owner.partnerCarsCsv' as never, () => { const fd = new FormData(); fd.append('file', file as unknown as Blob); return fd; })) as unknown as R<{ added: number; rows: Array<{ row: number; ok: boolean; error?: string }> }>;
    setBusy(false); setRes(r);
  };
  return (
    <View testID="partner-cars-import">
      <Small style={{ marginBottom: space.sm }}>{P.csvHelp}</Small>
      {res && !res.ok ? <Notice tone="bad">{res.message}</Notice> : null}
      {res?.ok ? <Notice tone="ok">{`${res.data.added} added.${res.data.rows.filter((r) => !r.ok).map((r) => ` Row ${r.row}: ${r.error}`).join('')}`}</Notice> : null}
      <Button label={busy ? 'Reading' : 'Choose the CSV file'} variant="outline" busy={busy} onPress={() => void send()} testID="partner-cars-import-pick" />
    </View>
  );
}

/** Ask for a new price on one car, or withdraw the request that waits. */
export function PriceAsk({ vehicleId, pendingId, onDone }: { vehicleId: string; pendingId: string | null; onDone: () => void }) {
  const s = useSend();
  const [open, setOpen] = useState(false);
  const [v, setV] = useState({ daily: '', three_day: '', weekly: '', note: '' });
  if (pendingId) return <View>{s.err ? <Notice tone="bad">{s.err}</Notice> : null}<Button label="Withdraw the request" variant="outline" busy={s.busy} onPress={() => void s.run('owner.partnerPriceWithdraw', { id: pendingId }, onDone)} /></View>;
  if (!open) return <Button label="Ask for a new price" variant="outline" onPress={() => setOpen(true)} testID="partner-price-open" />;
  const body = { vehicle_id: vehicleId, ...Object.fromEntries(Object.entries(v).filter(([, x]) => x.trim() !== '')) };
  return (
    <View testID="partner-price-form">
      {s.err ? <Notice tone="bad">{s.err}</Notice> : null}
      <Field label="A day ($)" value={v.daily} onChangeText={(t) => setV({ ...v, daily: t })} keyboardType="decimal-pad" />
      <Field label="3 days or more ($, optional)" value={v.three_day} onChangeText={(t) => setV({ ...v, three_day: t })} keyboardType="decimal-pad" />
      <Field label="A week or more ($, optional)" value={v.weekly} onChangeText={(t) => setV({ ...v, weekly: t })} keyboardType="decimal-pad" />
      <Field label="Why (optional)" value={v.note} onChangeText={(t) => setV({ ...v, note: t })} />
      <Small style={{ marginBottom: space.sm }}>{P.priceNote}</Small>
      <Wrap><Button label={s.busy ? 'Sending' : 'Send to CarmaCars'} busy={s.busy} onPress={() => void s.run('owner.partnerPrice', body, () => { setOpen(false); onDone(); })} />
        <Button label="Cancel" variant="outline" onPress={() => setOpen(false)} /></Wrap>
    </View>
  );
}

/** Block days on one of the partner's cars. */
export function BlockDays({ cars, onDone }: { cars: Array<{ id: string; name: string }>; onDone: () => void }) {
  const s = useSend();
  const [v, setV] = useState({ vehicle_id: cars[0]?.id ?? '', starts_on: '', ends_on: '', note: '' });
  if (!cars.length) return <Small>No approved car yet.</Small>;
  return (
    <View testID="partner-block-form">
      {s.err ? <Notice tone="bad">{s.err}</Notice> : null}
      <Wrap style={{ marginBottom: space.md }}>{cars.map((c) => <Chip key={c.id} label={c.name} on={v.vehicle_id === c.id} onPress={() => setV({ ...v, vehicle_id: c.id })} />)}</Wrap>
      <WhenField label="First day" mode="date" value={v.starts_on} onChange={(d) => setV({ ...v, starts_on: d })} />
      <WhenField label="Last day" mode="date" value={v.ends_on} onChange={(d) => setV({ ...v, ends_on: d })} min={v.starts_on || undefined} />
      <Field label="Why (optional)" value={v.note} onChangeText={(t) => setV({ ...v, note: t })} />
      <Small style={{ marginBottom: space.sm }}>{P.blockNote}</Small>
      <Button label={s.busy ? 'Blocking' : 'Block these days'} busy={s.busy} onPress={() => void s.run('owner.partnerBlock', { ...v, note: v.note || undefined }, () => { setV({ ...v, starts_on: '', ends_on: '', note: '' }); onDone(); })} />
    </View>
  );
}

export function Unblock({ id, onDone }: { id: string; onDone: () => void }) {
  const s = useSend();
  return <View>{s.err ? <Notice tone="bad">{s.err}</Notice> : null}<Button label="Available these days" variant="outline" busy={s.busy} onPress={() => void s.run('owner.partnerUnblock', { id }, onDone)} /></View>;
}

/** A form with a file to one of the desk's routes, and what came back. */
function useSendFile<T>() {
  const { api } = useApp();
  const [busy, setBusy] = useState(false);
  const [res, setRes] = useState<R<T> | null>(null);
  const send = async (id: string, fields: Record<string, string>, file: Picked | null) => {
    setBusy(true); setRes(null);
    const r = (await api.form(id as never, () => {
      const fd = new FormData();
      for (const [k, x] of Object.entries(fields)) if (x.trim()) fd.append(k, x.trim());
      if (file) fd.append('file', file as unknown as Blob);
      return fd;
    })) as unknown as R<T>;
    setBusy(false); setRes(r);
    return r.ok;
  };
  return { busy, res, send };
}

/** REQ-1236: how the partner keeps track of which cars are available, and where we find it. */
export function AvailabilityWay({ method, detail, onDone }: { method: string | null; detail: string | null; onDone: () => void }) {
  const s = useSend();
  const [m, setM] = useState(method ?? 'calendar');
  const [d, setD] = useState(detail ?? '');
  const [saved, setSaved] = useState(false);
  const hint = AVAILABILITY_WAYS.find((w) => w[0] === m)?.[2] ?? '';
  return (
    <View testID="partner-availability-way">
      {s.err ? <Notice tone="bad">{s.err}</Notice> : null}
      {saved ? <Notice tone="ok">Saved.</Notice> : null}
      <Small style={{ marginBottom: space.xs }}>How do you keep track of which cars are available?</Small>
      <Wrap style={{ marginBottom: space.md }}>{AVAILABILITY_WAYS.map(([k, l]) => <Chip key={k} label={l} on={m === k} onPress={() => { setM(k); setSaved(false); }} />)}</Wrap>
      {m !== 'none' ? <Field label={`${hint}${m === 'phone' || m === 'email' ? ' (optional)' : ''}`} value={d} onChangeText={setD} maxLength={500} autoCapitalize="none" testID="pw-detail" /> : null}
      <Button label={s.busy ? 'Saving' : 'Save'} busy={s.busy} onPress={() => void s.run('owner.partnerAvailability', { method: m, detail: m === 'none' ? undefined : d.trim() || undefined }, () => { setSaved(true); onDone(); })} testID="partner-availability-save" />
    </View>
  );
}

/** REQ-1236: a rental agreement file. */
export function AgreementFile({ onDone }: { onDone: () => void }) {
  const { busy, res, send } = useSendFile<null>();
  const [title, setTitle] = useState('');
  const [file, setFile] = useState<Picked | null>(null);
  return (
    <View testID="partner-agreement-file">
      {res ? <Notice tone={res.ok ? 'ok' : 'bad'}>{res.ok ? 'Sent. Thank you.' : res.message}</Notice> : null}
      <Field label="Name of the agreement (optional)" value={title} onChangeText={setTitle} maxLength={120} />
      <Small style={{ marginVertical: space.xs }}>{file ? file.name : 'File (PDF, JPEG or PNG)'}</Small>
      <Button label={file ? 'Choose another file' : 'Choose the file'} variant="outline" onPress={() => void pick(['application/pdf', 'image/jpeg', 'image/png']).then((x) => x && setFile(x))} testID="partner-agreement-pick" />
      <Button label={busy ? 'Sending' : 'Send the agreement'} busy={busy} disabled={!file} hint={!file ? 'Choose the file first' : undefined} testID="partner-agreement-send"
        onPress={() => void send('owner.partnerAgreementFile', { title }, file).then((ok) => { if (ok) { setTitle(''); setFile(null); onDone(); } })} />
    </View>
  );
}

/** REQ-1236: the VIN list, pasted or as a CSV or text file. A new list replaces the old one. */
export function VinList({ onDone }: { onDone: () => void }) {
  const { busy, res, send } = useSendFile<{ saved: number; skipped: string[] }>();
  const [vins, setVins] = useState('');
  const [file, setFile] = useState<Picked | null>(null);
  const skipped = res?.ok ? res.data.skipped : [];
  return (
    <View testID="partner-vin-list">
      {res ? <Notice tone={res.ok ? 'ok' : 'bad'}>{res.ok ? `${res.data.saved} VIN${res.data.saved === 1 ? '' : 's'} saved. This is now your list.` : res.message}</Notice> : null}
      {skipped.length ? <Notice tone="warn">{`Not a VIN, left out: ${skipped.slice(0, 5).join(', ')}${skipped.length > 5 ? ` and ${skipped.length - 5} more` : ''}.`}</Notice> : null}
      <Field label="VINs, one for each car (optional)" value={vins} onChangeText={setVins} multiline autoCapitalize="characters" autoCorrect={false} testID="pv-vins" />
      <Small style={{ marginVertical: space.xs }}>{file ? file.name : 'Or a CSV or text file'}</Small>
      <Button label={file ? 'Choose another file' : 'Choose a file'} variant="outline" onPress={() => void pick(['text/csv', 'text/comma-separated-values', 'text/plain']).then((x) => x && setFile(x))} />
      <Button label={busy ? 'Saving' : 'Save the list'} busy={busy} disabled={!file && !vins.trim()} hint={!file && !vins.trim() ? 'Paste the VINs or choose a file first' : undefined} testID="partner-vin-save"
        onPress={() => void send('owner.partnerVinList', { vins }, file).then((ok) => { if (ok) { setVins(''); setFile(null); onDone(); } })} />
    </View>
  );
}

export function FileRemove({ id, onDone }: { id: string; onDone: () => void }) {
  const s = useSend();
  return <View>{s.err ? <Notice tone="bad">{s.err}</Notice> : null}<Button label="Remove" variant="outline" busy={s.busy} onPress={() => void s.run('owner.partnerFileRemove', { id }, onDone)} /></View>;
}

/** A policy with its certificate: for every car, or one car. */
export function PolicySend({ cars, onDone }: { cars: Array<{ id: string; name: string }>; onDone: () => void }) {
  const { api } = useApp();
  const empty = { vehicle_id: '', insurer: '', policy_number: '', holder: '', starts_on: '', ends_on: '', coverage: '', liability_limit: '', deductible: '' };
  const [v, setV] = useState(empty);
  const [renters, setRenters] = useState(false);
  const [cert, setCert] = useState<Picked | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const f = (k: keyof typeof v, label: string, num = false) => <Field label={label} value={v[k]} onChangeText={(t) => setV({ ...v, [k]: t })} keyboardType={num ? 'decimal-pad' : 'default'} />;
  const send = async () => {
    setBusy(true); setMsg(null);
    const r = (await api.form('owner.partnerPolicy' as never, () => {
      const fd = new FormData();
      for (const [k, x] of Object.entries(v)) if (x.trim()) fd.append(k, x.trim());
      if (renters) fd.append('covers_renters', 'on');
      if (cert) fd.append('certificate', cert as unknown as Blob);
      return fd;
    })) as unknown as R;
    setBusy(false);
    if (r.ok) { setMsg({ ok: true, text: 'Sent. We verify it and tell you.' }); setV(empty); setCert(null); setRenters(false); onDone(); } else setMsg({ ok: false, text: r.message });
  };
  return (
    <View testID="partner-policy-form">
      {msg ? <Notice tone={msg.ok ? 'ok' : 'bad'}>{msg.text}</Notice> : null}
      <Small style={{ marginBottom: space.xs }}>Covers</Small>
      <Wrap style={{ marginBottom: space.md }}><Chip label="Every car of mine" on={v.vehicle_id === ''} onPress={() => setV({ ...v, vehicle_id: '' })} />
        {cars.map((c) => <Chip key={c.id} label={c.name} on={v.vehicle_id === c.id} onPress={() => setV({ ...v, vehicle_id: c.id })} />)}</Wrap>
      {f('insurer', 'Insurer')}{f('policy_number', 'Policy number')}{f('holder', 'Policy holder')}
      <WhenField label="Starts (optional)" mode="date" value={v.starts_on} onChange={(d) => setV({ ...v, starts_on: d })} />
      <WhenField label="Ends" mode="date" value={v.ends_on} onChange={(d) => setV({ ...v, ends_on: d })} />
      {f('coverage', 'What it covers (optional)')}{f('liability_limit', 'Liability limit ($, optional)', true)}{f('deductible', 'Deductible ($, optional)', true)}
      <Check label="It covers our renters as drivers" on={renters} onChange={setRenters} />
      <Small style={{ marginVertical: space.xs }}>{cert ? cert.name : 'Certificate (PDF, JPEG or PNG)'}</Small>
      <Button label={cert ? 'Choose another file' : 'Choose the certificate'} variant="outline" onPress={() => void pick(['application/pdf', 'image/jpeg', 'image/png']).then((x) => x && setCert(x))} />
      <Small style={{ marginVertical: space.sm }}>{P.policyNote}</Small>
      <Button label={busy ? 'Sending' : 'Send the policy'} busy={busy} onPress={() => void send()} testID="partner-policy-submit" />
    </View>
  );
}

/** The invite link's form: the company, the person and how to reach them (the bot check first, as on the site). */
export function InviteClaim({ token, business, email }: { token: string; business: string | null; email: string | null }) {
  const { api } = useApp();
  const bot = useBotCheck();
  const [v, setV] = useState({ business_name: business ?? '', contact_name: '', phone: '', email: email ?? '' });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<{ message: string; fields: Record<string, string> } | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const send = async () => {
    setBusy(true); setErr(null);
    const t = await bot.ask();
    if (t === null) { setBusy(false); setErr({ message: BOT_CHECK_FAILED, fields: {} }); return; }
    const r = (await (api.call as unknown as (id: string, o: unknown) => Promise<R<{ email: string }>>)('link.partnerInviteClaim', { params: { token }, body: { ...v, business_name: v.business_name || undefined, turnstile: t || undefined } }));
    setBusy(false);
    if (r.ok) setDone(r.data.email); else setErr({ message: r.message, fields: r.fieldErrors ?? {} });
  };
  if (done) return <Notice tone="ok">{`You are registered. We emailed a sign-in link to ${done}. Open it to set your password and reach your partner portal.`}</Notice>;
  const e = err?.fields ?? {};
  return (
    <View testID="partner-invite-claim">
      {err ? <Notice tone="bad">{err.message}</Notice> : null}
      <Field label="Company name" value={v.business_name} onChangeText={(t) => setV({ ...v, business_name: t })} error={e.business_name} autoComplete="organization" />
      <Field label="Your name" value={v.contact_name} onChangeText={(t) => setV({ ...v, contact_name: t })} error={e.contact_name} autoComplete="name" />
      <Field label="Phone" value={v.phone} onChangeText={(t) => setV({ ...v, phone: t })} error={e.phone} keyboardType="phone-pad" autoComplete="tel" />
      <Field label="Email for signing in" value={v.email} onChangeText={(t) => setV({ ...v, email: t })} error={e.email} keyboardType="email-address" autoCapitalize="none" autoComplete="email" />
      {bot.sheet}
      <Button label={busy ? 'Registering' : 'Register'} busy={busy} onPress={() => void send()} testID="partner-invite-claim-submit" />
    </View>
  );
}
