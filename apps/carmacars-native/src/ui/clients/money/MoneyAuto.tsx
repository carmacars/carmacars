// Mirrors web/src/features/money-auto/MoneyAuto.tsx (MoneyAuto).
import { useState } from 'react';
import { Text, View } from 'react-native';
import { Appear, Badge, Card, Chip, Field, Small, Wrap } from '@/ui/kit';
import { Stat, Stats } from '@/ui/investor';
import { space, type } from '@/theme';
import type { ClientComp } from '../types';
import { billLimits, billSays, citySays, KIND, RAIL, type AutoRow, type BillPayView, type CityPayView, type Mode, type MoneyAutoView } from '../../../../../../web/src/features/money-auto/model.ts';
import { Btn, More, Msg, refusal, useMoneyAct, useRun, type MsgState } from './parts';
import { money as cents } from '@/logic/format';
import { when } from '../ops/_kit';

// REQ-1446: one switch, the items with what each one passed or failed, and the two limits. REQ-1516: the app had no such
// part, so "Automatic releases" opened with its heading and nothing under it.
const MODES: Array<[Mode, string, string]> = [['off', 'Off', 'Nothing is checked and nothing is sent'], ['report', 'Report only', 'Every item is checked, nothing is sent'], ['on', 'On', 'Items that pass every check are sent by themselves']];

export const MoneyAuto: ClientComp<{ v: MoneyAutoView }> = ({ p: { v }, ctx }) => {
  const { fn } = useMoneyAct();
  const [busy, run] = useRun();
  const [msg, setMsg] = useState<MsgState>(null);
  const [asking, setAsking] = useState(false);
  const act = (body: Record<string, unknown>) => run(async () => {
    const r = await fn('money.autoRelease', body);
    setMsg(r.ok ? null : { ok: false, text: refusal(r) }); setAsking(false);
    if (r.ok) ctx.reload();
  });
  const passing = v.items.filter((i) => i.passed).length;
  return (
    <View testID="money-auto">
      <Wrap style={{ marginBottom: space.sm }}>
        {MODES.map(([m, label]) => <Chip key={m} label={label} on={v.mode === m} onPress={() => { if (busy || m === v.mode) return; if (m === 'on') setAsking(true); else act({ mode: m }); }} testID={`money-auto-${m}`} />)}
      </Wrap>
      <Small style={{ marginBottom: space.md }}>{MODES.find(([m]) => m === v.mode)![2]}.{v.set_by ? ` ${v.set_by}, ${when(v.set_at)}` : ''}</Small>
      {asking ? (
        <Appear><Card>
          <Text style={[type.body, { marginBottom: space.sm }]}>Send money by itself when every check passes? Card holds already waiting that pass are released at once.</Text>
          <Wrap><Btn label="Switch on" busy={busy} onPress={() => act({ mode: 'on' })} testID="money-auto-yes" /><Btn label="Cancel" kind="ghost" disabled={busy} onPress={() => setAsking(false)} /></Wrap>
        </Card></Appear>
      ) : null}
      <Msg msg={msg} />
      <Stats style={{ marginBottom: space.md }}>
        <Stat label={v.mode === 'on' ? 'Passing' : 'Would go'} value={String(passing)} />
        <Stat label="Held" value={String(v.items.length - passing)} />
        <Stat label="Renter limit" value={cents(v.renter_item_cap_cents)} sub={`${cents(v.renter_day_cap_cents)} a day`} />
        <Stat label="Payout limit" value={cents(v.payout_item_cap_cents)} sub={`${cents(v.payout_day_cap_cents)} a day`} />
      </Stats>
      {v.items.length ? v.items.map((i) => <Item key={`${i.kind}-${i.id}`} i={i} busy={busy} onAllow={(reason) => act({ allow: { kind: i.kind, id: i.id, reason } })} />)
        : <Small>{v.mode === 'off' ? 'Switched off. Choose Report only to see what would go.' : 'Nothing is waiting.'}</Small>}
    </View>
  );
};

function Item({ i, busy, onAllow }: { i: AutoRow; busy: boolean; onAllow: (reason: string) => void }) {
  const [why, setWhy] = useState('');
  const failed = i.checks.filter((c) => !c.ok);
  const note = `${failed[0]?.label ?? RAIL[i.rail] ?? i.rail}${failed.length > 1 ? `, and ${failed.length - 1} more` : ''}`;
  return (
    <Card>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
        <Text style={[type.label, { flex: 1 }]}>{[KIND[i.kind], i.booking_number ?? i.payee].filter(Boolean).join(' ')}</Text>
        <Text style={type.label}>{cents(i.amount_cents)}</Text>
        <Badge label={i.outcome === 'sent' || i.outcome === 'done' ? 'Sent' : i.passed ? 'Passes' : 'Held'} tone={i.passed ? 'ok' : 'muted'} />
      </View>
      <Small>{note}</Small>
      <More label="Every check">
        {i.checks.map((c) => <Text key={c.k} style={type.small}>{c.ok ? '✓' : c.wait ? '…' : '✗'} {c.label}</Text>)}
        {failed.some((c) => c.k === 'item_limit') ? (
          <View style={{ marginTop: space.sm }}>
            <Field label="Why may this one go over the limit?" help="At least 10 characters." value={why} onChangeText={setWhy} maxLength={300} />
            <Btn label="Allow over the limit" kind="ghost" busy={busy} disabled={why.trim().length < 10} onPress={() => onAllow(why)} />
          </View>
        ) : null}
      </More>
    </Card>
  );
}

// REQ-1554: our 407 ETR bill paid from the Airwallex wallet. Mirrors web/src/features/money-auto/BillPay.tsx.
export const BillPay: ClientComp<{ v: BillPayView }> = ({ p: { v }, ctx }) => {
  const { fn } = useMoneyAct();
  const [busy, run] = useRun();
  const [msg, setMsg] = useState<MsgState>(null);
  const [item, setItem] = useState(v.item_cap_cents ? String(v.item_cap_cents / 100) : '');
  const [month, setMonth] = useState(v.month_cap_cents ? String(v.month_cap_cents / 100) : '');
  const act = (bill: Record<string, unknown>) => run(async () => {
    const r = await fn('money.autoRelease', { bill });
    setMsg(r.ok ? null : { ok: false, text: refusal(r) });
    if (r.ok) ctx.reload();
  });
  const b = v.bill;
  const failed = b?.checks.filter((c) => !c.ok) ?? [];
  const limits = billLimits(item, month);
  return (
    <Card testID="bill-pay">
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
        <Text style={[type.label, { flex: 1 }]}>407 bills from Airwallex</Text>
        <Badge label={v.on ? 'On' : 'Off'} tone={v.on ? 'ok' : 'muted'} />
      </View>
      {b ? <Small>{`${b.amount_cents == null ? 'No amount' : cents(b.amount_cents)}, statement of ${b.statement_date}: ${billSays(v)}`}</Small> : <Small>No 407 statement on file.</Small>}
      <Msg msg={msg} />
      {v.on && b && !b.status && b.amount_cents && failed.length === 1 && failed[0]!.k === 'new' ? (
        <More label="Pay this bill">
          <Small>Check first that it was not paid by hand.</Small>
          <Btn label={`Pay ${cents(b.amount_cents)} from Airwallex`} busy={busy} onPress={() => act({ act: 'allow', read: b.id, amount_cents: b.amount_cents })} />
        </More>
      ) : null}
      {v.on ? <Btn label="Turn off" kind="ghost" busy={busy} onPress={() => act({ act: 'off' })} /> : b ? (
        <More label="Turn on">
          <Field label="Limit for one bill ($)" value={item} onChangeText={setItem} keyboardType="decimal-pad" />
          <Field label="Limit for a month ($)" value={month} onChangeText={setMonth} keyboardType="decimal-pad" />
          <Btn label={`Turn on for account ending ${b.account_last4 ?? '?'}`} busy={busy} disabled={!limits} onPress={() => act({ act: 'on', read: b.id, ...limits })} />
        </More>
      ) : null}
      {v.on && b && !b.status ? <More label="Every check">{b.checks.map((c) => <Text key={c.k} style={type.small}>{c.ok ? '✓' : c.wait ? '…' : '✗'} {c.label}</Text>)}</More> : null}
    </Card>
  );
};

// REQ-1552: city tickets by mailed cheque. Mirrors web/src/features/money-auto/CityPay.tsx.
export const CityPay: ClientComp<{ v: CityPayView }> = ({ p: { v }, ctx }) => {
  const { fn } = useMoneyAct();
  const [busy, run] = useRun();
  const [msg, setMsg] = useState<MsgState>(null);
  const [item, setItem] = useState(v.item_cap_cents ? String(v.item_cap_cents / 100) : '');
  const [week, setWeek] = useState(v.week_cap_cents ? String(v.week_cap_cents / 100) : '');
  const act = (city: Record<string, unknown>) => run(async () => {
    const r = await fn('money.autoRelease', { city });
    setMsg(r.ok ? null : { ok: false, text: refusal(r) });
    if (r.ok) ctx.reload();
  });
  const limits = billLimits(item, week);
  return (
    <Card testID="city-pay">
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
        <Text style={[type.label, { flex: 1 }]}>City tickets by mailed cheque</Text>
        <Badge label={v.on ? 'On' : 'Off'} tone={v.on ? 'ok' : 'muted'} />
      </View>
      {v.tickets.length ? v.tickets.map((x) => (
        <View key={x.id}>
          <Small>{`${x.notice ?? 'No number'}, ${cents(x.amount_cents)}, due ${x.due_on ?? 'not read'}: ${citySays(v, x)}`}</Small>
          {x.stuck ? (
            <More label="No cheque">
              <Small>Look in PostGrid first. With no cheque there, a person pays this ticket.</Small>
              <Btn label="PostGrid has no cheque for it" kind="ghost" busy={busy} onPress={() => act({ act: 'no_cheque', ticket: x.id })} />
            </More>
          ) : null}
        </View>
      )) : <Small>No ticket is waiting.</Small>}
      <Msg msg={msg} />
      {v.on ? <Btn label="Turn off" kind="ghost" busy={busy} onPress={() => act({ act: 'off' })} /> : (
        <More label="Turn on">
          <Field label="Limit for one ticket ($)" value={item} onChangeText={setItem} keyboardType="decimal-pad" />
          <Field label="Limit for a week ($)" value={week} onChangeText={setWeek} keyboardType="decimal-pad" />
          <Btn label="Turn on" busy={busy} disabled={!limits} onPress={() => act({ act: 'on', item_cap_cents: limits!.item_cap_cents, week_cap_cents: limits!.month_cap_cents })} />
        </More>
      )}
    </Card>
  );
};
