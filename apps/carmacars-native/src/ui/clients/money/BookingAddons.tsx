import { useState } from 'react';
import { Text, View } from 'react-native';
import { color, space, type } from '@/theme';
import { Field } from '@/ui/kit';
import type { ClientComp, ClientCtx } from '../types';
import { money, type BookingAddon } from './pure';
import { B, Btn, Msg, refusal, Small, useMoneyAct, useRun, type ActResult, type MsgState } from './parts';

// REQ-842: web/src/features/addons/BookingAddons.tsx#BookingAddons and WinterTireCard.tsx#WinterTireCard.

interface AddonsProps { items: BookingAddon[]; status: string; refresh: string[]; canRemove?: boolean }
export const BookingAddons: ClientComp<AddonsProps> = ({ p, ctx }) => <Addons {...p} ctx={ctx} />;

function Addons({ items, status, refresh, canRemove = true, ctx }: AddonsProps & { ctx: ClientCtx }) {
  const { fn } = useMoneyAct();
  const [pending, start] = useRun();
  const [msg, setMsg] = useState<string | null>(null);
  const [removing, setRemoving] = useState<string | null>(null);
  const [reason, setReason] = useState('');
  const live = ['confirmed', 'on_rent'].includes(status);
  if (!items.length) return <Small muted>No add-ons.</Small>;
  const run = (f: () => Promise<{ ok: boolean; message?: string }>, done: string) => start(async () => {
    const r = await f(); setMsg(r.ok ? done : (r.message ?? 'Not done.')); if (r.ok) { setRemoving(null); setReason(''); ctx.reload(); }
  });
  const plain = (r: ActResult) => (r.ok ? { ok: true } : { ok: false, message: refusal(r) });
  return (
    <View testID="booking-addons">
      {items.map((a) => (
        <View key={a.id} style={{ paddingVertical: space.sm, borderBottomWidth: 0.5, borderBottomColor: color.line, gap: 2 }}>
          <Text style={[type.body, { color: color.ink }]}><B>{a.quantity > 1 ? `${a.quantity} x ` : ''}{a.name}</B>{a.hours ? `, ${+a.hours} hours` : ''}</Text>
          <Text style={type.small}>{a.amount_cents !== null ? money((a.amount_cents ?? 0) + (a.hst_cents ?? 0), { cents: true }) + ' with HST' : 'not charged yet'}
            {a.status === 'pending' ? ' · waiting for confirmation' : ''}{a.after_booking ? ' · added after booking' : ''}{a.paid ? ' · paid' : a.amount_cents !== null ? ' · unpaid' : ''}
            {a.prepaid_fuel ? ' · prepaid fuel' : ''}{a.kept_on_cancel ? ' · kept on the cancellation' : ''}</Text>
          {live && a.status === 'pending' ? <>
            <Btn label={`Confirm${a.after_booking ? ' and charge' : ''}`} disabled={pending} testID={`addon-confirm-${a.code}`}
              onPress={() => run(async () => { const r = await fn<{ message: string | null }>('money.staffAddonConfirm', { id: a.id, ok: true, refresh }); return r.ok ? { ok: true, message: r.data.message ?? undefined } : plain(r); }, 'Confirmed.')} />
            <Btn kind="quiet" label="Decline" disabled={pending}
              onPress={() => run(async () => plain(await fn('money.staffAddonConfirm', { id: a.id, ok: false, note: 'Not available', refresh })), 'Declined.')} />
          </> : null}
          {live && canRemove && a.status === 'confirmed' && removing !== a.id ? <Btn kind="quiet" label="Remove" onPress={() => setRemoving(a.id)} testID={`addon-remove-${a.code}`} /> : null}
          {removing === a.id ? <View>
            <Field label="Reason" placeholder="Reason" value={reason} onChangeText={setReason} />
            <Btn kind="danger" label={`Remove${a.paid ? ' and refund' : ''}`} disabled={pending || !reason.trim()} why={!reason.trim() ? 'Write the reason first' : null}
              onPress={() => run(async () => plain(await fn('money.staffAddonRemove', { id: a.id, reason, refresh })), a.paid ? 'Removed. A refund for it awaits approval.' : 'Removed.')} />
            <Btn kind="quiet" label="Cancel" onPress={() => setRemoving(null)} />
          </View> : null}
        </View>))}
      {msg ? <Text accessibilityLiveRegion="polite" style={[type.small, { marginTop: space.sm }]}>{msg}</Text> : null}
    </View>
  );
}

interface WinterProps { booking: string; addons: BookingAddon[]; insurer: boolean }
export const WinterTireCard: ClientComp<WinterProps> = ({ p, ctx }) => <Winter {...p} ctx={ctx} />;

function Winter({ booking, addons, insurer, ctx }: WinterProps & { ctx: ClientCtx }) {
  const { fn } = useMoneyAct();
  const now = addons.find((a) => a.code === 'winter_tire') ?? null;
  const [rate, setRate] = useState(now ? (now.unit_price_cents / 100).toFixed(2) : '');
  const [cap, setCap] = useState('');
  const [reason, setReason] = useState('');
  const [msg, setMsg] = useState<MsgState>(null);
  const [pending, start] = useRun();
  const cents = (s: string) => { const t = s.replace(/[$,\s]/g, ''); return t === '' ? 0 : /^\d+(\.\d{0,2})?$/.test(t) ? Math.round(Number(t) * 100) : null; };
  const r = cents(rate), c = cap.trim() ? cents(cap) : undefined;
  const why = r == null ? 'Type the rate a day in dollars and cents' : c === null ? 'Type the cap in dollars and cents' : !reason.trim() ? 'Say why the fee changes' : null;
  const save = () => start(async () => {
    setMsg(null);
    const res = await fn<{ before_cents: number | null; after_cents: number | null; total_cents: number }>('money.staffDo', { action: 'winter_tire_set', p: { booking, rate_cents: r, ...(c != null ? { cap_cents: c } : {}), reason: reason.trim() } });
    if (!res.ok) { setMsg({ ok: false, text: refusal(res) }); return; }
    const f = (x: number | null) => (x == null ? 'none' : money(x, { cents: true }));
    setMsg({ ok: true, text: `Saved. Winter tires ${f(res.data.before_cents)} to ${f(res.data.after_cents)} for the rental; the booking total is ${money(res.data.total_cents, { cents: true })}.` });
    setReason(''); ctx.reload();
  });
  return (
    <View testID="winter-tire-card">
      <Text style={[type.small, { marginBottom: space.sm }]}>{now ? <>Winter tires on this rental: <B>{money(now.unit_price_cents, { cents: true })} a day</B>{now.amount_cents != null ? `, ${money(now.amount_cents, { cents: true })} for the rental` : ''}.</> : 'No winter tires on this rental.'}{insurer ? ' Billed to the insurer with the rental.' : ''}</Text>
      <Field label="Rate a day ($, 0 removes them)" keyboardType="decimal-pad" value={rate} onChangeText={setRate} editable={!pending} testID="winter-rate" />
      <Field label="Cap for the rental ($, optional)" keyboardType="decimal-pad" value={cap} onChangeText={setCap} editable={!pending} />
      <Field label="Why" value={reason} onChangeText={setReason} editable={!pending} testID="winter-reason" />
      <Btn label={pending ? 'Saving' : 'Save the winter tire fee'} disabled={pending || !!why} why={why} busy={pending} onPress={save} testID="winter-save" />
      <Msg msg={msg} />
    </View>
  );
}
