import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import Svg, { Circle, G, Rect, Text as SvgText } from 'react-native-svg';
import { color, space, type } from '@/theme';
import { Button, Card, Check, Field } from '@/ui/kit';
import { WhenField } from '@/ui/inputs';
import { money } from '@/logic/format';
import { PickupIdentityStep, type IdAnswer } from '@/ui/pickup-identity';
import { UPLOAD_LABEL, type CheckDone, type PickupView } from '../../../../../../web/src/features/pickup-identity/model.ts';
import { DocView } from '../sself/DocView';
import { CardPausedNote, useCardPayments } from '../money/balance';
import { cardOn } from '../money/pure';
import type { ClientCtx } from '../types';
import { B, Fold, Hint, Said, Small, pickPhoto, readPicked, useCall, useRun, wire, type Msg } from './parts';

// The ready check resolved on the spot (web features/field/ReadyResolve.tsx, 0151): what field staff can do about a line that
// is not ready. The database decides every step again (app.field_resolve) and records who did what. Then the car from
// above (CarDiagram.tsx), a tap marks where new damage is, and the staff pickup identity check.
type Licence = { licence_front?: string | null; licence_back?: string | null; selfie?: string | null; expiry: string | null };
export interface Resolve {
  drivers?: Array<{ driver_id: string; name: string; role: string; verified: boolean; licence: Licence }>;
  deposit_cents: number; deposit_offline_cents?: number; deposit_methods?: Array<'e_transfer' | 'cash'>; /** REQ-235: credit card coverage, that card only */ deposit_card_only?: boolean; e_transfer_email?: string | null; selfie_required?: boolean;
  tracker_override_allowed: boolean; tracker_override: { reason: string } | null;
}
const KINDS = [['licence_front', 'Licence, front'], ['licence_back', 'Licence, back'], ['selfie', 'Selfie with the licence']] as const;

/** A driver's identity is not verified: photograph the licence and the person, confirm each check, done. */
export function ResolveIdentity({ job, booking, r, reload }: { job: string; booking: string; r: Resolve; reload: () => void }) {
  return <View testID="fix-identity">{(r.drivers ?? []).filter((d) => !d.verified).map((d) => <DriverCheck key={d.driver_id} job={job} booking={booking} r={r} d={d} reload={reload} />)}</View>;
}
function DriverCheck({ job, booking, r, d, reload }: { job: string; booking: string; r: Resolve; d: NonNullable<Resolve['drivers']>[number]; reload: () => void }) {
  const { fn } = useCall();
  const [msg, setMsg] = useState<Msg>(null);
  const [pending, run] = useRun();
  const [up, runUp] = useRun();
  const [c, setC] = useState({ name: false, photo: false, expiry: false, class: false });
  const [num, setNum] = useState('');
  const [exp, setExp] = useState('');
  const l = d.licence;
  const needExpiry = !l.expiry;
  const kinds = KINDS.filter(([k]) => k !== 'selfie' || r.selfie_required);
  const have = (k: (typeof KINDS)[number][0]) => l[k] === 'submitted' || l[k] === 'approved';
  const missing = kinds.filter(([k]) => !have(k));
  const ticked = c.name && c.photo && c.expiry && c.class;
  const ready = !missing.length && ticked && !(needExpiry && !exp);
  const photo = (kind: string) => runUp(async () => {
    setMsg(null);
    const f = await pickPhoto({ camera: true, front: kind === 'selfie', name: `${kind}.jpg` });
    if (!f.ok) { if (f.message) setMsg({ ok: false, text: f.message }); return; }
    const x = await fn<{ check: string | null }>('booking.staffLicenceUpload', { booking, driver: d.driver_id, kind, file: wire(f.file) });
    if (!x.ok) { setMsg({ ok: false, text: x.message }); return; }
    reload();
    // REQ-886: the licence read runs after the upload, never waited on
    if (x.data?.check) void fn<{ retake: string | null }>('booking.staffLicenceCheck', { check: x.data.check }).then((y) => { if (y.ok && y.data?.retake) setMsg({ ok: false, text: y.data.retake }); });
  });
  const confirm = () => run(async () => {
    const x = await fn('booking.fieldAct', { action: 'identity_in_person', p: { job, driver: d.driver_id, checks: c, licence_number: num || null, licence_expiry: exp || null } });
    setMsg(x.ok ? { ok: true, text: `${d.name}'s licence is checked.` } : { ok: false, text: x.message });
    if (x.ok) reload();
  });
  const tick = (k: keyof typeof c, label: string) => <Check label={label} on={c[k]} onChange={(v) => setC({ ...c, [k]: v })} testID={`fix-check-${k}-${d.role}`} />;
  return (
    <Card testID={`fix-driver-${d.role}`}>
      <Text style={[type.body, { color: color.ink }]}><B>{d.name}</B> {d.role.replace(/_/g, ' ')}</Text>
      {kinds.map(([k, t]) => <Button key={k} label={`${t}: ${have(k) ? 'taken, retake' : l[k] === 'rejected' ? 'rejected, take it again' : 'take the photo'}`} variant="outline" busy={up} onPress={() => photo(k)} testID={`fix-photo-${d.role}-${k}`} />)}
      <Text style={[type.label, { marginVertical: space.xs }]}>Check the original licence in your hand</Text>
      {tick('name', `The name matches the booking (${d.name})`)}
      {tick('photo', 'The photo on the licence is the person in front of me')}
      {tick('expiry', `Valid past the return date${l.expiry ? ` (expires ${l.expiry})` : ''}`)}
      {tick('class', 'Class G2 or G, and no sign of alteration')}
      {needExpiry ? <>
        <Field label="Licence number (from the card)" autoCapitalize="characters" autoCorrect={false} value={num} onChangeText={setNum} testID={`fix-number-${d.role}`} />
        <WhenField label="Expiry date" mode="date" value={exp} onChange={setExp} testID={`fix-expiry-${d.role}`} />
      </> : null}
      <Button label={pending ? 'Saving' : 'The licence checks out'} busy={pending} disabled={up || !ready} onPress={confirm} testID={`fix-identity-confirm-${d.role}`}
        hint={missing.length ? `Take the ${missing.map(([, t]) => t.toLowerCase()).join(', ')} first` : !ticked ? 'Tick the four checks first' : needExpiry && !exp ? 'Add the expiry date first' : undefined} />
      <Said m={msg} />
    </Card>
  );
}

/** The deposit is not taken: a card hold on this phone, or e-Transfer or cash when allowed, or the car goes with it owed. */
export function ResolveDeposit({ job, number, r, declined, back, ctx }: { job: string; number: string; r: Resolve; declined: boolean; back: string; ctx: ClientCtx }) {
  const { fn } = useCall();
  const card = useCardPayments();
  const [msg, setMsg] = useState<Msg>(null);
  const [pending, run] = useRun();
  const [ref, setRef] = useState('');
  const [owed, setOwed] = useState('');
  // REQ-1300: what the renter hands over in cash or by e-Transfer, the amount that is recorded
  const offline = r.deposit_offline_cents ?? r.deposit_cents;
  const methods = r.deposit_methods ?? [];
  const act = (action: string, p: Record<string, unknown>, done: string) => run(async () => {
    const x = await fn('booking.fieldAct', { action, p: { job, ...p } });
    setMsg(x.ok ? { ok: true, text: done } : { ok: false, text: x.message });
    if (x.ok) ctx.reload();
  });
  const hold = () => run(async () => {
    setMsg(null);
    const x = await fn<{ url: string }>('sfield.cardRequest', { booking: number, kind: 'hold', channel: 'device', back });
    if (x.ok) ctx.open(x.data.url); else setMsg({ ok: false, text: x.message });
  });
  return (
    <View testID="fix-deposit">
      <Small style={{ marginBottom: space.sm }}>{`Deposit ${money(r.deposit_cents)}${offline !== r.deposit_cents && !r.deposit_card_only ? ` on a credit card, ${money(offline)} in cash or by e-Transfer` : ''}${declined ? ': the card was declined. Ask for another credit card in the renter\u2019s name.' : '.'}`}</Small>
      {cardOn(card) ? <Button label="Card hold: hand this phone to the renter" busy={pending} onPress={hold} testID="fix-deposit-card" /> : r.deposit_card_only ? <Small testID="fix-deposit-paused">Card payments are paused. Call the office before you hand over the car.</Small> : <CardPausedNote compact card={card} bookingNumber={number} depositCents={offline} />}
      {r.deposit_card_only ? <Small testID="fix-deposit-card-only">Credit card coverage: the deposit goes on that card only. No cash or e-Transfer. For another way, call the office.</Small> : null}
      {methods.includes('e_transfer') ? <Fold summary="Paid by e-Transfer" testID="fix-deposit-etransfer">
        <Small style={{ marginBottom: space.sm }}>{`The renter sends ${money(offline)}${r.e_transfer_email ? ` to ${r.e_transfer_email}` : ''} and shows you the confirmation with its reference number.`}</Small>
        <Field label="e-Transfer reference number" autoCapitalize="characters" autoCorrect={false} value={ref} onChangeText={setRef} testID="fix-etransfer-ref" />
        <Button label={pending ? 'Saving' : 'Record the e-Transfer'} busy={pending} disabled={ref.trim().length < 3} hint={ref.trim().length < 3 ? 'Enter the reference first (3 characters or more)' : undefined} testID="fix-etransfer-save"
          onPress={() => act('deposit_offline', { method: 'e_transfer', reference: ref.trim() }, 'Deposit recorded as e-Transfer.')} />
      </Fold> : null}
      {methods.includes('cash') ? <Fold summary="Paid in cash" testID="fix-deposit-cash">
        <Small style={{ marginBottom: space.sm }}>{`Count ${money(offline)} in front of the renter, keep it apart, and bring it to the office: Finance gets a task to collect it from you.`}</Small>
        <Button label={pending ? 'Saving' : `I received ${money(offline)} in cash`} busy={pending} onPress={() => act('deposit_offline', { method: 'cash' }, 'Cash deposit recorded. Hand it to Finance.')} testID="fix-cash-save" />
      </Fold> : null}
      <Fold summary="Let the car go with the deposit owed" testID="fix-deposit-owed">
        <Hint>Only when the renter cannot place it now. They are asked for it each morning; after 48 hours an Admin gets a To do.</Hint>
        <Field label="Why the car goes before the deposit is taken" value={owed} onChangeText={setOwed} testID="fix-owed-reason" />
        <Button label={pending ? 'Saving' : 'Let it go with the deposit owed'} busy={pending} disabled={owed.trim().length < 5} hint={owed.trim().length < 5 ? 'Say what is owed first (5 characters or more)' : undefined} testID="fix-owed-save"
          onPress={() => act('deposit_pending_allow', { reason: owed.trim() }, 'Done. Go on with the check-in; the deposit stays owed.')} />
      </Fold>
      <Said m={msg} />
    </View>
  );
}

/** The identity check of the person at the car, for staff (the field checklist and the one-screen check-in). */
export function StaffIdentity({ booking, call, ctx, onChecked }: { booking: string; call: 'ops_read' | 'field_read'; ctx: ClientCtx; onChecked?: (r: CheckDone) => void }) {
  const { fn } = useCall();
  return (
    <PickupIdentityStep staff onChecked={onChecked} load={() => fn<PickupView>('booking.pickupIdentityLoad', { booking })}
      check={async (shots, card): Promise<IdAnswer> => {
        const files: Record<string, unknown> = {};
        for (const k of ['front', 'back'] as const) {
          const s = shots[k]; if (!s) continue;
          const f = await readPicked(s.uri, `${k}.jpg`);
          if (!f) return { ok: false, message: 'The photo could not be read. Try again.' };
          files[k] = wire(f);
        }
        return fn<CheckDone>('booking.pickupIdentityCheck', { booking, ...files, card_last4: card.last4, card_name: card.name });
      }}
      person={(v) => {
        const d = v.drivers.find((x) => x.role === 'renter');
        return [...(d?.on_file ?? []), ...(d?.at_pickup ?? [])].map((u) => {
          const label = UPLOAD_LABEL[u.kind] ?? u.kind.replace(/_/g, ' ');
          return <View key={u.id} style={{ marginBottom: space.sm }}><Small><B>{label}</B></Small><DocView p={{ upload: u.id, call, label, testId: `pid-view-${u.kind}` }} ctx={ctx} /></View>;
        });
      }} />
  );
}

/** The car from above, front at the top: marks are labelled circles, a tap answers where (0 to 1 of the width and the height). */
export interface Mark { label: string; position?: { x: number; y: number } | null; old?: boolean }
const W = 150; const H = 300;
export function CarDiagram({ marks, picked, onPick }: { marks: Mark[]; picked: { x: number; y: number } | null; onPick: (p: { x: number; y: number }) => void }) {
  const at = (n: number, of: number) => Math.round(Math.max(0, Math.min(1, n / of)) * 100) / 100;
  const ink = color.ink; const red = color.red;
  return (
    <Pressable testID="car-diagram" accessibilityRole="image" accessibilityLabel={`Car diagram, front at the top. ${marks.length ? `Marks: ${marks.map((m) => m.label).join(', ')}.` : 'No marks.'}`}
      onPress={(e) => onPick({ x: at(e.nativeEvent.locationX, W), y: at(e.nativeEvent.locationY, H) })} style={{ width: W, height: H, alignSelf: 'center', marginBottom: space.sm }}>
      <View pointerEvents="none"><Svg width={W} height={H} viewBox="0 0 100 200">
        <Rect x="18" y="8" width="64" height="184" rx="22" fill={color.white} stroke={ink} strokeWidth="2" />
        <Rect x="26" y="48" width="48" height="30" rx="6" fill={color.track} stroke={ink} /><Rect x="26" y="128" width="48" height="24" rx="6" fill={color.track} stroke={ink} />
        {[[10, 34], [82, 34], [10, 140], [82, 140]].map(([x, y]) => <Rect key={`${x}-${y}`} x={x} y={y} width="8" height="26" rx="3" fill={ink} />)}
        <SvgText x="50" y="22" textAnchor="middle" fontSize="8" fill={ink}>FRONT</SvgText><SvgText x="50" y="186" textAnchor="middle" fontSize="8" fill={ink}>REAR</SvgText>
        {marks.filter((m) => m.position).map((m, i) => (
          <G key={`${m.label}-${i}`} transform={`translate(${m.position!.x * 100} ${m.position!.y * 200})`}>
            <Circle r="6" fill={m.old ? color.white : red} stroke={red} strokeWidth="2" /><SvgText y="3" textAnchor="middle" fontSize="6" fill={m.old ? red : color.white}>{m.label}</SvgText>
          </G>))}
        {picked ? <Circle cx={picked.x * 100} cy={picked.y * 200} r="7" fill="none" stroke={ink} strokeWidth="2" strokeDasharray="3 2" /> : null}
      </Svg></View>
    </Pressable>
  );
}
