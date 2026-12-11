import { useState } from 'react';
import { Text, View } from 'react-native';
import { space, type } from '@/theme';
import { Field } from '@/ui/kit';
import type { ClientComp, ClientCtx } from '../types';
import { billingChanges, PLAN, type BillingNow, type BillingWant } from './pure';
import { B, Btn, Lines, Msg, Pick, refusal, Sheet, Small, Toggle, useMoneyAct, useRun, type MsgState } from './parts';

// REQ-842: web/src/features/bookings-now/BillingChange.tsx#BillingChange: the payment plan, the long-term weekly choice and the
// monthly check-in visits in one dialog, one preview, Apply runs only the parts that changed.
interface Props { booking: string; bookingId: string; now: BillingNow; may: { plan: boolean; rolling: boolean; checkins: boolean; fixed: boolean }; refresh: string[] }
export const BillingChange: ClientComp<Props> = ({ p, ctx }) => <Billing {...p} ctx={ctx} />;

function Billing({ booking, bookingId, now, may, ctx }: Props & { ctx: ClientCtx }) {
  const { ops } = useMoneyAct();
  const [open, setOpen] = useState(false);
  const [want, setWant] = useState<BillingWant>({ plan: now.plan, rolling: now.rolling, checkins: now.checkins, fixed: now.fixed });
  const [msg, setMsg] = useState<MsgState>(null);
  const [pending, run] = useRun();
  const changes = billingChanges(now, want, may);
  const apply = () => run(async () => {
    setMsg(null);
    for (const c of changes) {
      const r = c.part === 'plan' ? await ops('booking_pay_every', { booking: bookingId, pay_every: want.plan, ...(may.fixed ? { fixed_cents: want.fixed ?? null } : {}) })
        : c.part === 'rolling' ? await ops('rolling_weekly_set', { booking, on: want.rolling })
        : await ops('checkin_do', { op: 'switch', booking, mode: want.checkins ? 'on' : 'off' });
      if (!r.ok) { setMsg({ ok: false, text: `${c.part === 'plan' ? 'The payment plan' : c.part === 'rolling' ? 'Long-term weekly' : 'Check-in visits'}: ${refusal(r)}` }); ctx.reload(); return; }
    }
    setMsg({ ok: true, text: 'Billing schedule changed.' }); setOpen(false); ctx.reload();
  });
  return (
    <View testID="billing-change">
      <Btn kind="ghost" label="Change the billing schedule" onPress={() => { setMsg(null); setOpen(true); }} testID="billing-change-open" />
      {msg?.ok ? <View testID="billing-change-msg"><Msg msg={msg} /></View> : null}
      <Sheet open={open} onClose={() => setOpen(false)} title={`Billing schedule of ${booking}`} testID="billing-change-dialog">
        {may.plan ? <Pick label="The renter pays" value={want.plan} onChange={(v) => setWant({ ...want, plan: v })} testID="billing-plan"
          options={[['auto', 'Automatic (monthly when the rental has periods, else in full)'], ...(['whole', 'weekly', 'biweekly', 'monthly'] as const).map((k) => [k, PLAN[k]!] as [string, string])]} /> : null}
        {may.plan && may.fixed ? <Field label="Fixed amount per payment in dollars (Admin; empty: split by the days)" keyboardType="decimal-pad" value={want.fixed === null ? '' : String(want.fixed / 100)}
          onChangeText={(t) => { const v = t.trim(); setWant({ ...want, fixed: v === '' ? null : Math.round(Number(v) * 100) }); }} testID="billing-fixed" /> : null}
        {may.rolling ? <Toggle label="Long-term, paid weekly: the car stays out on the calendar until the renter gives notice" on={want.rolling} onChange={(v) => setWant({ ...want, rolling: v })} testID="billing-rolling" /> : null}
        {may.checkins ? <Toggle label="Monthly check-in visits" on={want.checkins} onChange={(v) => setWant({ ...want, checkins: v })} testID="billing-checkins" /> : null}
        <View testID="billing-preview" style={{ marginBottom: space.md }}>
          {changes.length ? <><Text style={type.small}><B>What will change</B></Text><Lines items={changes.map((c) => c.text)} /></> : <Small muted>Nothing changed yet.</Small>}
        </View>
        {msg && !msg.ok ? <Msg msg={msg} /> : null}
        <Btn label={pending ? 'Changing' : 'Apply'} disabled={pending || changes.length === 0} why={changes.length === 0 ? 'Change something above first' : null} busy={pending} onPress={apply} testID="billing-apply" />
        <Btn kind="quiet" label="Cancel" onPress={() => setOpen(false)} />
      </Sheet>
    </View>
  );
}
