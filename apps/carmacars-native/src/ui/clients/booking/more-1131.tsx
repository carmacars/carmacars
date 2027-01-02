import { useEffect, useMemo, useState } from 'react';
import { Text, View } from 'react-native';
import { useApp } from '@/app-state';
import { addDays, torontoDay } from '@/logic/format';
import { color, space, type } from '@/theme';
import { Appear, Button, Card, Field, Notice, Row } from '@/ui/kit';
import { RIDESHARE_FILE_KINDS, RIDESHARE_WAIT, type RideshareFacts, type RideshareFile } from '../../../../../../web/src/features/rideshare/model.ts';
import type { ClientComp } from '../types';
import { CarPick } from '../common/car-pick';
import { useFormValues } from '../common/parts';
import { pickPhotos, wire } from '../common/pick';
import { CopyLink } from '../smisc/CopyLink';
import { Head, Select, Small, useCall, useRun } from './parts';

// REQ-1131 ("Every single feature of the website needs to be on the app"): the website parts that had no phone counterpart,
// so the app drew nothing where the website shows them. Each one calls the same server action as the website.

// ---------------------------------------------------------------- RideshareStaffForm (features/rideshare/RideshareStaffForm.tsx, REQ-1024)
// Staff upload the insurance slip and the safety certificate they made, then Mark ready: the renter is emailed.
export const RideshareStaffForm: ClientComp<{ booking: string; request: RideshareFacts['requests'][number] }> = ({ p, ctx }) => {
  const { fn } = useCall();
  const { booking, request } = p;
  const [kind, setKind] = useState<RideshareFile['kind']>('insurance_slip');
  const [err, setErr] = useState<string | null>(null);
  const [pending, run] = useRun();
  const ready = request.status === 'ready';
  const upload = () => run(async () => {
    const r = await pickPhotos({ name: kind });
    if (!r.ok) { if (r.text) setErr(r.text); return; }
    const f = r.files[0]; if (!f) return;
    const x = (await fn('booking.rideshareUpload', { file: wire(f), request: request.id, kind, booking })) as { ok: boolean; message?: string };
    if (!x.ok) { setErr(x.message ?? 'Not uploaded.'); return; }
    setErr(null); ctx.reload();
  });
  const markReady = () => run(async () => {
    const x = (await fn('booking.rideshareReady', { request: request.id, booking })) as { ok: boolean; message?: string };
    if (!x.ok) { setErr(x.message ?? 'Not marked ready.'); return; }
    setErr(null); ctx.reload();
  });
  return (
    <Card testID="rideshare-staff-request">
      <Head title={`${request.labels.join(', ')}: ${ready ? 'ready' : `to make (${RIDESHARE_WAIT})`}`} />
      {request.files.map((x) => <Button key={x.id} label={x.label} variant="text" onPress={() => ctx.open(`/staff/documents/${x.document_id}`)} />)}
      {!ready ? <>
        <Select label="Document" value={kind} options={RIDESHARE_FILE_KINDS.map(([k, l]): [RideshareFile['kind'], string] => [k, l])} onChange={setKind} testID="rideshare-kind" />
        <Small>A photo of the document. A PDF is uploaded from the website.</Small>
        <Button label={pending ? 'Uploading' : 'Upload a photo'} variant="outline" busy={pending} onPress={upload} testID="rideshare-upload" />
        {err ? <Notice tone="warn">{err}</Notice> : null}
        <Button label={pending ? 'Marking' : 'Mark ready and email the renter'} disabled={request.files.length === 0 || pending} onPress={markReady} testID="rideshare-ready" />
      </> : null}
    </Card>
  );
};

// ---------------------------------------------------------------- InviteLinkMaker (features/partners-section/InviteLinkMaker.tsx, REQ-989)
export const InviteLinkMaker: ClientComp<{ partnerId?: string; email?: string | null; refresh: string[] }> = ({ p, ctx }) => {
  const { act } = useCall();
  const { config } = useApp();
  const [name, setName] = useState('');
  const [to, setTo] = useState(p.email ?? '');
  const [days, setDays] = useState('7');
  const [err, setErr] = useState<string | null>(null);
  const [link, setLink] = useState<{ url: string; emailed: boolean } | null>(null);
  const [pending, run] = useRun();
  const make = () => run(async () => {
    setErr(null);
    const r = await act<{ path: string; emailed: boolean }>('ops', 'partner_invite_create', { partner_id: p.partnerId ?? null, business_name: p.partnerId ? null : name, email: to || null, days: Number(days) });
    if (!r.ok) { setErr(r.message ?? 'The link was not made.'); return; }
    setLink({ url: `${String(config?.site_url ?? '').replace(/\/$/, '')}${r.data.path}`, emailed: r.data.emailed });
  });
  if (link) return (
    <Appear><View testID="partner-invite-made" style={{ gap: space.sm }}>
      <Small>{`${link.emailed ? 'The link is emailed to the partner. ' : ''}Copy it now: it is shown only once.`}</Small>
      <Text selectable style={[type.small, { color: color.ink }]}>{link.url}</Text>
      <Row><CopyLink p={{ url: link.url, label: 'Copy the link', testId: 'partner-invite-copy' }} kids={null} ctx={ctx} />
        <Button label="Make another" variant="ghost" size="sm" onPress={() => { setLink(null); ctx.reload(); }} /></Row>
    </View></Appear>
  );
  return (
    <View testID="partner-invite-form">
      {!p.partnerId ? <Field label="Company name" value={name} onChangeText={setName} /> : null}
      <Field label="Email it to (optional)" value={to} onChangeText={setTo} keyboardType="email-address" autoCapitalize="none" />
      <Field label="Link works for (days)" value={days} onChangeText={setDays} keyboardType="number-pad" />
      {err ? <Notice tone="bad">{err}</Notice> : null}
      <Button label={pending ? 'Working' : 'Make the invite link'} busy={pending} onPress={make} testID="partner-invite-submit" />
    </View>
  );
};

// ---------------------------------------------------------------- CarPicker (features/car-picker/CarPicker.tsx, REQ-1078)
// Inside a website GET form (listings, the marketing kit): the chosen car is the form's `name` value.
export const CarPicker: ClientComp<{ cars: ReadonlyArray<{ id: string; label: string }>; defaultValue?: string; label?: string; name?: string; testId?: string; placeholder?: string }> = ({ p }) => {
  const form = useFormValues();
  const [value, setValue] = useState(p.defaultValue ?? '');
  useEffect(() => { if (p.name && p.defaultValue) form?.set(p.name, p.defaultValue); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const options = useMemo(() => p.cars.map((c) => [c.id, c.label] as const), [p.cars]);
  return <CarPick label={p.label ?? 'Car'} value={value} options={options} placeholder={p.placeholder} testID={p.testId}
    onChange={(v) => { setValue(v); if (p.name) form?.set(p.name, v); }} />;
};

// ---------------------------------------------------------------- Availability (features/vehicles/Availability.tsx)
// Free tomorrow or not, under each car of a vehicle page's inventory: one search for tomorrow 10:00 to the day after, shared.
let shared: Promise<Set<string> | null> | null = null;
export const Availability: ClientComp<{ id: string }> = ({ p }) => {
  const { api } = useApp();
  const [free, setFree] = useState<boolean | null>(null);
  useEffect(() => {
    let live = true;
    if (!shared) {
      const d = addDays(torontoDay(), 1);
      shared = api.call('cars.available', { body: { from: d, to: addDays(d, 1), tf: '10:00', tt: '10:00' } })
        .then((r) => (r.ok ? new Set(r.data.map((a) => a.vehicle_id)) : null)).catch(() => { shared = null; return null; });
    }
    void shared.then((s) => { if (live && s) setFree(s.has(p.id)); });
    return () => { live = false; };
  }, [p.id, api]);
  return <Text testID="vp-availability" accessibilityLiveRegion="polite" style={[type.small, { color: free ? color.okStrong : color.muted }]}>
    {free === null ? 'Checking tomorrow…' : free ? 'Available tomorrow' : 'Booked tomorrow, other dates may be available'}</Text>;
};
