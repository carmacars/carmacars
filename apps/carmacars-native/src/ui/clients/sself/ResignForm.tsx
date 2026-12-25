import { useState } from 'react';
import { Text, View } from 'react-native';
import { useApp } from '@/app-state';
import { usePortalAct } from '@/api/portal';
import type { ClientComp } from '../types';
import { color, font, space, type } from '@/theme';
import { Button, Field, Notice, Wrap } from '@/ui/kit';
import { WhenField } from '@/ui/inputs';
import { small } from './parts';
import { type ResignFacts, dayWords, lastDayProblem, nextSteps } from '../../../../../../web/src/features/staff/resign.ts';

// features/staff/ResignForm (r50, 5020): Resign, on My profile and on Welcome. A form (last day, optional reason), then a
// confirm step that says what happens next, then the confirmation. Pending: the last day and Withdraw my resignation.
// The rules and words below are features/staff/resign.ts, copied as they are (that file is not shared with the app yet).
const endsNow = (f: ResignFacts, day: string) => !!f.today && day <= f.today;

type Step = 'idle' | 'form' | 'confirm' | 'done' | 'withdraw';
type Sent = { status: string; last_day: string; ended: boolean };
const T = ({ children, b }: { children: React.ReactNode; b?: boolean }) => <Text style={[type.small, { marginBottom: space.sm }, b && { color: color.ink }]}>{children}</Text>;

export const ResignForm: ClientComp<{ facts: ResignFacts; refresh: string[]; testId?: string }> = ({ p, ctx }) => {
  const act = usePortalAct();
  const { signOut } = useApp();
  const facts = p.facts;
  const testId = p.testId ?? 'resign';
  const [step, setStep] = useState<Step>('idle');
  const [day, setDay] = useState(facts.default_last_day ?? '');
  const [reason, setReason] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [sent, setSent] = useState<Sent | null>(null);
  const [busy, setBusy] = useState(false);
  const r = facts.resignation;

  if (step === 'done' && sent) {
    return (
      <View testID={`${testId}-done`}>
        <Notice tone="ok"><Text style={[type.body, { color: color.ok }]}><Text style={{ fontFamily: font.semi }}>Your resignation is in.</Text> Last day: {dayWords(sent.last_day)}. We emailed you a confirmation, and the Admins and Finance are told.</Text></Notice>
        {sent.ended
          ? <><T>Your access has ended. Thank you for your time with CarmaCars.</T>
              <Button label="Sign out" onPress={() => void signOut()} testID={`${testId}-signout`} /></>
          : <Button label="Back to my profile" variant="outline" onPress={() => { setStep('idle'); ctx.reload(); }} testID={`${testId}-close`} />}
      </View>
    );
  }

  // a pending resignation: its last day, and Withdraw until then
  if (r && r.status === 'pending') {
    return (
      <View testID={`${testId}-pending`}>
        <Notice tone="warn"><Text style={[type.body, { color: color.warn }]}><Text style={{ fontFamily: font.semi }}>You resigned on {dayWords(r.resigned_on)}.</Text> Your last day is {dayWords(r.last_day)}; your access ends after it.{r.by_self ? '' : ' An Admin recorded it.'}</Text></Notice>
        {facts.words ? <T>{facts.words.final_pay_text}</T> : null}
        {r.can_withdraw ? (step === 'withdraw'
          ? <View>
              <T>Withdraw your resignation? You stay on the team. Shifts and jobs after your old last day stay with the team: ask Fleet for them again.</T>
              {err ? <Notice tone="bad">{err}</Notice> : null}
              <Wrap>
                <Button label={busy ? 'Working' : 'Yes, withdraw it'} busy={busy} style={small} testID={`${testId}-withdraw-confirm`}
                  onPress={() => void (async () => {
                    setErr(null); setBusy(true);
                    const x = await act('ops', 'staff_resign_withdraw', {}).catch(() => null);
                    setBusy(false);
                    if (!x || !x.ok) { setErr(x && !x.ok ? x.message : 'Something went wrong. Try again.'); return; }
                    setStep('idle'); ctx.reload();
                  })()} />
                <Button label="Keep my resignation" variant="outline" style={small} onPress={() => setStep('idle')} />
              </Wrap>
            </View>
          : <Button label="Withdraw my resignation" variant="outline" style={small} onPress={() => { setErr(null); setStep('withdraw'); }} testID={`${testId}-withdraw`} />) : null}
      </View>
    );
  }

  if (step === 'idle') {
    return (
      <View>
        <T>Leaving CarmaCars? Give your notice here: {facts.notice_days} days, as your agreement says{facts.can_today ? ' (while you are still in onboarding or your trial period you may leave today)' : ''}. You can withdraw it until your last day.</T>
        <Button label="Resign" variant="outline" style={small} onPress={() => { setErr(null); setStep('form'); }} testID={`${testId}-open`} />
      </View>
    );
  }

  if (step === 'form') {
    const next = () => { const x = lastDayProblem(facts, day); setErr(x); if (!x) setStep('confirm'); };
    return (
      <View testID={`${testId}-form`}>
        <WhenField label="My last day" mode="date" value={day} onChange={setDay} min={facts.earliest} error={err} testID={`${testId}-day`} />
        <T>{facts.notice_days} days from today is {dayWords(facts.default_last_day)}.{facts.can_today ? ' Today is allowed: your access then ends at once.' : ''}</T>
        <Field label="Reason (optional)" value={reason} onChangeText={setReason} maxLength={1000} multiline help="Only the Admins see it." testID={`${testId}-reason`} />
        <Wrap>
          <Button label="Continue" style={small} onPress={next} testID={`${testId}-continue`} />
          <Button label="Cancel" variant="ghost" style={small} onPress={() => setStep('idle')} />
        </Wrap>
      </View>
    );
  }

  // confirm: what happens next
  const now = endsNow(facts, day);
  return (
    <View testID={`${testId}-confirm`}>
      <Text style={[type.body, { color: color.ink, fontFamily: font.semi, marginBottom: space.sm }]}>Before you confirm, here is what happens next:</Text>
      <View testID={`${testId}-next`} style={{ gap: space.sm, marginBottom: space.md }}>
        {nextSteps(facts, day).map((s) => <Text key={s} style={type.small}>{`• ${s}`}</Text>)}
      </View>
      {err ? <Notice tone="bad">{err}</Notice> : null}
      <Wrap>
        <Button label={busy ? 'Sending' : now ? 'Confirm: I leave today' : 'Confirm my resignation'} busy={busy} style={small} testID={`${testId}-submit`}
          onPress={() => void (async () => {
            setErr(null); setBusy(true);
            // the page is not reloaded when the access ends now: the confirmation stays on screen, then Sign out
            const x = await act<Sent>('ops', 'staff_resign', { last_day: day, reason: reason.trim() || null }).catch(() => null);
            setBusy(false);
            if (!x || !x.ok) { setErr(x && !x.ok ? x.message : 'Something went wrong. Try again.'); return; }
            setSent(x.data); setStep('done');
          })()} />
        <Button label="Back" variant="ghost" style={small} disabled={busy} onPress={() => setStep('form')} />
      </Wrap>
    </View>
  );
};
