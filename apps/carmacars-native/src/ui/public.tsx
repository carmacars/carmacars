import { useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import { useRouter } from 'expo-router';
import { useApp } from '@/app-state';
import { torontoDay } from '@/logic/format';
import { datesProblem } from '@/logic/search';
import { color, space, type } from '@/theme';
import { File, Paths } from 'expo-file-system';
import { RichText } from '@/ui/page';
import { CONTACT_FORM, SAVED_AS_YOU_TYPE } from '../../../../web/src/features/site-pages/copy.ts';
import { Appear, Button, Chip, Field, H2, H3, Notice, P, Row, Small, Wrap } from '@/ui/kit';
import { WhenField } from '@/ui/inputs';
import { BOT_CHECK_FAILED, useBotCheck } from '@/ui/shell';
import { CarRail } from '@/ui/cars';
import { OwnerForm } from '@/ui/pages/owner-form';
import type { Slots } from '@/ui/page';

// The parts a public page fills in itself (src/ui/page.tsx slots): the home search, the car rail and the contact form.

/** The home search (the website's SearchForm): pickup and return, then the free cars for those dates. */
export function DateSearch() {
  const { config } = useApp();
  const router = useRouter();
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const today = torontoDay();
  const problem = datesProblem(from || null, to || null, today, config?.rules.max_days ?? 30);
  return (
    <View style={{ marginTop: space.md }}>
      <Row style={{ alignItems: 'flex-start' }}>
        <WhenField label="Pickup" mode="date" value={from} min={today} onChange={(v) => { setFrom(v); if (to && to <= v) setTo(''); }} testID="home-from" />
        <WhenField label="Return" mode="date" value={to} min={from || today} onChange={setTo} testID="home-to" />
      </Row>
      {problem ? <Notice tone="warn">{problem}</Notice> : null}
      <Button label={from && to && !problem ? 'Find a car' : 'See every car'} onPress={() => router.push({ pathname: '/cars', params: from && to && !problem ? { from, to } : {} } as never)} testID="home-search" />
      <Small style={{ textAlign: 'center' }}>No payment to request.</Small>
    </View>
  );
}

const F = CONTACT_FORM;
type Topic = 'car' | 'booking' | 'dates' | 'owner' | 'billing' | 'other';
type Draft = { topic: Topic; name: string; email: string; phone: string; ref: string; message: string };
// kept in a file (a message can pass the secure store's size), as the request form's draft (book/draft.ts)
const draftFile = () => new File(Paths.document, 'contact-draft.json');
const readDraft = async (): Promise<string | null> => { try { const f = draftFile(); return f.exists ? await f.text() : null; } catch { return null; } };
const keepDraft = (v: string | null) => { try { const f = draftFile(); if (v === null) { if (f.exists) f.delete(); } else { if (!f.exists) f.create(); f.write(v); } } catch { /* not kept */ } };

/** The contact form: the site's own form, words and checks (contact.send runs its submitContact). What is typed is kept
 *  on this phone as it is typed ("Saved as you type"), and cleared once sent. */
export function ContactForm({ reply }: { reply: string }) {
  const { api, me, open } = useApp();
  const bot = useBotCheck();
  const [d, setD] = useState<Draft>({ topic: 'car', name: me?.roles.name ?? '', email: me?.user.email ?? '', phone: me?.user.phone ?? '', ref: '', message: '' });
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [err, setErr] = useState<{ message: string; fields: Record<string, string> } | null>(null);
  const loaded = useRef(false);
  useEffect(() => { void readDraft().then((raw) => { loaded.current = true; if (raw) { try { setD((x) => ({ ...x, ...(JSON.parse(raw) as Partial<Draft>) })); } catch { /* none kept */ } } }); }, []);
  useEffect(() => { if (loaded.current && !sent) keepDraft(JSON.stringify(d)); }, [d, sent]);
  const set = (k: keyof Draft) => (v: string) => { setD((x) => ({ ...x, [k]: v })); if (err?.fields[k]) setErr({ ...err, fields: { ...err.fields, [k]: '' } }); };
  const send = async () => {
    setBusy(true); setErr(null);
    const token = await bot.ask();
    if (token === null) { setBusy(false); setErr({ message: BOT_CHECK_FAILED, fields: {} }); return; }
    const r = await api.call('contact.send', { body: { topic: d.topic, name: d.name, email: d.email || undefined, phone: d.phone || undefined, ref: d.ref || undefined, message: d.message, turnstile: token || undefined } });
    setBusy(false);
    if (r.ok) { setSent(true); keepDraft(null); } else setErr({ message: r.message, fields: r.fieldErrors ?? {} });
  };
  if (sent) return <Appear><View testID="contact-sent"><H3>{F.sentH}</H3><P style={{ marginTop: space.xs }}>{F.sent(reply)}</P><Button label={F.browse} variant="outline" onPress={() => open('/cars')} /></View></Appear>;
  const e = err?.fields ?? {};
  return (
    <View testID="contact-form">
      <H2 style={{ marginTop: 0 }}>{F.h}</H2>
      {err && !Object.values(e).some(Boolean) ? <Notice tone="bad">{err.message}</Notice> : null}
      <Small style={{ marginBottom: space.sm, color: color.ink }}>{F.topic}</Small>
      <Wrap style={{ marginBottom: space.md }}>{F.topics.map(([v, l]) => <Chip key={v} label={l} on={d.topic === v} onPress={() => setD((x) => ({ ...x, topic: v as Topic }))} />)}</Wrap>
      <Field label={F.name} value={d.name} onChangeText={set('name')} autoComplete="name" error={e.name} />
      <Field label={F.email} value={d.email} onChangeText={set('email')} keyboardType="email-address" autoCapitalize="none" autoComplete="email" help={F.emailHint} error={e.email} />
      <Field label={`${F.phone} (${F.optional})`} value={d.phone} onChangeText={set('phone')} keyboardType="phone-pad" autoComplete="tel" error={e.phone} />
      <Field label={`${F.ref} (${F.optional})`} value={d.ref} onChangeText={set('ref')} autoCapitalize="characters" error={e.ref} />
      <Field label={F.message} value={d.message} onChangeText={set('message')} multiline error={e.message} />
      <RichText text={[`${SAVED_AS_YOU_TYPE} `, { label: 'Privacy policy', to: '/privacy' }]} style={[type.small, { marginBottom: space.md }]} />
      <Button label={busy ? F.sending : F.send} onPress={() => void send()} busy={busy} testID="contact-send" />
      {bot.sheet}
    </View>
  );
}

/** The slots every public page screen passes to PageBlocks. */
export const publicSlots: Slots = { search: <DateSearch />, cars: (b) => <CarRail title={b.title} lead={b.lead} limit={b.limit} />, form: (b) => (b.form === 'owner' ? <OwnerForm reply={b.reply ?? ''} email={b.email} /> : <ContactForm reply={b.reply ?? ''} />) };
