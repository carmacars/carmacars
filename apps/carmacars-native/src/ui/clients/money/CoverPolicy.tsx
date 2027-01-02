// Mirrors web/src/features/cover-policy/CoverPolicyForm.tsx and CoverAutobuyForm.tsx (REQ-1451): the policy number of a
// booking's Protection Plan, and the switch that buys policies by itself. REQ-1516: the app drew neither form.
import { useState } from 'react';
import { View } from 'react-native';
import { Field } from '@/ui/kit';
import type { ClientComp } from '../types';
import { Btn, Msg, refusal, Toggle, useMoneyAct, useRun, type MsgState } from './parts';

export const CoverPolicyForm: ClientComp<{ bookingId: string; path: string }> = ({ p, ctx }) => {
  const { fn } = useMoneyAct();
  const [busy, run] = useRun();
  const [number, setNumber] = useState('');
  const [msg, setMsg] = useState<MsgState>(null);
  const go = () => run(async () => {
    const r = await fn('money.recordCoverPolicy', { booking: p.bookingId, number, path: p.path });
    setMsg(r.ok ? null : { ok: false, text: refusal(r) });
    if (r.ok) { setNumber(''); ctx.reload(); }
  });
  return (
    <View>
      <Field label="Policy number" value={number} onChangeText={setNumber} maxLength={80} autoCapitalize="characters" autoCorrect={false} testID="cover-policy-number" />
      <Msg msg={msg} />
      <Btn label="Record the policy" busy={busy} disabled={!number.trim()} onPress={go} />
    </View>
  );
};

export const CoverAutobuyForm: ClientComp<{ enabled: boolean; dailyLimit: number }> = ({ p, ctx }) => {
  const { fn } = useMoneyAct();
  const [busy, run] = useRun();
  const [on, setOn] = useState(p.enabled);
  const [limit, setLimit] = useState(String(p.dailyLimit));
  const [msg, setMsg] = useState<MsgState>(null);
  const dollars = Number(limit);
  const fine = limit.trim() !== '' && dollars >= 0 && dollars <= 10000;
  const go = () => run(async () => {
    const r = await fn('money.setCoverAutobuy', { enabled: on, limit_cents: Math.round(dollars * 100) });
    setMsg(r.ok ? { ok: true, text: 'Saved.' } : { ok: false, text: refusal(r) });
    if (r.ok) ctx.reload();
  });
  return (
    <View>
      <Toggle label="Buy policies automatically" on={on} onChange={setOn} testID="cover-autobuy-on" />
      <Field label="Most to spend in a day ($)" value={limit} onChangeText={setLimit} keyboardType="number-pad" help={fine ? undefined : 'From 0 to 10000.'} />
      <Msg msg={msg} />
      <Btn label="Save" busy={busy} disabled={!fine} onPress={go} />
    </View>
  );
};
