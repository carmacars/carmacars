import { useState } from 'react';
import { View } from 'react-native';
import { space, type } from '@/theme';
import { Button, Field, P, Pair } from '@/ui/kit';
import type { ClientComp } from '../types';
import { Buttons, Kicker, Radio, Sheet, useCall } from './parts';

// The usage guard's question (migration 0080; web features/usage/UsageAllow.tsx): an included allowance is used up. The
// pop-up says what continuing costs and asks: allow paid usage until the end of today or this month, up to an amount, or
// keep it paused. usd, paidCost, shortLabel and capProblem are copied from web features/usage/model.ts (pure).
interface ServiceState {
  service: string; label: string; period: 'day' | 'month' | 'size'; state: string; used?: number; used_text: string; included_text: string; included: number; unit: string;
  pause_mode: 'pause' | 'hold' | 'alert'; usd_per_unit: number | null; upgrade_text: string | null; overage_usd: number; when_used_up: string;
  decision: { decision: 'allow' | 'keep_paused' } | null;
}
const usd = (n: number | null | undefined) => {
  const v = n ?? 0;
  const small = v > 0 && v < 0.1 && Math.round(v * 100) / 100 !== v;
  return `US$${v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: small ? 3 : 2 })}`;
};
function paidCost(s: ServiceState): { rate: string; example: string; canPay: boolean } {
  if (s.pause_mode === 'hold') return { rate: 'The free plan cannot pay for more.', example: s.upgrade_text ?? 'Upgrade the plan to send more.', canPay: false };
  if (!s.usd_per_unit) return { rate: 'Not billed by use.', example: s.upgrade_text ?? 'Nothing to pay.', canPay: false };
  const per = (n: number, label: string) => `${usd(s.usd_per_unit! * n)} per ${n.toLocaleString('en-US')} ${label}`;
  switch (s.service) {
    case 'workers_ai': return { rate: 'Free allowance only: never paid.', example: 'It stops at the included neurons each day and starts again at midnight, Toronto time. The staff assistant keeps its reserved share all day.', canPay: false };
    case 'images': return { rate: `${per(1000, 'transformations')}.`, example: `100 more photos (about 5 transformations each) cost about ${usd(s.usd_per_unit * 500)}.`, canPay: true };
    case 'workers_requests': return { rate: `${per(1_000_000, 'requests')}.`, example: `So far above the allowance: about ${usd(s.overage_usd)}.`, canPay: false };
    case 'workers_cpu': return { rate: `${per(1_000_000, 'CPU milliseconds')}.`, example: `So far above the allowance: about ${usd(s.overage_usd)}.`, canPay: false };
    case 'claude': return { rate: 'Billed per token by Anthropic, at the prices in Program settings.', example: 'A question costs about US$0.002 to US$0.01 with the default model, so US$1 covers 100 or more.', canPay: true };
    case 'quo_texts': return { rate: `${usd(s.usd_per_unit)} per text.`, example: `This month: ${(s.used ?? 0).toLocaleString('en-US')} texts, about ${usd(s.usd_per_unit * (s.used ?? 0))}.`, canPay: false };
    default: return { rate: `${usd(s.usd_per_unit)} per unit.`, example: `So far above the allowance: about ${usd(s.overage_usd)}.`, canPay: false };
  }
}
const shortLabel = (label: string) => label.replace(/ \(.*\)$/, '');
function capProblem(raw: string): string | null {
  const n = Number(String(raw).replace(/[$,\s]/g, ''));
  if (!raw.trim() || !Number.isFinite(n)) return 'Enter the most it may cost, in US dollars.';
  if (n < 0.01 || n > 1000) return 'Enter an amount from US$0.01 to US$1,000.';
  return null;
}

export const UsageAllow: ClientComp<{ s: ServiceState; testId?: string }> = ({ p: { s, testId = 'usage-allow' }, ctx }) => {
  const [open, setOpen] = useState(false);
  const [until, setUntil] = useState<'day' | 'month'>(s.period === 'month' ? 'month' : 'day');
  const [cap, setCap] = useState(s.service === 'workers_ai' ? '1' : s.service === 'claude' ? '2' : '5');
  const [err, setErr] = useState<string | null>(null);
  const { pending, run } = useCall();
  const cost = paidCost(s);
  const name = shortLabel(s.label);
  const decide = async (decision: 'allow' | 'keep_paused') => {
    const problem = decision === 'allow' ? capProblem(cap) : null;
    if (problem) { setErr(problem); return; }
    setErr(null);
    const r = await run((act) => act('admin', 'usage_decide', { service: s.service, decision, until, cap_usd: decision === 'allow' ? Number(cap.replace(/[$,\s]/g, '')) : null }));
    if (!r.ok) { setErr(r.message); return; }
    setOpen(false);
    ctx.reload();
  };
  if (!cost.canPay) return null;
  return (
    <>
      <Buttons>
        <Button label="Allow paid usage" hint="Opens a pop-up" onPress={() => { setErr(null); setOpen(true); }} testID={testId} />
        {s.decision?.decision !== 'keep_paused' && s.state === 'paused'
          ? <Button label="Keep paused" variant="outline" disabled={pending} onPress={() => void decide('keep_paused')} testID={`${testId}-keep`} /> : null}
      </Buttons>
      <Sheet open={open} onClose={() => setOpen(false)} title={`Allow paid ${name} usage?`} testID={`${testId}-dialog`}>
        <P style={type.small}>The included {name} for {s.period === 'day' ? 'today' : 'this month'} is used: {s.used_text} of {s.included_text}. Until you answer, it stays paused and nothing is charged.</P>
        <View testID={`${testId}-cost`} style={{ marginBottom: space.md }}>
          <Pair k="Rate" v={cost.rate} />
          <Pair k="For example" v={cost.example} />
          <Pair k="While paused" v={s.when_used_up} />
        </View>
        <Kicker>Allow paid usage until</Kicker>
        {s.period === 'day' ? <Radio label="the end of today" on={until === 'day'} onPress={() => setUntil('day')} testID={`${testId}-day`} /> : null}
        <Radio label="the end of this month" on={until === 'month'} onPress={() => setUntil('month')} testID={`${testId}-month`} />
        <View style={{ height: space.md }} />
        <Field label="Up to (US dollars, the most it may cost)" keyboardType="decimal-pad" value={cap} onChangeText={setCap} error={err} testID={`${testId}-cap`} />
        <Buttons>
          <Button label={pending ? 'Working' : `Allow up to ${usd(Number(cap.replace(/[$,\s]/g, '')) || 0)}`} busy={pending} onPress={() => void decide('allow')} testID={`${testId}-submit`} />
          <Button label="Keep paused" variant="outline" disabled={pending} onPress={() => void decide('keep_paused')} testID={`${testId}-dialog-keep`} />
          <Button label="Close" variant="ghost" onPress={() => setOpen(false)} />
        </Buttons>
      </Sheet>
    </>
  );
};
