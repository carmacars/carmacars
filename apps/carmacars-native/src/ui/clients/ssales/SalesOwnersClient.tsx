import { useEffect, useRef, useState } from 'react';
import { Pressable, Switch, Text, View } from 'react-native';
import { color, space, TOUCH, type } from '@/theme';
import { Appear, Button, Field, Row } from '@/ui/kit';
import { usePortalAct } from '@/api/portal';
import type { ClientComp, ClientProps } from '../types';
import { Msg, Pick, Radio, Sheet, shareLink } from './parts';

// web features/sales/SalesOwnersClient.tsx: the buttons of Owners you bring in (migration 0340): invite an owner, copy
// the personal link, ask for a commission. Each form opens in a dialog and says what happened under the button.
type Res = { ok: true; data: unknown } | { ok: false; message: string; fieldErrors?: Record<string, string> } | null;
interface OwnerRequest { kind: 'flat' | 'percent'; amount_cents: number | null; rate_bps: number | null; base: 'company_share' | 'car_revenue' | null; months: number | null; while_enrolled: boolean; note: string | null }

function Invite({ ctx }: ClientProps<Record<string, never>>) {
  const act = usePortalAct();
  const [open, setOpen] = useState(false);
  const [v, setV] = useState({ name: '', email: '', phone: '', asked: false });
  const [res, setRes] = useState<Res>(null);
  const [done, setDone] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const err = (k: string) => (res && !res.ok ? res.fieldErrors?.[k] : undefined);
  const send = async () => {
    setPending(true);
    const r = await act<{ email: string }>('fn', 'ssales.inviteOwner', v);
    setPending(false);
    setRes(r);
    if (r.ok) { setOpen(false); setDone(`Invitation sent to ${r.data.email}.`); setV({ name: '', email: '', phone: '', asked: false }); ctx.reload(); }
  };
  return (
    <View style={{ gap: space.xs }}>
      <Button testID="so-invite-open" label="Invite an owner" hint="Opens a dialog" onPress={() => { setRes(null); setDone(null); setOpen(true); }} style={{ alignSelf: 'flex-start' }} />
      {done ? <Appear><Text testID="so-invite-done" accessibilityLiveRegion="polite" style={type.small}>{done}</Text></Appear> : null}
      <Sheet open={open} title="Invite an owner" close={() => setOpen(false)}>
        <View testID="so-invite-form">
          <Text style={[type.small, { marginBottom: space.md }]}>They get an email with your link to apply. The application is credited to you.</Text>
          <Field testID="so-invite-name" label="Owner's name" autoComplete="off" value={v.name} onChangeText={(t) => setV({ ...v, name: t })} error={err('name')} />
          <Field testID="so-invite-email" label="Email" keyboardType="email-address" autoCapitalize="none" autoComplete="off" value={v.email} onChangeText={(t) => setV({ ...v, email: t })} error={err('email')} />
          <Field testID="so-invite-phone" label="Phone (optional)" keyboardType="phone-pad" autoComplete="off" value={v.phone} onChangeText={(t) => setV({ ...v, phone: t })} />
          <Pressable testID="so-invite-asked" accessibilityRole="switch" accessibilityState={{ checked: v.asked }} accessibilityLabel="The owner asked me to send it" onPress={() => setV({ ...v, asked: !v.asked })}
            style={{ minHeight: TOUCH, flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
            <Switch style={{ alignSelf: 'center' }} value={v.asked} onValueChange={(a) => setV({ ...v, asked: a })} trackColor={{ true: color.red, false: color.line }} thumbColor={color.white} importantForAccessibility="no" accessibilityElementsHidden />
            <Text style={[type.body, { flex: 1 }]}>The owner asked me to send it</Text>
          </Pressable>
          {err('asked') ? <Text accessibilityRole="alert" style={[type.small, { color: color.red }]}>{err('asked')}</Text> : null}
          {res && !res.ok && !res.fieldErrors ? <Msg ok={false} text={res.message} /> : null}
          <Row style={{ marginTop: space.md, flexWrap: 'wrap' }}>
            <Button testID="so-invite-send" label={pending ? 'Sending' : 'Send the invitation'} busy={pending} onPress={() => void send()} />
            <Button variant="ghost" label="Cancel" onPress={() => setOpen(false)} />
          </Row>
        </View>
      </Sheet>
    </View>
  );
}
export const InviteOwner: ClientComp<Record<string, never>> = (props) => <Invite {...props} />;

function Copy({ p: { url } }: ClientProps<{ url: string }>) {
  const [copied, setCopied] = useState(false);
  const t = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (t.current) clearTimeout(t.current); }, []);
  return <Button testID="so-copy-link" variant="outline" label={copied ? 'Link copied' : 'Copy my owner link'} hint={url} style={{ alignSelf: 'flex-start' }}
    onPress={() => void shareLink(url).then((ok) => { if (!ok) return; setCopied(true); t.current = setTimeout(() => setCopied(false), 2500); })} />;
}
export const CopyLink: ClientComp<{ url: string }> = (props) => <Copy {...props} />;

const money = (c: number | null | undefined) => (c ? (c / 100).toFixed(2).replace(/\.00$/, '') : '');
const pct = (b: number | null | undefined) => (b ? String(b / 100) : '');
type AP = { ownerId: string; ownerName: string; current: OwnerRequest | null };

function Ask({ p: { ownerId, ownerName, current }, ctx }: ClientProps<AP>) {
  const act = usePortalAct();
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState<'flat' | 'percent'>(current?.kind ?? 'flat');
  const [amount, setAmount] = useState(money(current?.amount_cents));
  const [rate, setRate] = useState(pct(current?.rate_bps));
  const [base, setBase] = useState<string>(current?.base ?? 'company_share');
  const [duration, setDuration] = useState<'months' | 'while'>(current?.while_enrolled ? 'while' : 'months');
  const [months, setMonths] = useState(current?.months ? String(current.months) : '');
  const [note, setNote] = useState(current?.note ?? '');
  const [res, setRes] = useState<Res>(null);
  const [pending, setPending] = useState(false);
  const send = async () => {
    const n = (s: string) => Number(s.replace(/[$,%\s]/g, ''));
    setPending(true);
    const r = await act('fn', 'ssales.askCommission', kind === 'flat'
      ? { owner_id: ownerId, kind, amount_cents: Math.round(n(amount) * 100), note }
      : { owner_id: ownerId, kind, rate_bps: Math.round(n(rate) * 100), base, duration, months: duration === 'months' ? n(months) : undefined, note });
    setPending(false);
    setRes(r);
    if (r.ok) { setOpen(false); ctx.reload(); }
  };
  return (
    <>
      <Button testID={`so-ask-${ownerId}`} variant="outline" hint="Opens a dialog" label={current ? 'Change my request' : 'Ask for a commission'} onPress={() => { setRes(null); setOpen(true); }} style={{ alignSelf: 'flex-start' }} />
      <Sheet open={open} title={`Commission for ${ownerName}`} close={() => setOpen(false)}>
        <View testID="so-ask-form">
          <View accessibilityRole="radiogroup" accessibilityLabel="What you ask for" style={{ marginBottom: space.md }}>
            <Text style={[type.label, { marginBottom: space.xs }]}>What you ask for</Text>
            <Radio testID="so-ask-flat" label="A flat amount" on={kind === 'flat'} onPress={() => setKind('flat')} />
            <Radio testID="so-ask-percent" label="A percent" on={kind === 'percent'} onPress={() => setKind('percent')} />
          </View>
          {kind === 'flat' ? (
            <Field testID="so-ask-amount" label="Amount (CA$)" help="Paid once, at the owner's first paid rental." keyboardType="decimal-pad" value={amount} onChangeText={setAmount} />
          ) : (<>
            <Field testID="so-ask-rate" label="Percent (%)" keyboardType="decimal-pad" value={rate} onChangeText={setRate} />
            <Pick testID="so-ask-base" label="Of" value={base} options={[['company_share', "The company's share of their cars' rentals"], ['car_revenue', "Their cars' rental revenue"]]} onChange={setBase} />
            <Pick testID="so-ask-duration" label="For how long" value={duration} options={[['months', 'A number of months'], ['while', 'As long as the car is with us']]} onChange={setDuration} />
            {duration === 'months' ? <Field testID="so-ask-months" label="Months" keyboardType="number-pad" value={months} onChangeText={setMonths} /> : null}
          </>)}
          <Field label="Note for the Admin (optional)" multiline numberOfLines={2} maxLength={1000} value={note} onChangeText={setNote} />
          {res && !res.ok ? <View testID="so-ask-error"><Msg ok={false} text={res.message} /></View> : null}
          <Row style={{ marginTop: space.md, flexWrap: 'wrap' }}>
            <Button testID="so-ask-send" label={pending ? 'Sending' : current ? 'Update my request' : 'Send to an Admin'} busy={pending} onPress={() => void send()} />
            <Button variant="ghost" label="Cancel" onPress={() => setOpen(false)} />
          </Row>
        </View>
      </Sheet>
    </>
  );
}
export const AskCommission: ClientComp<AP> = (props) => <Ask {...props} />;
