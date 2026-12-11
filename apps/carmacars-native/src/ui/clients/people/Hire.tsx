// Mirrors features/careers/admin/Hire.tsx: the one-step Hire form, then the onboarding status card.
import { useState } from 'react';
import { Alert, Text, View } from 'react-native';
import { Button, Field, Notice, Row, Small, Badge } from '@/ui/kit';
import { WhenField } from '@/ui/inputs';
import { color, space, type } from '@/theme';
import { useAct } from '../act';
import type { ClientComp } from '../types';
import { Choice, failText, useBusy, usePeopleFn } from './bits';
import { HIRE_FUNCTION_LABEL, STEP_WORDS, onboardingChecklist, payCents, type HirePreview, type HireStatus } from './rules';

type Approval = { user_id: string; step?: string } | null;

export const Hire: ClientComp<{ id: string; name: string; status: HireStatus | null; approval?: Approval }> = ({ p, ctx }) => {
  const fn = usePeopleFn();
  const { busy, run } = useBusy();
  const [mine, setSt] = useState<HireStatus | null>(null);
  const st = p.status?.onboarding ? p.status : mine;
  const [pv, setPv] = useState<HirePreview | null>(null);
  const [fnCode, setFn] = useState('');
  const [start, setStart] = useState('');
  const [pay, setPay] = useState('');
  const [cur, setCur] = useState('USD');
  const [err, setErr] = useState<string | null>(null);
  const load = (f?: string) => void run(async () => {
    setErr(null);
    const r = await fn<HirePreview>('hirePreview', { id: p.id, function: f ?? null });
    if (!r.ok) { setErr(r.message); return; }
    setPv(r.data); setFn(r.data.function); setStart((s) => s || r.data.start_on);
    const x = r.data.standard_pay[r.data.function] ?? r.data.pay;
    setPay(x.cents ? (x.cents / 100).toFixed(2) : ''); setCur(x.currency ?? 'USD');
  });
  const choose = (f: string) => {
    setFn(f);
    const x = pv?.standard_pay[f];
    if (x) { setPay(x.cents ? (x.cents / 100).toFixed(2) : ''); setCur(x.currency ?? 'USD'); }
  };
  const std = pv ? pv.standard_pay[fnCode] : null;
  const commission = std?.basis === 'commission';
  const confirm = () => {
    const cents = commission ? null : payCents(pay);
    if (!commission && !cents) { setErr('Enter the pay.'); return; }
    if (!start) { setErr('Choose the start date.'); return; }
    void run(async () => {
      setErr(null);
      const r = await fn<HireStatus>('hireApplicant', { id: p.id, function: fnCode, start_on: start, pay_cents: cents, pay_currency: commission ? null : cur });
      if (!r.ok) { setErr(r.message); return; }
      setSt(r.data); setPv(null); ctx.reload();
    });
  };
  if (st) return <HireStatusCard id={p.id} status={st} approval={p.approval ?? null} onChange={(s) => { setSt(s); ctx.reload(); }} reload={ctx.reload} />;
  if (!pv) return (
    <View>
      <Button label={busy ? 'Opening' : `Hire ${p.name}`} onPress={() => load()} busy={busy} testID="hire" />
      {err ? <Text accessibilityRole="alert" style={[type.small, { color: color.red }]}>{err}</Text> : null}
    </View>);
  return (
    <View testID="hire-form" accessibilityLabel={`Hire ${p.name}`}>
      <Choice label="Role" value={fnCode} testID="hire-function" onChange={choose} options={pv.functions.map((f) => ({ v: f.code, l: HIRE_FUNCTION_LABEL[f.code] ?? f.label }))} />
      {pv.outside_area ? <View testID="hire-outside"><Small>They live outside the Toronto area: Sales is remote (in person needs the area).</Small></View> : null}
      <WhenField label="Start date" mode="date" value={start} onChange={setStart} testID="hire-start" />
      {commission
        ? <Text testID="hire-pay-commission" style={[type.body, { marginBottom: space.sm }]}><Text style={{ fontFamily: 'inter-600' }}>Pay:</Text> {std?.text}</Text>
        : <Field label={`Pay (${cur} ${std?.basis === 'hourly' ? 'an hour' : 'a month'}; the role's standard is ${std?.text})`} value={pay} onChangeText={setPay} keyboardType="decimal-pad" testID="hire-pay" />}
      <Text style={[type.label, { marginBottom: space.xs }]}>One confirm does all of this:</Text>
      {pv.will_do.map((w, i) => <Small key={w}>{i + 1}. {w}</Small>)}
      <Row style={{ marginTop: space.md }}>
        <Button label={busy ? 'Hiring' : 'Confirm: hire and start onboarding'} onPress={confirm} busy={busy} testID="hire-confirm" />
        <Button label="Cancel" variant="outline" onPress={() => setPv(null)} disabled={busy} />
      </Row>
      {err ? <Notice tone="bad">{err}</Notice> : null}
    </View>
  );
};

function HireStatusCard({ id, status, approval, onChange, reload }: { id: string; status: HireStatus; approval: Approval; onChange: (s: HireStatus) => void; reload: () => void }) {
  const fn = usePeopleFn();
  const act = useAct();
  const { busy, run } = useBusy();
  const [err, setErr] = useState<string | null>(null);
  const [how, setHow] = useState('');
  const steps = status.steps ?? [];
  const list = onboardingChecklist(steps, approval);
  const payStep = steps.find((x) => x.key === 'pay');
  const again = () => void run(async () => {
    setErr(null);
    const r = await fn<HireStatus>('sendHireAgreementNow', { id });
    if (!r.ok) { setErr(r.message); return; }
    onChange(r.data);
  });
  const verify = (payoutId: string) => void run(async () => {
    setErr(null);
    const r = await fn('verifyStaffPay', { id, payout: payoutId, method: how });
    if (!r.ok) { setErr(r.message); return; }
    reload();
  });
  const ask = (action: string, label: string, text: string) => Alert.alert(text, undefined, [{ text: 'Cancel', style: 'cancel' }, { text: label, onPress: () => void run(async () => {
    setErr(null);
    const r = await act('ops', action, { user: approval?.user_id });
    if (!r.ok) { setErr(failText(r)); return; }
    reload();
  }) }]);
  const nm = status.name ?? 'this person';
  return (
    <View testID="hire-status">
      <Text style={[type.body, { marginBottom: space.sm }]}><Text style={{ fontFamily: 'inter-600' }}>{status.name}</Text>, {status.function_label}, from {status.start_on}. Pay: {status.pay}.</Text>
      <View testID="hire-checklist" accessibilityLabel="Steps for this person">
        {list.items.map((i, n) => (
          <View key={i.key} testID={`hire-check-${i.key}`} style={{ marginBottom: space.sm }}>
            <Row style={{ flexWrap: 'wrap' }}><Badge label={STEP_WORDS[i.state]} tone={i.state === 'done' ? 'ok' : i.state === 'todo' ? 'red' : 'muted'} /><Text style={[type.body, { fontFamily: 'inter-600', flex: 1 }]}>{n + 1}. {i.label}</Text></Row>
            <Small>{i.detail}</Small>
          </View>))}
      </View>
      {list.next === 'approve' && approval ? <Button label="Approve onboarding" busy={busy} testID="hire-next" onPress={() => ask('staff_onboarding_approve', 'Approve onboarding', `Approve ${nm}'s onboarding? Their portal opens now.`)} /> : null}
      {list.next === 'whatsapp' && approval ? <Button label="Confirm WhatsApp and approve" busy={busy} testID="hire-next" onPress={() => ask('staff_whatsapp_approve', 'Confirm WhatsApp and approve', `Mark ${nm}'s WhatsApp groups confirmed and approve their onboarding? Their portal opens now.`)} /> : null}
      {list.next === 'agreement' ? <Button label="Send the agreement" onPress={again} busy={busy} testID="hire-next" /> : null}
      {list.next === 'pay' && payStep?.payout_id ? <Button label="Verify pay details (write how you checked them below first)" onPress={() => verify(payStep.payout_id!)} disabled={busy || !how.trim()} hint="Write how you checked them in the box below first" testID="hire-next" /> : null}
      {steps.map((s) => (
        <View key={s.key} testID={`hire-step-${s.key}`} style={{ marginTop: space.md }}>
          <Row style={{ flexWrap: 'wrap' }}><Badge label={STEP_WORDS[s.state]} tone={s.state === 'done' ? 'ok' : s.state === 'todo' ? 'red' : 'muted'} /><Text style={[type.body, { fontFamily: 'inter-600', flex: 1 }]}>{s.label}</Text></Row>
          <Small>{s.detail}</Small>
          {s.key === 'agreement' && s.state === 'todo' ? <Button label="Send the agreement" variant="outline" onPress={again} disabled={busy} testID="hire-send-agreement" /> : null}
          {s.key === 'pay' && s.verify && s.payout_id ? (
            <View>
              <Field label="How you checked them" placeholder="How you checked them, for example a video call" value={how} onChangeText={setHow} testID="hire-verify-how" />
              <Button label="Verify" variant="outline" onPress={() => verify(s.payout_id!)} disabled={busy} testID="hire-verify" />
            </View>) : null}
        </View>))}
      {err ? <Notice tone="bad">{err}</Notice> : null}
    </View>
  );
}
