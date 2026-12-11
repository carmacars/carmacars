// Mirrors features/admin/company-documents/CompanyDocSign.tsx: the fill-ins, send again, signing and the signers' own fill-ins.
// Signing needs the signing session of features/signing/PackageSignForm (identity, reading, consents), which has no native
// counterpart yet: the sign step sends the drawn signature and the server refuses it without that session.
import { useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { Button, Check, Field, Notice, Row, Small, H3 } from '@/ui/kit';
import { SignaturePad } from '@/ui/inputs';
import { color, radius, space, type } from '@/theme';
import type { ClientComp } from '../types';
import { MsgLine, failText, useBusy, usePeopleFn, type Msg } from './bits';
import { fieldLabel, itemOwner } from './rules';

export const CompanyDocFields: ClientComp<{ document: string; version: string; keys: string[]; values: Record<string, string>; sent: boolean }> = ({ p, ctx }) => {
  const fn = usePeopleFn();
  const { busy, run } = useBusy();
  const [v, setV] = useState<Record<string, string>>(() => Object.fromEntries(p.keys.map((k) => [k, p.values[k] ?? ''])));
  const [msg, setMsg] = useState<Msg>(null);
  const missing = p.keys.filter((k) => !v[k]?.trim());
  const save = () => void run(async () => {
    setMsg(null);
    const r = await fn<{ ready: boolean; missing: string[]; sent: boolean }>('companyDocumentFields', { document: p.document, version: p.version, fields: v });
    if (!r.ok) { setMsg({ ok: false, text: r.message }); return; }
    setMsg({ ok: true, text: r.data.sent ? 'Saved and sent: each signer is asked to sign.' : `Saved. Still to fill in: ${r.data.missing.map(fieldLabel).join(', ')}.` });
    ctx.reload();
  });
  return (
    <View testID="cdoc-fields">
      {p.sent ? <Small style={{ marginBottom: space.sm }}>Already sent for signing. Saving a change withdraws the requests and sends the new text to everyone again.</Small> : null}
      {p.keys.map((k) => <Field key={k} label={fieldLabel(k)} value={v[k] ?? ''} maxLength={2000} onChangeText={(x) => setV((o) => ({ ...o, [k]: x }))} testID={`cdoc-field-${k}`} />)}
      <Button label={busy ? 'Saving' : missing.length ? 'Save the fill-ins' : 'Save and send for signing'} onPress={save} busy={busy} testID="cdoc-fields-save" />
      <MsgLine m={msg} testID="cdoc-fields-msg" />
    </View>
  );
};

export const CompanyDocRetry: ClientComp<{ document: string; version: string; what: 'send' | 'signed_copy'; label: string }> = ({ p, ctx }) => {
  const fn = usePeopleFn();
  const { busy, run } = useBusy();
  const [err, setErr] = useState<string | null>(null);
  return (
    <View>
      <Button label={busy ? 'Working' : p.label} variant="outline" busy={busy} testID={`cdoc-retry-${p.what}`}
        onPress={() => void run(async () => { setErr(null); const r = await fn('companyDocumentRetry', { document: p.document, version: p.version, what: p.what }); if (!r.ok) setErr(failText(r)); else ctx.reload(); })} />
      {err ? <Text accessibilityRole="alert" style={[type.small, { color: color.red }]}>{err}</Text> : null}
    </View>
  );
};

export const CompanyDocSign: ClientComp<{ document: string; version: string; request: string; sha: string; title: string; signerName: string; role: string; cosign?: boolean }> = ({ p, kids, ctx }) => {
  const fn = usePeopleFn();
  const { busy, run } = useBusy();
  const [read, setRead] = useState(false);
  const [ack, setAck] = useState(false);
  const [email, setEmail] = useState('');
  const [codeFor, setCodeFor] = useState<string | null>(null);
  const [code, setCode] = useState('');
  const [confirmed, setConfirmed] = useState<string | null>(null);
  const [cmsg, setCmsg] = useState<Msg>(null);
  const [drawn, setDrawn] = useState<string | null>(null);
  const [opened] = useState(Date.now());
  const [sign, setSign] = useState<Msg>(null);
  const mailOk = /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email.trim());
  const emailOk = !p.cosign || (confirmed !== null && confirmed === email.trim().toLowerCase());
  const sendCode = () => void run(async () => {
    setCmsg(null); setConfirmed(null);
    const r = await fn<{ email: string; minutes: number }>('companyDocumentSendCode', { request: p.request, email: email.trim() });
    if (!r.ok) { setCmsg({ ok: false, text: r.message }); return; }
    setCodeFor(r.data.email); setCode('');
    setCmsg({ ok: true, text: `We sent a six-digit code to ${r.data.email}. It works for ${r.data.minutes} minutes.` });
  });
  const checkCode = () => void run(async () => {
    setCmsg(null);
    const r = await fn<{ verified: boolean; triesLeft?: number }>('companyDocumentCheckCode', { request: p.request, email: codeFor ?? email.trim(), code });
    if (!r.ok) { setCmsg({ ok: false, text: r.message }); return; }
    if (!r.data.verified) { setCmsg({ ok: false, text: `That code does not match.${r.data.triesLeft !== undefined ? ` ${r.data.triesLeft} tries left.` : ''}` }); return; }
    setConfirmed(codeFor); setCmsg({ ok: true, text: 'Email confirmed.' });
  });
  const doSign = () => void run(async () => {
    setSign(null);
    const r = await fn<{ signed: number; message?: string }>('companyDocumentSign', { document: p.document, version: p.version, request: p.request, sha: p.sha, acknowledged: ack, personalEmail: p.cosign ? email : undefined,
      input: { method: 'drawn', typedName: p.signerName, drawn: drawn ?? undefined, statements: [], secondsToSign: Math.round((Date.now() - opened) / 1000) } });
    if (!r.ok) { setSign({ ok: false, text: r.message }); return; }
    setSign({ ok: true, text: r.data.message ?? 'Signed.' }); ctx.reload();
  });
  return (
    <View>
      <ScrollView testID="cdoc-read" accessibilityLabel={`${p.title}: read to the end`} nestedScrollEnabled scrollEventThrottle={64}
        onScroll={(e) => { const n = e.nativeEvent; if (n.contentOffset.y + n.layoutMeasurement.height >= n.contentSize.height - 24) setRead(true); }}
        onContentSizeChange={(_w, h) => { if (h < 480) setRead(true); }}
        style={{ maxHeight: 480, borderWidth: 1, borderColor: color.line, borderRadius: radius.md, padding: space.md, marginBottom: space.md }}>
        {kids}
        <Small>End of the document.</Small>
      </ScrollView>
      <Check label={`I have read it and had the chance to get legal advice.${!read ? ' Scroll to the end of the document first.' : ''}`} on={ack} onChange={(x) => { if (read) setAck(x); }} testID="cdoc-ack" />
      {p.cosign ? (
        <View testID="cdoc-cosign">
          <Field label="Your personal email (not the shared Admin login): we send a code to it, and it is printed with your signature" value={email} onChangeText={(x) => { setEmail(x); setConfirmed(null); }} keyboardType="email-address" autoCapitalize="none" autoComplete="email" maxLength={200} testID="cdoc-personal-email" />
          <Button label={codeFor ? 'Send a new code' : 'Send me a code'} variant="outline" disabled={!mailOk || busy} hint={!mailOk ? 'Type your own email address first' : undefined} onPress={sendCode} testID="cdoc-send-code" />
          {codeFor && !emailOk ? (
            <View>
              <Field label="6-digit code" value={code} onChangeText={(x) => setCode(x.replace(/\D/g, ''))} keyboardType="number-pad" maxLength={6} autoComplete="one-time-code" testID="cdoc-code" />
              <Button label="Confirm the code" disabled={code.length !== 6 || busy} hint={code.length !== 6 ? 'Type the 6-digit code from the email first.' : undefined} onPress={checkCode} testID="cdoc-check-code" />
            </View>) : null}
          <MsgLine m={cmsg} testID="cdoc-code-msg" />
        </View>) : null}
      {ack && emailOk ? (
        <View testID="cdoc-sign-form">
          <Small style={{ marginBottom: space.sm }}>By pressing Sign you sign this document electronically, with the same effect as signing on paper. We record the time, your IP address and device, and the document's SHA-256 with your signature.</Small>
          <SignaturePad label="Your signature" onSigned={setDrawn} />
          <Button label={busy ? 'Signing' : `Sign as ${p.role}`} onPress={doSign} busy={busy} disabled={!drawn} hint={!drawn ? 'Draw your signature first' : undefined} testID="package-sign" />
          <MsgLine m={sign} />
        </View>) : null}
    </View>
  );
};

type Slot = { slot_id: string; place: number; name: string; role_label: string; confirmed: boolean };
export const CompanyDocFill: ClientComp<{ document: string; version: string; keys: string[]; values: Record<string, string>; slots: Slot[] }> = ({ p, ctx }) => {
  const fn = usePeopleFn();
  const { busy, run } = useBusy();
  const [v, setV] = useState<Record<string, string>>(() => Object.fromEntries(p.keys.map((k) => [k, p.values[k] ?? ''])));
  const [msg, setMsg] = useState<(Exclude<Msg, null> & { slot: string }) | null>(null);
  const shared = p.keys.filter((k) => itemOwner(k) === 0);
  const submit = (slot: Slot, confirm: boolean) => void run(async () => {
    setMsg(null);
    const mine = p.keys.filter((k) => (itemOwner(k) === slot.place || (itemOwner(k) === 0 && slot.place === 1)) && (v[k] ?? '').trim() !== (p.values[k] ?? '').trim());
    const r = await fn<{ ready: boolean; sent: boolean; missing: string[]; unconfirmed: number }>('companyDocumentFill', { document: p.document, version: p.version, slot: slot.slot_id, values: Object.fromEntries(mine.map((k) => [k, v[k] ?? ''])), confirm });
    if (!r.ok) { setMsg({ slot: slot.slot_id, ok: false, text: r.message }); return; }
    const d = r.data;
    setMsg({ slot: slot.slot_id, ok: true, text: d.sent ? 'Everything is filled in and confirmed: it is sent for signing.' : d.missing.length ? `Saved. Still to fill in: ${d.missing.map(fieldLabel).join(', ')}.` : d.unconfirmed ? `Saved. Waiting for ${d.unconfirmed} signer${d.unconfirmed > 1 ? 's' : ''} to confirm the shared details.` : 'Saved.' });
    ctx.reload();
  });
  return (
    <View testID="cdoc-fill">
      <Small style={{ marginBottom: space.md }}>Fill in your part. Each signer fills their own details. The first signer fills the shared details and the others confirm them. When it is complete, the document is sent for signing.</Small>
      {p.slots.map((s) => {
        const own = p.keys.filter((k) => itemOwner(k) === s.place);
        const first = s.place === 1;
        const blank = shared.some((k) => !(p.values[k] ?? '').trim());
        return (
          <View key={s.slot_id} testID="cdoc-fill-slot" accessibilityLabel={`${s.name}'s part`} style={{ marginBottom: space.lg }}>
            <H3>{s.name}, {s.role_label}</H3>
            {own.map((k) => <Field key={k} label={fieldLabel(k)} value={v[k] ?? ''} maxLength={2000} onChangeText={(x) => setV((o) => ({ ...o, [k]: x }))} testID={`cdoc-fill-${k}`} />)}
            {shared.length > 0 ? (
              <View>
                <Text style={[type.label, { marginBottom: space.xs }]}>{first ? 'Shared details (you fill them, the others confirm)' : 'Shared details to confirm'}</Text>
                {first
                  ? shared.map((k) => <Field key={k} label={fieldLabel(k)} value={v[k] ?? ''} maxLength={2000} onChangeText={(x) => setV((o) => ({ ...o, [k]: x }))} testID={`cdoc-fill-${k}`} />)
                  : shared.map((k) => <Row key={k} style={{ justifyContent: 'space-between', alignItems: 'flex-start' }}><Text style={[type.label, { flex: 1 }]}>{fieldLabel(k)}</Text><Text style={[type.body, { flex: 1, textAlign: 'right' }]}>{p.values[k] || 'Not filled in yet'}</Text></Row>)}
              </View>) : null}
            <Button label={first ? 'Save my part' : own.length ? 'Save my part' : 'Save'} onPress={() => submit(s, false)} busy={busy} testID="cdoc-fill-save" />
            {!first && shared.length > 0 ? <Button label={s.confirmed ? 'Confirmed' : 'Confirm the shared details'} variant="outline" disabled={busy || s.confirmed || blank} hint={blank ? 'Fill in every shared blank first' : undefined} onPress={() => submit(s, true)} testID="cdoc-fill-confirm" /> : null}
            {msg?.slot === s.slot_id ? <Notice tone={msg.ok ? 'ok' : 'bad'}>{msg.text}</Notice> : null}
          </View>
        );
      })}
    </View>
  );
};
