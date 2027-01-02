import { useEffect, useRef, useState } from 'react';
import { Linking, Text, View } from 'react-native';
import { Stack, useLocalSearchParams } from 'expo-router';
import { useApp, useLoad } from '@/app-state';
import { accidentSteps, coverageBlock, digitalView, proofWords, type DigitalCard, type IncidentDigital } from '@/logic/account/shared';
import type { AccidentDraft } from '../../../../web/src/features/accident-card/report.ts';
import { when } from '@/logic/format';
import { torontoInputOf, torontoInstant } from '../../../../web/src/lib/dates.ts';
import { getFlag, locate, openSite, setFlag } from '@/native';
import { color, font, space, type } from '@/theme';
import { Badge, Busy, Button, Failed, Field, Line, Screen, Small, Wrap } from '@/ui/kit';
import { WhenField } from '@/ui/inputs';
import { Dl, Radio, Section } from '@/ui/account/parts';
import { randomUUID } from 'expo-crypto';
import { finishWhenSent, forgetGroup, NOT_KEPT, picking, queueFor, saveOf, useGroup, useSaved } from '@/photo-queue';
import { Sending } from '@/ui/sending';
import { pickMedia } from '@/ui/account/media';

// The digital incident card (/account/incident, web app/account/incident/page.tsx): the numbers to call, the booking in
// progress (or a picker), the coverage and what to show, the agreement and the proof, and Report a problem with photos
// and videos. The draft is kept on this phone as it is typed, like the site keeps it in the browser.
const tel = (p: string) => `tel:${p.replace(/[^\d+]/g, '')}`;
const call = (p: string) => void Linking.openURL(tel(p));
/** A number that never breaks at its hyphens (U+2011), for the eye only. */
const whole = (p: string) => p.replace(/-/g, '\u2011');
const BOOKING = /^[A-Z]{1,4}-[0-9A-Z]{1,12}$/;

export default function Incident() {
  const { api, open } = useApp();
  const { b: raw } = useLocalSearchParams<{ b?: string }>();
  const b = raw && BOOKING.test(raw) ? raw : '';
  const r = useLoad<{ digital: unknown; site: string }>(`account:incident:${b}`, () => api.call('account.incident', { query: b ? { b } : {} }));
  if (r.loading) return <Screen grouped><Busy label="Loading your incident card" /></Screen>;
  if (!r.data) return <Screen grouped><Failed message={r.error ?? 'Not loaded.'} onRetry={r.reload} /></Screen>;
  const d = r.data.digital as IncidentDigital;
  const v = digitalView(d);
  const phone = d.company.support_phone;
  const road = d.company.roadside_phone;
  const pick = (n: string) => open(`/account/incident?b=${encodeURIComponent(n)}`);
  return (
    <Screen onRefresh={r.reload} refreshing={r.refreshing} testID="incident-digital" grouped>
      <Stack.Screen options={{ title: 'Incident card' }} />
      <Section title="Call us" testID="incident-numbers">
        <Button label="Someone is hurt: 911" onPress={() => call('911')} />
        {phone ? <Button variant="outline" label={`Support: ${whole(phone)}`} say={`Support: ${phone}`} onPress={() => call(phone)} testID="incident-support" /> : null}
        {road && road !== phone ? <Button variant="outline" label={`Roadside: ${whole(road)}`} say={`Roadside: ${road}`} onPress={() => call(road)} testID="incident-roadside" /> : null}
      </Section>

      {v.mode === 'pick' ? (
        <Section title="Which booking?" testID="incident-pick" delay={60}>
          {v.bookings.map((x) => <Button key={x.booking_number} variant="outline" label={`${x.car ?? 'Car'}${x.plate ? `, plate ${x.plate}` : ''}: ${x.booking_number}`} onPress={() => pick(x.booking_number)} testID={`incident-pick-${x.booking_number}`} />)}
        </Section>) : null}

      {v.mode === 'card' ? <CardParts c={v.card} others={v.others.map((x) => x.booking_number)} phone={phone ?? null} site={r.data.site} onPick={pick} /> : null}

      {v.mode !== 'card' ? (
        <Section title="In an accident or breakdown" testID="incident-steps" delay={120}>
          <Steps items={v.steps} />
          {v.mode === 'none' ? <View testID="incident-no-booking"><Small>No booking in progress on your account. If you are driving one of our cars, sign in with the account named on the booking, or call us.</Small></View> : null}
        </Section>) : null}
    </Screen>
  );
}

const Steps = ({ items }: { items: string[] }) => <View style={{ gap: space.xs, marginBottom: space.sm }}>{items.map((s, i) => <Text key={s} style={type.small}>{i + 1}. {s}</Text>)}</View>;

function CardParts({ c, others, phone, site, onPick }: { c: DigitalCard; others: string[]; phone: string | null; site: string; onPick: (n: string) => void }) {
  const { api, open } = useApp();
  const [docErr, setDocErr] = useState<string | null>(null);
  const car = [c.car.year, c.car.make, c.car.model].filter(Boolean).join(' ') || 'Car';
  const cov = coverageBlock(c.coverage);
  const doc = async (id: string) => {
    setDocErr(null);
    const x = await api.call('account.incidentDoc', { params: { id } });
    if (x.ok) await openSite(x.data.url, site); else setDocErr(x.message);
  };
  return (<>
    <Section title="Your booking" testID="incident-booking" delay={60}
      aside={c.role === 'renter' ? <Button variant="outline" label="Open the booking" style={{ marginBottom: 0, minHeight: 40 }} onPress={() => open(`/account/bookings/${encodeURIComponent(c.booking_number)}`)} /> : undefined}>
      <Dl rows={[['Car', car], ['Plate', c.car.plate ?? 'n/a'], ['Booking', c.booking_number], ['Pickup', when(c.pickup_at)], ['Return', when(c.return_at)],
        ['Drivers', c.drivers.map((x) => `${x.name}${x.role === 'renter' ? ' (renter)' : ''}`).join(', ') || 'n/a']]} />
      {others.length > 0 ? <Small>Another booking in progress: {others.map((n, i) => <Text key={n} accessibilityRole="link" style={{ color: color.red }} onPress={() => onPick(n)}>{i ? ', ' : ''}{n}</Text>)}</Small> : null}
    </Section>
    <Section title="Your coverage and what to show" testID="incident-coverage" delay={120}>
      <Text style={[type.body, { marginBottom: space.sm }]} testID="incident-show">{proofWords(c)}</Text>
      <Steps items={accidentSteps(c)} />
      <Text style={[type.body, { fontFamily: font.semi, color: color.ink }]}>{cov.title}{c.coverage.kind !== 'none' && !c.coverage.confirmed ? ' (waiting for our check)' : ''}</Text>
      <Small style={{ marginBottom: space.sm }}>{cov.lead}</Small>
      {cov.rows.length > 0 ? <Dl rows={cov.rows.map(([k, val]) => [k, /^https:\/\//.test(val)
        ? <Text accessibilityRole="link" style={[type.body, { color: color.red }]} onPress={() => void openSite(val, site)} testID="accident-claim-link">{val.replace(/^https:\/\/(www\.)?/, '')}</Text> : val])} /> : null}
    </Section>
    <Section title="Documents" testID="incident-docs" delay={180}>
      {c.contract ? <DocRow badge="PDF" title="Rental agreement" meta={when(c.contract.created_at, false)} onPress={() => void doc(c.contract!.document_id)} testID="incident-contract" /> : null}
      {c.contract && c.proof ? <Line /> : null}
      {c.proof ? <DocRow badge={c.proof.mime?.startsWith('image/') ? 'IMG' : 'PDF'} title="Proof of coverage" onPress={() => void doc(c.proof!.document_id)} testID="incident-proof" /> : null}
      {!c.contract ? <Small>The rental agreement appears here once it is signed.</Small> : null}
      {docErr ? <Small style={{ color: color.red }}>{docErr}</Small> : null}
    </Section>
    <Section title="Report a problem" testID="incident-report" delay={240}>
      {c.status === 'on_rent' ? <AccidentReport booking={c.booking_id} number={c.booking_number} phone={phone} />
        : <Small>Report it here once you have the car. Before then, call us{phone ? ` at ${phone}` : ''}.</Small>}
    </Section>
  </>);
}

function DocRow({ badge, title, meta, onPress, testID }: { badge: string; title: string; meta?: string; onPress: () => void; testID: string }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
      <Badge label={badge} tone="muted" />
      <View style={{ flex: 1 }}><Text style={[type.body, { color: color.ink }]}>{title}</Text>{meta ? <Small>{meta}</Small> : null}</View>
      <Button variant="outline" label="Open" style={{ marginBottom: 0, minHeight: 40 }} onPress={onPress} testID={testID} />
    </View>
  );
}

// ---------------------------------------------------------------- Report an accident (web features/accident-card/AccidentReport.tsx)
type Media = AccidentDraft['media'][number];
type Sent = { incident_id: string; incident_number: string; media: number; phone: string | null; report_hours: number; drivable: boolean; anyone_hurt: boolean };
const empty = (): AccidentDraft => ({ description: '', occurred_at: '', place: '', latitude: null, longitude: null, other_name: '', other_phone: '',
  other_plate: '', other_coverage: '', police: '', anyone_hurt: '', drivable: '', media: [] });
const KEY = (b: string) => `accident-draft.${b}`;

function YesNo({ id, label, value, set }: { id: string; label: string; value: '' | 'yes' | 'no'; set: (v: 'yes' | 'no') => void }) {
  return (
    <View style={{ marginBottom: space.md }} testID={id} accessibilityRole="radiogroup" accessibilityLabel={label}>
      <Text style={[type.label, { marginBottom: space.xs }]}>{label}</Text>
      <Wrap>{(['yes', 'no'] as const).map((v) => <View key={v} style={{ flex: 1 }}><Radio label={v === 'yes' ? 'Yes' : 'No'} on={value === v} onPress={() => set(v)} testID={`${id}-${v}`} /></View>)}</Wrap>
    </View>
  );
}

export function AccidentReport({ booking, number, phone }: { booking: string; number: string; phone: string | null }) {
  const { api } = useApp();
  const [open, setOpen] = useState(false);
  const [d, setD] = useState<AccidentDraft>(empty());
  const [day, setDay] = useState('');
  const [time, setTime] = useState('');
  // REQ-1370: photos and videos are kept on the phone at once and sent in the background; the report never waits for them
  const group = `accident:${booking}`;
  const q = useGroup(group);
  const [saveKey] = useState(randomUUID);
  const [more, setMore] = useState(0);
  const [err, setErr] = useState<string | null>(null);
  const [sent, setSent] = useState<Sent | null>(null);
  const [pending, setPending] = useState(false);
  const set = (patch: Partial<AccidentDraft>) => setD((x) => ({ ...x, ...patch }));

  // the draft on this phone only, read once and written as it changes
  const begin = async () => {
    try { const x = await getFlag(KEY(booking)); if (x) { const got = { ...empty(), ...(JSON.parse(x) as Partial<AccidentDraft>) }; setD(got); if (got.occurred_at) { const t = torontoInputOf(got.occurred_at); setDay(t.slice(0, 10)); setTime(t.slice(11)); } } } catch { /* nothing kept */ }
    setOpen(true);
  };
  useEffect(() => { if (open && !sent) void setFlag(KEY(booking), JSON.stringify(d)); }, [d, open, sent, booking]);
  // the time as a full ISO moment, read as Toronto time as on the site (features/accident-card/report.ts)
  useEffect(() => {
    if (!day) { set({ occurred_at: '' }); return; }
    const at = new Date(torontoInstant(day, time || '12:00'));
    if (!Number.isNaN(at.getTime())) set({ occurred_at: at.toISOString() });
  }, [day, time]);

  const addFiles = async () => {
    setErr(null);
    const p = await pickMedia(20);
    if (!p.ok) { if (p.message) setErr(p.message); return; }
    await picking(group, async () => {
      const got: Media[] = [];
      for (const f of p.files) {
        const path = await queueFor(group, 'accident', f, { via: 'account.accidentMedia', params: JSON.stringify({ booking }), name: f.name });
        if (!path) { setErr(NOT_KEPT); break; }
        got.push({ bucket: 'condition-photos', path, video: f.type.startsWith('video/'), name: f.name });
      }
      if (sent) follow(sent.incident_id, got.map((x) => x.path)); else setD((x) => ({ ...x, media: [...x.media, ...got] }));
    });
  };
  // those still on their way join the report when they have arrived
  const follow = (incident: string, files: string[]) => {
    if (!files.length) return;
    setMore((n) => n + files.length);
    const now = saveOf(group)?.args.files;
    const before = Array.isArray(now) ? now as string[] : [];
    finishWhenSent(group, 'accident-media', { number, incident, files: [...before, ...files] }, 'The rest of your accident report');
  };
  useSaved(group, () => { setSent((s) => s && { ...s, media: s.media + more }); setMore(0); });
  const here = async () => {
    const f = await locate();
    if (!f) { setErr('The location was not shared: type the place.'); return; }
    set({ latitude: f.lat, longitude: f.lng });
  };
  // the photos the report went with: a try whose answer was lost is made again with the same ones, and the rest follow it
  const given = useRef<Set<string> | null>(null);
  const send = async () => {
    setErr(null); setPending(true);
    const first = given.current ??= new Set(d.media.filter((m) => q.ready(m)).slice(0, 20).map((m) => m.path)); // 20 at a time, the most the server takes
    const x = await api.call('account.accidentReport', { body: { number, booking, draft: { ...d, media: d.media.flatMap((m) => (first.has(m.path) ? q.ready(m) ?? [] : [])) } as unknown as Record<string, unknown>, save_key: saveKey } });
    setPending(false);
    if (!x.ok) { if (!['offline', 'timeout', 'busy', 'error'].includes(x.code)) given.current = null; setErr(x.message); return; }
    setSent(x.data);
    const late = d.media.filter((m) => !first.has(m.path)).map((m) => m.path);
    if (late.length) follow(x.data.incident_id, late); else forgetGroup(group);
    await setFlag(KEY(booking), null);
  };

  if (sent) return (
    <View testID="accident-sent" accessibilityLiveRegion="polite">
      <Text style={[type.h3, { color: color.okStrong, marginBottom: space.sm }]}>Report {sent.incident_number} sent</Text>
      <Steps items={[
        ...(sent.anyone_hurt ? ['Someone is hurt: call 911 first if you have not.'] : []),
        `Our team has it now and calls you. You can call us too${sent.phone ? `: ${sent.phone}` : ''}.`,
        ...(!sent.drivable ? ['Do not drive the car. Stay safe; we arrange the tow.'] : []),
        'Keep the other driver\'s details and the police report number.',
        `Send any more photos or videos below within ${sent.report_hours} hours.`]} />
      {sent.phone ? <Button label={`Call us ${sent.phone}`} onPress={() => call(sent.phone!)} testID="accident-call" /> : null}
      <Button variant="outline" label={`Add more photos or videos (${sent.media} sent)`} onPress={() => void addFiles()} testID="accident-more" />
      <Sending group={group} />
      {err ? <Small style={{ color: color.red }}>{err}</Small> : null}
    </View>
  );
  if (!open) return (
    <View>
      <Button label="Report an accident" onPress={() => void begin()} testID="accident-report-open" />
      {phone ? <Button variant="outline" label="Call us" onPress={() => call(phone)} /> : null}
    </View>
  );
  return (
    <View testID="accident-report">
      <Small style={{ marginBottom: space.md }}>Anyone hurt? Call 911 first. Your answers are kept on this phone as you type until you send them.</Small>
      <Field label="What happened" multiline maxLength={4000} value={d.description} onChangeText={(t) => set({ description: t })} style={{ minHeight: 120, textAlignVertical: 'top' }} testID="accident-what" />
      <Text style={[type.label, { marginBottom: space.xs }]}>When (leave empty for now)</Text>
      <Wrap><WhenField label="Day" mode="date" value={day} onChange={setDay} /><WhenField label="Time" mode="time" value={time} onChange={setTime} /></Wrap>
      {day ? <Button variant="outline" label="Clear the time" onPress={() => { setDay(''); setTime(''); }} /> : null}
      <Field label="Where" placeholder="Street, intersection or address" value={d.place} onChangeText={(t) => set({ place: t })} />
      <Button variant="outline" label="Use my location" onPress={() => void here()} testID="accident-locate" />
      {d.latitude !== null ? <Small style={{ marginBottom: space.sm }}>Location added.</Small> : null}
      <Text style={[type.label, { marginTop: space.sm, marginBottom: space.xs }]}>Photos and videos (from the camera roll)</Text>
      <Button variant="outline" label="Add photos or videos" disabled={pending} onPress={() => void addFiles()} testID="accident-media" />
      <Small style={{ marginBottom: space.md }}>{d.media.length} added. All the cars, the plates, the damage and the scene.</Small>
      <Text style={[type.label, { marginBottom: space.xs }]}>The other party (if any)</Text>
      <Field label="Their name" placeholder="Name" value={d.other_name} onChangeText={(t) => set({ other_name: t })} />
      <Field label="Their phone" placeholder="Phone" keyboardType="phone-pad" value={d.other_phone} onChangeText={(t) => set({ other_phone: t })} />
      <Field label="Their plate" placeholder="Plate" autoCapitalize="characters" value={d.other_plate} onChangeText={(t) => set({ other_plate: t })} />
      <Field label="Their coverage" placeholder="Their insurer and policy number" value={d.other_coverage} onChangeText={(t) => set({ other_coverage: t })} />
      <Field label="Police report number (if any)" value={d.police} onChangeText={(t) => set({ police: t })} />
      <Sending group={group} />
      <YesNo id="accident-hurt" label="Is anyone hurt?" value={d.anyone_hurt} set={(v) => set({ anyone_hurt: v })} />
      <YesNo id="accident-drivable" label="Can the car be driven?" value={d.drivable} set={(v) => set({ drivable: v })} />
      {err ? <Small style={{ color: color.red, marginBottom: space.sm }}>{err}</Small> : null}
      <Button label={pending ? 'Sending' : 'Send the report'} busy={pending} disabled={pending || q.adding} onPress={() => void send()} testID="accident-send" />
    </View>
  );
}
