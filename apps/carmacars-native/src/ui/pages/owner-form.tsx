import { useState } from 'react';
import { View } from 'react-native';
import { useApp } from '@/app-state';
import type { Address } from '@/logic/book/form';
import { color, space, type } from '@/theme';
import { Appear, Button, Chip, Field, H3, Notice, P, Row, Small, Wrap } from '@/ui/kit';
import { AddressField } from '@/ui/book/AddressField';
import { BOT_CHECK_FAILED, useBotCheck } from '@/ui/shell';
import { RichText } from '@/ui/page';
import { OWNER_FORM as W, SAVED_AS_YOU_TYPE } from '../../../../../web/src/features/site-pages/copy.ts';

// List your car's application form (features/forms/OwnerForm.tsx), on the page as on the website: the same fields, words and
// checks (pages.ownerApply runs the site's submitOwnerApplication; its field messages show under each field).
export function OwnerForm({ reply, email }: { reply: string; email?: string }) {
  const { api, me, open } = useApp();
  const bot = useBotCheck();
  const [v, setV] = useState({ name: me?.roles.name ?? '', phone: me?.user.phone ?? '', email: me?.user.email ?? '', year: '', make: '', model: '', own: '', who: '', mode: 'managed' });
  const [addr, setAddr] = useState<Address>({ label: '', placeId: '' });
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [err, setErr] = useState<{ message: string; fields: Record<string, string> } | null>(null);
  const set = (k: keyof typeof v) => (x: string) => { setV((o) => ({ ...o, [k]: x })); if (err?.fields[k]) setErr({ ...err, fields: { ...err.fields, [k]: '' } }); };
  const send = async () => {
    setBusy(true); setErr(null);
    const token = await bot.ask();
    if (token === null) { setBusy(false); setErr({ message: BOT_CHECK_FAILED, fields: {} }); return; }
    const r = await api.call('pages.ownerApply', { body: { fields: { ...v, carAddress: addr.label, carAddressPlaceId: addr.placeId }, turnstile: token || undefined } });
    setBusy(false);
    if (r.ok) setSent(true); else setErr({ message: r.message, fields: r.fieldErrors ?? {} });
  };
  if (sent) return <Appear><View testID="owner-sent"><H3>{W.sentH}</H3><P style={{ marginTop: space.xs }}>{W.sent(reply)}</P><Button label={W.home} variant="outline" onPress={() => open('/')} /></View></Appear>;
  const e = err?.fields ?? {};
  const pick = (label: string, k: 'own' | 'who', opts: readonly string[]) => (
    <View style={{ marginBottom: space.md }}>
      <Small style={[type.label, { marginBottom: space.xs }]}>{label}</Small>
      <Wrap>{opts.map((o) => <Chip key={o} label={o} on={v[k] === o} onPress={() => set(k)(o)} />)}</Wrap>
      {e[k] ? <Small style={{ color: color.red, marginTop: space.xs }}>{e[k]}</Small> : null}
    </View>
  );
  return (
    <View testID="owner-form">
      {err && !Object.values(e).some(Boolean) ? <Notice tone="bad">{err.message}</Notice> : null}
      <Field label={W.name} value={v.name} onChangeText={set('name')} autoComplete="name" error={e.name} />
      <Field label={W.phone} value={v.phone} onChangeText={set('phone')} keyboardType="phone-pad" autoComplete="tel" error={e.phone} />
      <Field label={W.email} value={v.email} onChangeText={set('email')} keyboardType="email-address" autoCapitalize="none" autoComplete="email" error={e.email} />
      <AddressField label={W.addr} hint={W.addrHint} value={addr} onChange={(a) => { setAddr(a); if (e.carAddress) setErr({ ...err!, fields: { ...e, carAddress: '' } }); }} error={e.carAddress} testID="owner-addr" />
      <Row style={{ alignItems: 'flex-start' }}>
        <View style={{ flex: 1 }}><Field label={W.year} value={v.year} onChangeText={set('year')} keyboardType="number-pad" maxLength={4} placeholder="2021" error={e.year} /></View>
        <View style={{ flex: 1.4 }}><Field label={W.make} value={v.make} onChangeText={set('make')} error={e.make} /></View>
      </Row>
      <Field label={W.model} value={v.model} onChangeText={set('model')} error={e.model} />
      {pick(W.own, 'own', W.owns)}
      {pick(W.who, 'who', W.whos)}
      <Small style={[type.label, { marginBottom: space.xs }]}>{W.mode}</Small>
      <Wrap style={{ marginBottom: space.md }}>{W.modes.map(([k, l]) => <Chip key={k} label={l} on={v.mode === k} onPress={() => set('mode')(k)} />)}</Wrap>
      <RichText text={[`${SAVED_AS_YOU_TYPE} `, { label: 'Privacy policy', to: '/privacy' }]} style={[type.small, { marginBottom: space.md }]} />
      <Button label={busy ? W.sending : W.send} onPress={() => void send()} busy={busy} testID="owner-send" />
      <RichText text={[W.privacy[0], { label: W.privacy[1], to: '/privacy' }, W.privacy[2], ...(email ? [W.ask, { label: email, to: `mailto:${email}` }, '.'] : [])]} style={[type.small, { marginTop: space.sm }]} />
      {bot.sheet}
    </View>
  );
}
