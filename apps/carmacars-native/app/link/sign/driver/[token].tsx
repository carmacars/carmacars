import { AI_NO, mayUseAi } from '@/ai-permission';
import { useState } from 'react';
import { Text, View } from 'react-native';
import { Stack, useLocalSearchParams } from 'expo-router';
import { forgetLoaded, useApp, useLoad } from '@/app-state';
import type { AccountResponses } from '@/logic/account/shared';
import { photoProblem, takePhoto } from '@/native';
import { color, font, space, type } from '@/theme';
import { Appear, Badge, Busy, Button, Check, Chip, Failed, Field, Row, Screen, Small, Wrap } from '@/ui/kit';
import { WhenField } from '@/ui/inputs';
import { EsignSteps } from '@/ui/renter/esign';
import { useKept } from '@/ui/use-kept';
import { Moment, Say, Section } from '@/ui/account/parts';
import { asBlocks, drawnPathOf, useLinkEsign, type LinkSign } from '@/ui/account/link-sign';

// Additional driver acceptance (/sign/driver/[token], 02 section 5): no account needed, the signed link names the driver's
// signer row. Their licence (0130) on the same link; then they read the agreement, tick statements 1 to 3 and sign.
type D = AccountResponses['link.driver'];
type Lic = NonNullable<NonNullable<D['licence']>['licence']>;
const KINDS: Array<[string, string]> = [['licence_front', 'Licence, front'], ['licence_back', 'Licence, back'], ['selfie', 'Selfie with your licence']];
const STATE: Record<string, string> = { submitted: 'In review', approved: 'Verified', rejected: 'Needs a new photo' };
const ISSUERS: Array<[string, string]> = [['ON', 'Ontario'], ['QC', 'Quebec'], ['BC', 'British Columbia'], ['AB', 'Alberta'], ['US', 'United States'], ['OTHER', 'Another province or country']];

export default function DriverSign() {
  const { token } = useLocalSearchParams<{ token: string }>();
  const { api } = useApp();
  const key = `link:driver:${token}`;
  const r = useLoad<D>(key, () => api.call('link.driver', { params: { token } }));
  const reload = () => { forgetLoaded(key); r.reload(); };
  if (r.loading) return <Screen><Busy label="Opening the agreement" /></Screen>;
  if (!r.data) return <Screen><Failed message={r.error ?? 'Not loaded.'} onRetry={r.reload} /></Screen>;
  const d = r.data;
  if (!d.valid) return (
    <Screen testID="driver-link-expired"><Stack.Screen options={{ title: 'Accept the rental agreement' }} />
      <Text accessibilityRole="header" style={[type.h1, { marginBottom: space.sm }]}>This link has expired</Text>
      <Text style={type.body}>Signing links work for a few days, and a newer link replaces an older one. Ask the renter to send you a new link from their booking, or call us.</Text>
    </Screen>
  );
  const lic = d.licence;
  return (
    <Screen onRefresh={r.reload} refreshing={r.refreshing} testID="driver-sign">
      <Stack.Screen options={{ title: 'Accept the rental agreement' }} />
      <Appear>
        <Text style={[type.eyebrow, { color: color.red }]}>Booking {d.booking_number}</Text>
        <Text accessibilityRole="header" style={[type.h1, { marginBottom: space.xs }]}>Accept the rental agreement, {(d.signer_name ?? '').split(' ')[0]}</Text>
        <Text style={[type.body, { color: color.muted, marginBottom: space.md }]}>You are an additional driver on this booking. Read the agreement, tick the three statements and sign.</Text>
      </Appear>
      {d.open && lic ? <DriverLicence token={token} l={lic.licence} selfie={lic.selfie_required} onSaved={reload} /> : null}
      {d.signed_at ? <Say tone="ok"><Text style={[type.body, { color: color.okStrong }]}><Text style={{ fontFamily: font.semi }}>Already accepted. </Text>{lic && !lic.licence.complete ? 'Thank you. Add your licence above if you have not yet.' : 'Thank you. Nothing more to do here.'}</Text></Say>
        : !d.open ? <Say tone="warn">This agreement is no longer open for signing. The renter will send a new link.</Say>
        : <Accept token={token} d={d} />}
    </Screen>
  );
}

function Accept({ token, d }: { token: string; d: D }) {
  const { api } = useApp();
  const call = useLinkEsign('driver', token);
  const statements = d.statements ?? [];
  const [ticked, setTicked] = useKept<string[]>(`agree.driver.${token.slice(-24)}.${d.sha ?? ''}`, []);
  const [s, setS] = useState<LinkSign | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [done, setDone] = useState(false);
  const all = statements.every((c) => ticked.includes(c.code));
  const n = statements.length;
  const submit = async () => {
    if (!all) { setErr(n > 1 ? `Tick the ${n} statements (one tap on "All ${n}").` : 'Tick the statement.'); return; }
    if (!s || s.stage !== 'ready') { setErr('Finish the signing steps above.'); return; }
    setErr(null); setPending(true);
    const x = await api.call('link.driverSign', { params: { token }, body: { consents: ticked, sha: d.sha!, session: s.view.id, drawnPath: drawnPathOf(s), typedName: undefined } });
    setPending(false);
    if (!x.ok) { setErr(x.message); return; }
    setDone(true);
  };
  return (
    <Section title="Accept and sign" delay={120}>
      <Moment kind="signed" play={done} />
      <EsignSteps call={call} legal={d.signer_name ?? ''} blocks={asBlocks(d.blocks)} terms={d.terms ?? []} consentText={d.consents ?? {}} onState={setS}
        readTitle="Read the agreement" readLabel="I have read the agreement" />
      <Text style={[type.label, { marginTop: space.md, marginBottom: space.sm }]}>Before you sign</Text>
      {n > 1 ? <Check label={`All ${n}: I agree to each statement below`} on={all} onChange={(v) => setTicked(v ? statements.map((c) => c.code) : [])} testID="consents-all" /> : null}
      {statements.map((c) => <Check key={c.code} label={`${c.n}. ${c.title}. ${c.text}`} on={ticked.includes(c.code)} onChange={(v) => setTicked((p) => (v ? [...new Set([...p, c.code])] : p.filter((x) => x !== c.code)))} />)}
      {err ? <Say tone="bad">{err}</Say> : null}
      {done ? <Say tone="ok"><Text style={[type.body, { color: color.okStrong }]}><Text style={{ fontFamily: font.semi }}>Accepted. </Text>Thank you. You have accepted the rental agreement.</Text></Say>
        : <Button label={pending ? 'Signing' : 'Accept and sign'} busy={pending} onPress={() => void submit()} testID="rental-sign" />}
    </Section>
  );
}

function DriverLicence({ token, l, selfie, onSaved }: { token: string; l: Lic; selfie: boolean; onSaved: () => void }) {
  const { api } = useApp();
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [v, setV, drop] = useKept(`driver.${token.slice(-24)}`, { licence_number: '', licence_issuer: 'ON', licence_expiry: l.expiry ?? '' });
  const up = async (kind: string, library: boolean) => {
    setErr(null);
    if (!(await mayUseAi('licence'))) { setErr(AI_NO.licence); return; }
    const shot = await takePhoto({ front: kind === 'selfie', library });
    if (!shot.ok) { setErr(photoProblem(shot)); return; }
    setBusy(kind);
    const x = await api.upload('link.driverPhoto', { token }, shot.shot, { kind });
    setBusy(null);
    if (!x.ok) { setErr(x.message); return; }
    setErr(null); onSaved();
    // REQ-886: the licence read runs after the upload, never waited on; a photo it cannot use is asked for again then
    const check = x.data.check;
    if (check) void api.call('link.driverCheck', { params: { token }, body: { check } }).then((c) => { if (c.ok && c.data.retake) setErr(c.data.retake); }).catch(() => undefined);
  };
  const save = async () => {
    setErr(null); setBusy('save');
    const x = await api.call('link.driverLicence', { params: { token }, body: v });
    setBusy(null);
    if (!x.ok) setErr(x.message); else { drop(); onSaved(); }
  };
  const st = l as unknown as Record<string, string | null>;
  return (
    <Section title="Your driver's licence" testID="driver-licence" delay={60}>
      <Small style={{ marginBottom: space.sm }}>{l.complete ? 'Received. Our team checks it before pickup.' : `Still needed: ${l.missing.join(', ')}.`}</Small>
      {!l.expiry_ok ? (<View style={{ marginBottom: space.md }}>
        <Field label="Licence number" value={v.licence_number} onChangeText={(t) => setV({ ...v, licence_number: t })} autoCapitalize="characters" autoCorrect={false} testID="dl-number" />
        <WhenField label="Expiry date" mode="date" value={v.licence_expiry} onChange={(t) => setV({ ...v, licence_expiry: t })} testID="dl-expiry" />
        <Text style={[type.label, { marginBottom: space.xs }]}>Issued by</Text>
        <Wrap style={{ marginBottom: space.md }}>{ISSUERS.map(([c, t]) => <Chip key={c} label={t} on={v.licence_issuer === c} onPress={() => setV({ ...v, licence_issuer: c })} />)}</Wrap>
        <Button variant="outline" label="Save the licence details" busy={busy === 'save'} disabled={busy !== null} onPress={() => void save()} testID="dl-save" />
      </View>) : null}
      {KINDS.filter(([k]) => k !== 'selfie' || selfie).map(([k, t]) => {
        const s = st[k];
        return (
          <View key={k} testID={`dl-${k}`} style={{ paddingVertical: space.sm, borderTopWidth: 1, borderTopColor: color.line }}>
            <Row style={{ justifyContent: 'space-between' }}><Text style={[type.h3, { flexShrink: 1 }]}>{t}</Text>{s ? <Badge label={STATE[s] ?? s} tone={s === 'approved' ? 'dark' : s === 'rejected' ? 'red' : 'muted'} /> : null}</Row>
            <Button variant="outline" label={busy === k ? 'Uploading' : s && s !== 'rejected' ? 'Replace' : k === 'selfie' ? 'Take a selfie' : 'Take a photo'} busy={busy === k} disabled={busy !== null} onPress={() => void up(k, false)} />
            {k !== 'selfie' ? <Button variant="outline" label="Choose from my photos" disabled={busy !== null} onPress={() => void up(k, true)} /> : null}
          </View>
        );
      })}
      {err ? <Say tone="bad">{err}</Say> : null}
    </Section>
  );
}
