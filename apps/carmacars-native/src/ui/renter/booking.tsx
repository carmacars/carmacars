import { LicenceScan } from '@/ui/licence-scan';
import { SearchList } from '@/ui/search-list';
import { useEffect, useState } from 'react';
import { Linking, Platform, Pressable, Share, Text, View } from 'react-native';
import { File, Paths } from 'expo-file-system';
import { useAct, useApp } from '@/app-state';
import { API_URL, fileBlob, getFlag, photoProblem, setFlag, takePhoto } from '@/native';
import { enablePush, pushIsOn, pushPermission } from '@/push';
import { CARD_ACK, ISSUERS, INSURANCE_COMPANIES, OPCF_ACK, OTHER_INSURER_LABEL, calendarEvents, checkDetails, coverageChoiceProblem, detailFields, detailPayload, googleLink, icsOf, matchInsurer, outlookLink,
  type AddonBox, type BookingView, type DetailsView, type ProtectionView } from '@/logic/renter/shared';
import { color, font, radius, space, type } from '@/theme';
import { Appear, Button, Check, Field, Notice, P, Row, Small } from '@/ui/kit';
import { WhenField } from '@/ui/inputs';
import { AddonList, Choice, Sheet, type AddonPick } from '@/ui/book/parts';
import { Radio, Say } from '@/ui/account/parts';
import { AddressFields, type AddressValue } from '@/ui/account/address';
import { forgetTrip } from './load';
import { PlanCovers } from './plan-covers';
import { Icon } from '@/ui/icons';
import { addToPhoneCalendar, phoneCalendar } from '@/native-calendar';
import { useKept } from '@/ui/use-kept';

// The booking page's forms that change the booking (REQ-844 wave 2), each calling the server action the site's form calls:
// Change my protection (MyProtection), Add an add-on (PortalAddons), a driver's new signing link (DriverLink), the
// secondary contact (SecondaryContactForm), the agreement's details (CompleteDetails), Add to calendar and the alerts invite.

/** A drop-down of the site, as a sheet of choices. */
export function Select({ label, value, options, onChange, placeholder = 'Choose', disabled, testID }: { label: string; value: string; options: Array<[string, string]>; onChange: (v: string) => void; placeholder?: string; disabled?: boolean; testID?: string }) {
  const [open, setOpen] = useState(false);
  const shown = options.find(([v]) => v === value)?.[1];
  return (
    <View style={{ marginBottom: space.md }}>
      <Text style={[type.label, { marginBottom: space.xs }]}>{label}</Text>
      <Pressable testID={testID} accessibilityRole="button" accessibilityLabel={`${label}: ${shown ?? placeholder}`} accessibilityState={{ disabled }} disabled={disabled} onPress={() => setOpen(true)}
        style={{ opacity: disabled ? 0.5 : 1, minHeight: 48, borderWidth: 1.5, borderColor: color.line, borderRadius: radius.sm, paddingHorizontal: space.md, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', backgroundColor: color.field }}>
        <Text style={[type.body, { color: shown ? color.ink : color.muted, flexShrink: 1 }]}>{shown ?? placeholder}</Text><Icon name="down" size={18} tint={color.ink} />
      </Pressable>
      <Sheet open={open} onClose={() => setOpen(false)} title={label}>
        <SearchList items={options} find={([, l]) => l}>{([v, l]) => <Choice label={l} on={v === value} onPress={() => { onChange(v); setOpen(false); }} />}</SearchList>
      </Sheet>
    </View>
  );
}

/** The site's InsurerSelect: the list of insurers, then "Other (type it)" with a text box. */
export function InsurerSelect({ value, onChange, testID }: { value: string; onChange: (v: string) => void; testID?: string }) {
  const [other, setOther] = useState(() => !!value.trim() && !matchInsurer(value));
  const known = matchInsurer(value);
  return (
    <View>
      <Select label="Insurer" value={other ? '__other__' : known ?? ''} placeholder="Choose the insurer" testID={testID}
        options={[...INSURANCE_COMPANIES.map((n) => [n, n] as [string, string]), ['__other__', OTHER_INSURER_LABEL]]}
        onChange={(v) => { if (v === '__other__') { setOther(true); onChange(''); } else { setOther(false); onChange(v); } }} />
      {other ? <Field label="Insurer’s name" value={value} maxLength={120} onChangeText={onChange} /> : null}
    </View>
  );
}

/** A photo of a document put straight into the site's private storage with the one-time link the server gave. */
async function putPhoto(get: (size: number) => Promise<{ ok: true; data: { url: string; headers: Record<string, string>; ticket: string } } | { ok: false; message: string }>, library: boolean): Promise<{ ticket: string } | { error: string } | null> {
  const shot = await takePhoto({ library });
  if (!shot.ok) { const p = photoProblem(shot); return p ? { error: p } : null; }
  const blob = await fileBlob(shot.shot.uri);
  const t = await get(blob.size);
  if (!t.ok) return { error: t.message };
  const url = t.data.url.startsWith('/') ? `${API_URL}${t.data.url}` : t.data.url;
  const put = await fetch(url, { method: 'PUT', body: blob, headers: { ...t.data.headers, 'content-type': 'image/jpeg' } }).catch(() => null);
  if (!put?.ok) return { error: 'The upload did not finish. Try again.' };
  return { ticket: t.data.ticket };
}

// ---------------------------------------------------------------- Change my protection
export function Protection({ number, x, onDone }: { number: string; x: ProtectionView; onDone: () => void }) {
  const { api } = useApp();
  const a = useAct();
  const [open, setOpen] = useState(false);
  const [to, setTo] = useState<1 | 2 | 3 | null>(null);
  const [card, setCard] = useState(x.card);
  const [cardAck, setCardAck] = useState(false);
  const [opcfAck, setOpcfAck] = useState(false);
  const [d, setD] = useState({ insurer_name: '', policy_number: '', policy_expiry: '' });
  const [ticket, setTicket] = useState('');
  const [uploading, setUploading] = useState(false);
  const [reason, setReason] = useState('');
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const pick = x.options.find((o) => o.option === to) ?? null;
  const review = !!pick?.review;
  const local = to ? coverageChoiceProblem(to, to === 2 ? (card ? { result: 'covered', card_id: card, message: '' } : null) : null, cardAck, opcfAck) : null;
  const ready = !!to && !local && (!review || (!!ticket && (to !== 1 || !!(d.insurer_name.trim() && d.policy_number.trim() && d.policy_expiry))));
  const why = !ready ? (!to ? 'Choose the protection you want first' : local ? local : !ticket ? 'Upload the proof of coverage first' : 'Fill in the insurer, policy number and expiry first') : null;
  const upload = async (library: boolean) => {
    setMsg(null); setUploading(true);
    const r = await putPhoto((size) => api.call('renter.protectionProof', { params: { number }, body: { contentType: 'image/jpeg', size } }), library);
    setUploading(false);
    if (r && 'error' in r) setMsg({ ok: false, text: r.error }); else if (r) setTicket(r.ticket);
  };
  const send = async () => {
    if (!to) return;
    setMsg(null);
    const r = await a.act('go', () => api.call('renter.protection', { params: { number }, body: { to, withdraw: undefined, reason: reason.trim() || undefined, card: to === 2 ? card : undefined, card_ack: to === 2 && cardAck, opcf27_ack: to === 1 && opcfAck,
      insurer_name: review && to === 1 ? d.insurer_name : undefined, policy_number: review && to === 1 ? d.policy_number : undefined, policy_expiry: review && to === 1 ? d.policy_expiry : undefined, ticket: review ? ticket : undefined } }));
    if (!r.ok) { setMsg({ ok: false, text: r.message }); return; }
    setMsg({ ok: true, text: r.data.text }); setOpen(false); setTo(null); setTicket(''); forgetTrip(); onDone();
  };
  const withdraw = async () => {
    const r = await a.act('withdraw', () => api.call('renter.protection', { params: { number }, body: { withdraw: true, to: undefined, reason: undefined, card: undefined, card_ack: undefined, opcf27_ack: undefined, insurer_name: undefined, policy_number: undefined, policy_expiry: undefined, ticket: undefined } }));
    setMsg(r.ok ? { ok: true, text: r.data.text } : { ok: false, text: r.message });
    if (r.ok) { forgetTrip(); onDone(); }
  };
  return (
    <View testID="my-protection">
      <P><Text style={type.small}>How damage to the car is covered: </Text><Text style={{ fontFamily: font.semi }} testID="my-protection-now">{x.now}</Text></P>
      {x.request ? <Say tone={x.request.tone} testID="my-protection-request"><Text style={[type.body, { fontFamily: font.semi }]}>{x.request.title}</Text>{x.request.text ? <Text style={type.body}>{x.request.text}</Text> : null}</Say> : null}
      {x.waiting ? <Button label="Withdraw my request" variant="outline" busy={a.busy === 'withdraw'} onPress={() => void withdraw()} testID="my-protection-withdraw" /> : null}
      {!x.waiting && !open ? <Button label="Change my protection" variant="outline" onPress={() => { setOpen(true); setMsg(null); }} testID="my-protection-open" /> : null}
      {open ? (
        <Appear><View testID="my-protection-panel">
          <Text style={[type.label, { marginBottom: space.xs }]}>Choose how the car is covered</Text>
          <Small style={{ marginBottom: space.sm }}>In this order: your credit card if it is on our list and covers this car, else your own auto policy with OPCF 27, else the CarmaCars Protection Plan.</Small>
          {x.options.map((o) => <Radio key={o.option} label={`${o.title}  ${o.change}`} body={o.body} on={to === o.option} disabled={o.disabled} onPress={() => setTo(o.option)} testID={`my-protection-opt-${o.option}`} />)}
          {x.options.some((o) => o.option === 3) ? <PlanCovers /> : null}
          {pick ? <Small style={{ marginBottom: space.sm }}>{pick.preview}</Small> : null}
          {to === 2 ? (<View>
            <Select label="Your credit card" value={card} placeholder="Choose your card" options={x.cards.map((c) => [c.id, c.label] as [string, string])} onChange={setCard} testID="my-protection-card" />
            <Small style={{ marginBottom: space.sm }}>Not on the list? Then it cannot be used here: choose OPCF 27 or the Protection Plan.</Small>
            <Check label={CARD_ACK} on={cardAck} onChange={setCardAck} testID="my-protection-card-ack" />
          </View>) : null}
          {to === 1 ? <Check label={OPCF_ACK} on={opcfAck} onChange={setOpcfAck} testID="my-protection-opcf-ack" /> : null}
          {review ? (<View>
            {to === 1 ? (<>
              <Field label="Insurer" maxLength={120} value={d.insurer_name} onChangeText={(v) => setD({ ...d, insurer_name: v })} />
              <Field label="Policy number" maxLength={60} value={d.policy_number} onChangeText={(v) => setD({ ...d, policy_number: v })} />
              <WhenField label="Policy expiry" mode="date" value={d.policy_expiry} onChange={(v) => setD({ ...d, policy_expiry: v })} />
            </>) : null}
            <Button variant="outline" busy={uploading} testID="my-protection-proof" onPress={() => void upload(false)}
              label={uploading ? 'Uploading' : ticket ? 'Proof added: replace it' : to === 1 ? 'Add your policy (pink slip and OPCF 27 page)' : 'Add your card’s coverage letter'} />
            {!ticket ? <Button variant="outline" label="Choose a photo instead" onPress={() => void upload(true)} /> : null}
          </View>) : null}
          <Field label="Anything we should know (optional)" maxLength={500} value={reason} onChangeText={setReason} />
          {to && local ? <Small style={{ marginBottom: space.sm }}>{local}</Small> : null}
          <Button busy={a.busy === 'go'} disabled={uploading || !ready} hint={why ?? undefined} onPress={() => void send()} testID="my-protection-go"
            label={a.busy === 'go' ? 'Sending' : review ? 'Send for review' : pick && pick.change_cents > 0 ? `Add it for ${pick.change}`.replace('for +', 'for ') : 'Change it'} />
          <Button label="Cancel" variant="ghost" onPress={() => setOpen(false)} />
        </View></Appear>
      ) : null}
      {msg ? <Say tone={msg.ok ? 'ok' : 'bad'} testID="my-protection-msg">{msg.text}</Say> : null}
    </View>
  );
}

// ---------------------------------------------------------------- Add-ons
export function Addons({ number, data, onDone, onPay }: { number: string; data: AddonBox; onDone: () => void; onPay: () => void }) {
  const { api } = useApp();
  const a = useAct();
  const [pick, setPick] = useState<AddonPick[]>([]);
  const [open, setOpen] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const chosen = pick[0] ?? null;
  const opt = chosen ? data.options.find((o) => o.code === chosen.code) ?? null : null;
  const add = async () => {
    if (!chosen) return;
    setMsg(null);
    const r = await a.act('add', () => api.call('renter.addonAdd', { params: { number }, body: { code: chosen.code, quantity: chosen.quantity, hours: chosen.hours ?? undefined } }));
    if (!r.ok) { setMsg({ ok: false, text: r.message }); return; }
    setPick([]);
    setMsg({ ok: true, text: r.data.status === 'pending' ? `${opt?.name ?? 'It'} is asked for. We confirm it and charge your card then.` : r.data.message ?? `${opt?.name ?? 'It'} is added and paid.` });
    forgetTrip(); onDone();
  };
  return (
    <View testID="portal-addons">
      {data.items.length ? data.items.map((x) => (
        <Row key={x.id} style={{ justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: space.xs }}>
          <Text style={[type.body, { color: color.ink, flex: 1 }]}>{x.name}{x.note ? <Text style={[type.small, { color: color.muted }]}>{x.note}</Text> : null}</Text>
          <Text style={[type.body, { fontVariant: ['tabular-nums'] }]}>{x.amount}</Text>
        </Row>)) : <Small style={{ color: color.muted }}>No add-ons on this booking.</Small>}
      {data.can_add ? (<View style={{ marginTop: space.sm }}>
        <Pressable accessibilityRole="button" onPress={() => setOpen(!open)} style={{ minHeight: 44, justifyContent: 'center', alignSelf: 'flex-start' }}><Text style={[type.body, { color: color.red }]}>Add something to your trip</Text></Pressable>
        {open || pick.length ? <Appear>
          <Small style={{ marginVertical: space.sm }}>Until {data.until} (some need more notice). Charged now on your card{data.card_last4 ? ` ending ${data.card_last4}` : ''}.</Small>
          <AddonList options={data.options} value={pick} onChange={(v) => setPick(v.filter((c) => c.code === v[v.length - 1]?.code))} />
          {chosen && opt ? <View testID="portal-addon-price"><Small>{opt.name}: {opt.price}{opt.hst ? ', plus HST' : ''}.{opt.confirm ? ' We confirm it first and charge your card then.' : ''}</Small></View> : null}
          <Button label={a.busy ? 'Adding' : opt?.confirm ? 'Ask for it' : 'Add and pay'} busy={!!a.busy} disabled={!chosen} hint={!chosen ? 'Choose an add-on first' : undefined} onPress={() => void add()} testID="portal-addon-add" />
        </Appear> : null}
      </View>) : null}
      {data.pay_due ? <Button label="Pay for your add-ons" onPress={onPay} testID="portal-addons-pay" /> : null}
      {!data.can_add && !data.items.length ? <Small>Add-ons can be added until {data.cutoff_hours} hours before pickup. Call us if you need something.</Small> : null}
      {msg ? <Small style={msg.ok ? undefined : { color: color.red }}>{msg.text}</Small> : null}
    </View>
  );
}

// ---------------------------------------------------------------- a driver's signing link
export function DriverLink({ number, l }: { number: string; l: BookingView['driver_links'][number] }) {
  const { api } = useApp();
  const a = useAct();
  const [fresh, setFresh] = useState<{ url: string; emailed: string | null } | null>(null);
  const link = fresh?.url ?? (l.expired ? null : l.url);
  const resend = async () => { const r = await a.act('link', () => api.call('renter.driverLink', { params: { number, id: l.signer_id } })); if (r.ok) { setFresh({ url: r.data.url, emailed: r.data.emailed }); forgetTrip(); } };
  return (
    <View testID={`driver-link-${l.signer_id}`} style={{ marginTop: space.xs }}>
      <Small>{fresh ? (fresh.emailed ? `New link emailed to ${fresh.emailed}.` : 'New link made. Copy it and send it to them.') : l.expired ? `The link for ${l.name} has expired.` : `Link valid until ${l.expires}.`}{!fresh && l.sent ? ` ${l.sent}` : ''}</Small>
      <Row style={{ flexWrap: 'wrap', gap: space.sm }}>
        {link ? <Button label="Copy their signing link" variant="outline" onPress={() => void Share.share({ message: link }).catch(() => undefined)} /> : null}
        <Button label={a.busy ? 'Sending' : 'Send a new link'} variant="outline" busy={!!a.busy} onPress={() => void resend()} testID="driver-link-resend" />
      </Row>
      {a.error ? <Small style={{ color: color.red }}>{a.error}</Small> : null}
    </View>
  );
}

// ---------------------------------------------------------------- the secondary contact of this trip
export function SecondaryForm({ number, initial }: { number: string; initial: BookingView['secondary'] }) {
  const { api } = useApp();
  const a = useAct();
  const [f, setF] = useState({ name: initial?.name ?? '', relationship: initial?.relationship ?? '', phone: initial?.phone ?? '', email: initial?.email ?? '' });
  const [scope, setScope] = useState<'booking' | 'both'>('booking');
  const [ok, setOk] = useState(false);
  const set = (k: keyof typeof f) => (v: string) => { setOk(false); setF((x) => ({ ...x, [k]: v })); };
  const save = async () => { const r = await a.act('sc', () => api.call('renter.secondary', { params: { number }, body: { ...f, scope } })); if (r.ok) { setOk(true); forgetTrip(); } };
  return (
    <View testID="trip-secondary-form">
      <Field label="Name" value={f.name} maxLength={120} onChangeText={set('name')} autoComplete="off" />
      <Field label="How they are related to you" value={f.relationship} maxLength={60} placeholder="Spouse, parent, friend" onChangeText={set('relationship')} />
      <Field label="Phone" keyboardType="phone-pad" value={f.phone} onChangeText={set('phone')} />
      <Field label="Email" keyboardType="email-address" autoCapitalize="none" value={f.email} onChangeText={set('email')} help="A phone, an email or both. Leave the name empty to remove the contact." />
      <Text style={[type.label, { marginBottom: space.xs }]}>Use it for</Text>
      <Radio label="This trip only" on={scope === 'booking'} onPress={() => setScope('booking')} />
      <Radio label="This trip and my profile" on={scope === 'both'} onPress={() => setScope('both')} />
      {a.error ? <Say tone="warn">{a.error}</Say> : null}
      {ok ? <Say tone="ok">Saved.</Say> : null}
      <Button variant="outline" label={a.busy ? 'Saving' : 'Save the contact'} busy={!!a.busy} onPress={() => void save()} testID="trip-secondary-form-save" />
    </View>
  );
}

// ---------------------------------------------------------------- Complete your details (the agreement's blanks)
export function DetailsForm({ number, d, onDone, then }: { number: string; d: DetailsView; onDone: () => void; then?: 'sign' | 'pay' }) {
  const { api } = useApp();
  const a = useAct();
  const fields = detailFields(d.missing);
  const [v, setV, drop] = useKept<Record<string, string>>(`complete.${number}`, { province: 'ON', country: 'Canada', licence_issuer: 'ON', ...d.known }, ['card_last4', 'card_issuer']);
  const [errs, setErrs] = useState<Record<string, string>>({});
  if (!fields.length) return null;
  const err = (k: string) => errs[k] ?? a.fieldErrors[k];
  const set = (k: string) => (x: string) => setV((s) => ({ ...s, [k]: x }));
  const n = fields.length === 1;
  // REQ-1322: the licence's own barcode fills the licence, the birth date and an address not given yet
  const scanned = (x: Record<string, string>) => setV((s) => ({ ...s, ...(s.address_line1?.trim() ? Object.fromEntries(Object.entries(x).filter(([k]) => /^(licence_|date_)/.test(k))) : x) }));
  const submit = async () => {
    const vals = v.licence_issuer === 'OTHER' ? { ...v, licence_issuer: v.licence_country ?? '' } : v;
    const e = checkDetails(fields, vals);
    setErrs(e);
    if (Object.keys(e).length) return;
    const r = await a.act('save', () => api.call('renter.details', { params: { number }, body: { p: detailPayload(fields, vals) } }));
    if (r.ok) { drop(); forgetTrip(); onDone(); }
  };
  return (
    <View testID="complete-details">
      <P>{`Your rental agreement needs ${n ? 'this' : 'these'} before you ${then ?? 'sign or pay'}. Add ${n ? 'it' : 'them'} once; the agreement then shows ${n ? 'it' : 'them'}.`}</P>
      {Object.keys(d.known).length ? <Small style={{ marginBottom: space.sm }} >We filled in what you gave us last time. Check it is still right, then save.</Small> : null}
      {fields.some((f) => f.name.startsWith('licence_')) ? <LicenceScan onRead={scanned} /> : null}
      {fields.map((f) => {
        if (f.input === 'address') return <AddressFields key={f.name} idp="pt-cd" value={v as unknown as AddressValue} onChange={(p) => setV((x) => ({ ...x, ...p }))} streetLabel="Home address" lookupLabel="Find your home address"
          errors={{ address_line1: err('address_line1'), city: err('city'), province: err('province'), postal_code: err('postal_code'), country: err('country') }} />;
        if (f.input === 'insurer') return <View key={f.name}><InsurerSelect value={v[f.name] ?? ''} onChange={set(f.name)} testID="complete-insurer" />{err(f.name) ? <Small style={{ color: color.red }}>{err(f.name)}</Small> : null}</View>;
        if (f.input === 'issuer') return (
          <View key={f.name}>
            <Select label={f.label} value={v[f.name] ?? ''} options={[...ISSUERS, ['OTHER', 'Another country']]} onChange={set(f.name)} />
            {v.licence_issuer === 'OTHER' ? <Field label="Country that issued the licence" value={v.licence_country ?? ''} onChangeText={set('licence_country')} /> : null}
          </View>);
        if (f.input === 'date') return <WhenField key={f.name} label={f.label} mode="date" value={v[f.name] ?? ''} onChange={set(f.name)} error={err(f.name)} testID={`complete-${f.name}`} />;
        return <Field key={f.name} label={f.label} value={v[f.name] ?? ''} onChangeText={set(f.name)} help={f.hint} error={err(f.name)} testID={`complete-${f.name}`}
          keyboardType={f.input === 'tel' ? 'phone-pad' : f.input === 'last4' ? 'number-pad' : 'default'} maxLength={f.input === 'last4' ? 4 : undefined} autoCapitalize={f.name === 'licence_number' ? 'characters' : 'sentences'} />;
      })}
      {a.error && !Object.keys(a.fieldErrors).length ? <Notice tone="bad">{a.error}</Notice> : null}
      <Button label={a.busy ? 'Saving' : 'Save my details'} busy={!!a.busy} onPress={() => void submit()} testID="complete-details-save" />
    </View>
  );
}

// ---------------------------------------------------------------- Add to calendar
/** The site's menu: Apple Calendar and other calendars take the .ics (pickup and return, each with a reminder) through the
 *  phone's share sheet; Google Calendar and Outlook open their own new-event page with the pickup filled in. */
export function AddToCalendar({ number, c, site }: { number: string; c: { car: string; pickup: string; ret: string; place: string }; site: string }) {
  const [open, setOpen] = useState(false);
  const events = calendarEvents(number, c.car, c.pickup, c.ret, c.place, `${site.replace(/\/$/, '')}/account/bookings/${number}`);
  const ics = async () => {
    setOpen(false);
    const text = icsOf(events);
    // iPhone: the file itself (Calendar opens it); Android's share sheet takes text only
    if (Platform.OS === 'ios') {
      try { const f = new File(Paths.cache, `${number}.ics`); if (f.exists) f.delete(); f.create(); f.write(text); await Share.share({ url: f.uri, title: `${number}.ics` }); } catch { /* the share sheet was closed */ }
    } else await Share.share({ title: `${number}.ics`, message: text }).catch(() => undefined);
  };
  const web = (url: string) => { setOpen(false); void Linking.openURL(url).catch(() => undefined); };
  const Item = ({ title, note, onPress, id }: { title: string; note: string; onPress: () => void; id: string }) => (
    <Pressable accessibilityRole="menuitem" onPress={onPress} testID={`add-to-calendar-${id}`} style={{ paddingVertical: space.sm, borderBottomWidth: 1, borderBottomColor: color.line }}>
      <Text style={[type.body, { fontFamily: font.semi, color: color.ink }]}>{title}</Text><Small>{note}</Small>
    </Pressable>);
  return (
    <View testID="add-to-calendar">
      <Button label="Add to calendar" variant="outline" size="sm" flat onPress={() => setOpen(true)} testID="add-to-calendar-open" style={{ marginBottom: 0 }} />
      <Sheet open={open} onClose={() => setOpen(false)} title="Add to calendar">
        {/* REQ-1122: the phone's own calendar, through the system's new-event sheet (pickup, then return) */}
        {phoneCalendar ? <Item id="phone" title={Platform.OS === 'ios' ? 'Apple Calendar' : 'This phone\'s calendar'} note="Pickup and return, with a reminder an hour before" onPress={() => { setOpen(false); void addToPhoneCalendar(events); }} /> : null}
        <Item id="google" title="Google Calendar" note="Opens Google with your pickup filled in" onPress={() => web(googleLink(events[0]!))} />
        <Item id="outlook" title="Outlook" note="Opens Outlook with your pickup filled in" onPress={() => web(outlookLink(events[0]!))} />
        <Item id="ics" title="Other calendars (.ics)" note="A file any calendar app opens" onPress={() => void ics()} />
      </Sheet>
    </View>
  );
}

// ---------------------------------------------------------------- the alerts invite once the booking is confirmed
/** The site's PushPrompt at the "booked" moment: its own Not now, kept on this phone. */
export function PushInvite() {
  const { api, config } = useApp();
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const KEY = 'push.moment.booked';
  useEffect(() => {
    if (!config?.push) return;
    void (async () => { if (await pushIsOn() || (await pushPermission()) === 'denied' || await getFlag(KEY)) return; setShow(true); })();
  }, [config?.push]);
  if (!show) return null;
  const later = () => { void setFlag(KEY, 'later'); setShow(false); };
  const on = async () => { setBusy(true); setErr(null); const r = await enablePush(api, 'renter'); setBusy(false); if (r.ok) { void setFlag(KEY, 'on'); setShow(false); } else setErr(r.message); };
  return (
    <Appear><View testID="push-prompt" style={{ backgroundColor: color.field, borderRadius: radius.lg, padding: space.lg, marginBottom: space.md }}>
      <Text style={[type.h3, { color: color.ink }]}>Get your pickup reminders as alerts</Text>
      <Small style={{ marginTop: space.xs }}>Pickup details, return reminders and messages from us on this device, the moment they happen.</Small>
      {err ? <Small style={{ color: color.red, marginTop: space.xs }}>{err}</Small> : null}
      <Row style={{ gap: space.sm, marginTop: space.sm, flexWrap: 'wrap' }}>
        <Button label={busy ? 'Turning on…' : 'Turn on'} busy={busy} onPress={() => void on()} testID="push-prompt-on" />
        <Button label="Not now" variant="ghost" onPress={later} testID="push-prompt-later" />
      </Row>
    </View></Appear>
  );
}
