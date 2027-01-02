import { useState, type ReactNode } from 'react';
import { Text, View } from 'react-native';
import { AI_NO, mayUseAi } from '@/ai-permission';
import { photoProblem, takePhoto, type Shot } from '@/native';
import { ID_TARGET_BYTES } from '@/shared';
import { color, space, type } from '@/theme';
import { Button, Chip, Notice, Row, Small, Wrap } from '@/ui/kit';
import { Fold } from '@/ui/clients/booking/parts';
import { FLAG_TITLE, cardWords, outcomeWords, resultLines, type Answer, type CheckDone, type LastCheck, type PickupView } from '../../../../web/src/features/pickup-identity/model.ts';

// The pickup identity check (web features/pickup-identity/PickupIdentityStep.tsx, 3292 and 3293): is the person taking the
// car the renter? One optional step, folded until opened. Staff photograph the licence the person is holding and answer for
// the card (never photographed); a renter photographs their licence and takes a selfie. It never stops the handover.
export type IdShots = Partial<Record<'front' | 'back' | 'selfie', Shot>>;
export type IdAnswer = { ok: true; data: CheckDone } | { ok: false; message: string };
export function PickupIdentityStep({ staff, load, check, last = null, onChecked, person }: {
  staff: boolean; /** staff: what the booking has on file */ load?: () => Promise<{ ok: true; data: PickupView } | { ok: false; message: string }>;
  check: (shots: IdShots, card: { last4: Answer; name: Answer }) => Promise<IdAnswer>; /** renter: the check made before */ last?: LastCheck | null;
  onChecked?: (r: CheckDone) => void; /** staff: the photos on file, side by side */ person?: (v: PickupView) => ReactNode;
}) {
  const [view, setView] = useState<PickupView | null>(null);
  const [asked, setAsked] = useState(false);
  const [shots, setShots] = useState<IdShots>({});
  const [last4, setLast4] = useState<Answer>('');
  const [cname, setCname] = useState<Answer>('');
  const [done, setDone] = useState<CheckDone | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const read = async () => { if (!load) return; const r = await load(); if (r.ok) setView(r.data); else setErr(r.message); };
  const onOpen = () => { if (!asked) { setAsked(true); void read(); } };
  const take = async (k: keyof IdShots) => {
    setErr(null);
    if (!staff && !(await mayUseAi('licence'))) { setErr(AI_NO.licence); return; }
    const r = await takePhoto({ front: k === 'selfie', target: ID_TARGET_BYTES });
    if (!r.ok) { setErr(photoProblem(r)); return; }
    setDone(null); setShots((s) => ({ ...s, [k]: r.shot }));
  };
  const go = async () => {
    setErr(null); setBusy(true);
    const r = await check(shots, { last4, name: cname }).catch(() => ({ ok: false as const, message: 'No connection. Try again when you have signal.' }));
    setBusy(false);
    if (!r.ok) { setErr(r.message); return; }
    setDone(r.data); setShots({}); onChecked?.(r.data); void read();
  };
  const ready = Boolean(shots.front || shots.selfie || last4 || cname);
  const shot = (k: keyof IdShots, label: string, hint: string) => (
    <View style={{ marginBottom: space.sm }}>
      <Text style={type.label}>{label}</Text>
      <Small testID={`pid-${k}-state`}>{shots[k] ? 'Photo ready. Take it again to replace it.' : hint}</Small>
      <Button label={shots[k] ? 'Take it again' : k === 'selfie' ? 'Take the selfie' : 'Take the photo'} variant="outline" disabled={busy} onPress={() => void take(k)} testID={`pid-${k}`} />
    </View>
  );
  const ask = (q: string, value: Answer, set: (a: Answer) => void, name: string) => (
    <View style={{ marginBottom: space.sm }} testID={`pid-${name}`}>
      <Text style={[type.label, { marginBottom: space.xs }]}>{q}</Text>
      <Wrap>{(['yes', 'no'] as const).map((a) => <Chip key={a} label={a === 'yes' ? 'Yes' : 'No'} on={value === a} onPress={() => { set(value === a ? '' : a); setDone(null); }} testID={`pid-${name}-${a}`} />)}</Wrap>
    </View>
  );
  const before = view?.last ?? last;
  const shown = done ?? before;
  const who = view?.drivers.find((d) => d.role === 'renter') ?? null;
  return (
    <View testID="pickup-identity"><Fold summary={staff ? 'Check it is the renter: photo of the licence they are holding (optional)' : 'Confirm it is you: a photo of your licence and a selfie (optional)'} testID="pid-open" onOpen={onOpen}>
      <Small style={{ marginBottom: space.sm }}>{staff
        ? 'Take a photo of the physical licence the person in front of you is holding. It is compared with the licence and selfie on this booking. You can skip this step: it never stops the handover.'
        : 'Take a photo of your driver\'s licence and a selfie now. They are compared with the ones on your booking, to confirm the car goes to you. You can skip this step.'}</Small>
      {staff && view?.marked ? <Notice tone="bad" title={FLAG_TITLE} testID="pid-marked">This booking is marked. Fleet and Admin have a To do for it.</Notice> : null}
      {shot('front', staff ? 'The licence they are holding (front)' : 'Your licence (front)', 'Whole card, sharp, no glare.')}
      {staff ? shot('back', 'Back of the licence (optional)', 'The barcode on the back is read exactly.') : shot('selfie', 'A selfie, now', 'Face the camera, in good light.')}
      {staff && view ? <>
        {person?.(view)}
        {who ? <Small testID="pid-on-file">{`On file: ${who.name}${who.licence_number ? ` · licence ${who.licence_number}` : ''}${who.licence_expiry ? ` · expires ${who.licence_expiry}` : ''}`}</Small> : null}
        <View testID="pid-card" style={{ marginVertical: space.sm }}>
          <Text style={type.h3}>Show the card used to pay</Text>
          <Small>{`Card on file: ${cardWords(view.card)}`}</Small>
          <Small>{`Name on the booking: ${view.booking_name ?? who?.name ?? ''}`}</Small>
          {view.coverage_card ? <Small style={{ color: color.ink }}>This rental is covered by the renter&apos;s credit card: the card must be in the renter&apos;s own name.</Small> : null}
          <Small style={{ marginBottom: space.sm }}>Look at the card. Do not photograph it and do not write its number down.</Small>
          {view.card?.last4 ? ask(`Does the card they showed end in ${view.card.last4}?`, last4, setLast4, 'last4') : null}
          {ask('Is the name on the card the name on the ID?', cname, setCname, 'cname')}
        </View></> : null}
      <Button label={busy ? 'Checking' : 'Check now'} busy={busy} disabled={!ready} onPress={() => void go()} testID="pid-check"
        hint={!ready ? (staff ? 'Take the photo of the licence first, or answer for the card.' : 'Take the photo of your licence or the selfie first.') : undefined} />
      {err ? <Notice tone="bad" testID="pid-error">{err}</Notice> : null}
      {shown ? <View testID="pid-result">
        {shown.outcome === 'mismatch' && staff ? <Notice tone="bad" title={FLAG_TITLE}>{`${shown.mismatches.join('. ')}${shown.coverage_problem ? '. Coverage problem: credit card coverage needs a card in the renter\'s own name.' : ''}`}</Notice> : null}
        <Small style={{ color: color.ink }}>{outcomeWords(shown.outcome, staff)}</Small>
        {resultLines(shown.results, staff).map((l) => <Row key={l.key} style={{ justifyContent: 'space-between' }}><Small>{l.label}</Small><Small testID={`pid-r-${l.key}`} style={{ color: l.result === 'mismatch' ? color.red : l.result === 'match' ? color.ok : color.muted }}>{l.word}</Small></Row>)}
      </View> : null}
    </Fold></View>
  );
}
