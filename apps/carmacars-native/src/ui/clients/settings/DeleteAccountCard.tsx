// Mirrors web/src/features/app-shell/DeleteAccountCard.tsx
import { useState } from 'react';
import { View } from 'react-native';
import { Appear, Button, Card, Field, H3, Notice, P, Row, Small } from '@/ui/kit';
import { useCall } from './_ui';
import type { ClientComp } from '../types';

interface State { allowed: boolean; request: { status: 'open' | 'done' | 'withdrawn'; requested_at: string; closed_at: string | null } | null }
const stepOf = (s: State | null | undefined) => (!s || !s.allowed ? 'hidden' : s.request?.status === 'open' ? 'asked' : s.request?.status === 'done' ? 'done' : 'ask');
const fmt = (iso: string) => new Date(iso).toLocaleDateString('en-CA', { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'America/Toronto' });

export const DeleteAccountCard: ClientComp<{ initial: State }> = ({ p }) => {
  const [state, setState] = useState(p.initial);
  const [confirming, setConfirming] = useState(false);
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  const { busy, fn } = useCall();
  const step = stepOf(state);
  if (step === 'hidden') return null;
  const ask = async () => { setError(null); const r = await fn<State>('settings.requestAccountDeletion', { reason }); if (!r.ok) { setError(r.message); return; } setState(r.data); setConfirming(false); };
  const withdraw = async () => { setError(null); const r = await fn<State>('settings.withdrawAccountDeletion'); if (!r.ok) { setError(r.message); return; } setState(r.data); };
  return (
    <Card testID="delete-account">
      <H3>Delete my account</H3>
      {step === 'asked' && state.request ? (
        <View>
          <Small>{`You asked us to delete your account on ${fmt(state.request.requested_at)}. We settle anything still open (a rental, a deposit, a payout), delete your account and email you within 30 days.`}</Small>
          <Button label="Keep my account" variant="outline" disabled={busy} onPress={() => void withdraw()} testID="delete-withdraw" />
        </View>
      ) : null}
      {step === 'done' ? <Small>Your earlier request was completed.</Small> : null}
      {step === 'ask' && !confirming ? (
        <View>
          <Small>Close your account and delete your personal details: profile, licence and selfie photos, saved choices and alerts. We keep rental agreements, receipts and tax records as the law requires.</Small>
          <Button label="Delete my account" variant="outline" onPress={() => setConfirming(true)} testID="delete-start" />
        </View>
      ) : null}
      {step === 'ask' && confirming ? (
        <Appear><View testID="delete-confirm">
          <P>Delete your account? You can no longer sign in once it is done. Anything still open (a rental, a deposit, money owed either way) is settled first.</P>
          <Field label="Anything we should know? (optional)" multiline maxLength={500} value={reason} onChangeText={setReason} />
          <Row>
            <Button label={busy ? 'Sending…' : 'Yes, delete my account'} busy={busy} onPress={() => void ask()} testID="delete-confirm-btn" />
            <Button label="Cancel" variant="ghost" disabled={busy} onPress={() => setConfirming(false)} />
          </Row>
        </View></Appear>
      ) : null}
      {error ? <Notice tone="bad">{error}</Notice> : null}
    </Card>
  );
};
