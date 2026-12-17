import { useState } from 'react';
import { View } from 'react-native';
import { useRouter } from 'expo-router';
import { useApp } from '@/app-state';
import { torontoDay } from '@/logic/format';
import { datesProblem } from '@/logic/search';
import { space } from '@/theme';
import { Button, Chip, Field, Notice, Row, Small, Wrap } from '@/ui/kit';
import { WhenField } from '@/ui/inputs';
import { BOT_CHECK_FAILED, useBotCheck } from '@/ui/shell';
import { CarRail } from '@/ui/cars';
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

const TOPICS = [['car', 'A car'], ['booking', 'A booking'], ['dates', 'Dates'], ['owner', 'Listing my car'], ['billing', 'A charge'], ['other', 'Something else']] as const;
type Topic = (typeof TOPICS)[number][0];

/** The contact form: the site's own form and checks (contact.send runs its submitContact). */
export function ContactForm() {
  const { api, me } = useApp();
  const bot = useBotCheck();
  const [topic, setTopic] = useState<Topic>('car');
  const [name, setName] = useState(me?.roles.name ?? '');
  const [email, setEmail] = useState(me?.user.email ?? '');
  const [phone, setPhone] = useState(me?.user.phone ?? '');
  const [ref, setRef] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [out, setOut] = useState<{ ok: boolean; text: string } | null>(null);
  const send = async () => {
    setBusy(true); setOut(null);
    const token = await bot.ask();
    if (token === null) { setBusy(false); setOut({ ok: false, text: BOT_CHECK_FAILED }); return; }
    const r = await api.call('contact.send', { body: { topic, name, email: email || undefined, phone: phone || undefined, ref: ref || undefined, message, turnstile: token || undefined } });
    setBusy(false);
    if (r.ok) { setMessage(''); setOut({ ok: true, text: 'Sent. A person replies soon.' }); } else setOut({ ok: false, text: r.message });
  };
  if (out?.ok) return <Notice tone="ok" title="Message sent">{out.text}</Notice>;
  return (
    <View testID="contact-form">
      <Small style={{ marginBottom: space.sm }}>What is it about?</Small>
      <Wrap style={{ marginBottom: space.md }}>{TOPICS.map(([v, l]) => <Chip key={v} label={l} on={topic === v} onPress={() => setTopic(v)} />)}</Wrap>
      <Field label="Your name" value={name} onChangeText={setName} autoComplete="name" />
      <Field label="Email" value={email} onChangeText={setEmail} keyboardType="email-address" autoCapitalize="none" autoComplete="email" />
      <Field label="Mobile" value={phone} onChangeText={setPhone} keyboardType="phone-pad" autoComplete="tel" help="Your email or a mobile number, so we can reply." />
      {topic === 'booking' || topic === 'billing' ? <Field label="Booking number (optional)" value={ref} onChangeText={setRef} autoCapitalize="characters" /> : null}
      <Field label="Message" value={message} onChangeText={setMessage} multiline />
      {out ? <Notice tone="bad">{out.text}</Notice> : null}
      <Button label="Send" onPress={() => void send()} busy={busy} disabled={name.trim().length < 2 || message.trim().length < 10 || (!email && !phone)} testID="contact-send" />
      {bot.sheet}
    </View>
  );
}

/** The slots every public page screen passes to PageBlocks. */
export const publicSlots: Slots = { search: <DateSearch />, cars: (b) => <CarRail title={b.title} lead={b.lead} limit={b.limit} />, form: <ContactForm /> };
