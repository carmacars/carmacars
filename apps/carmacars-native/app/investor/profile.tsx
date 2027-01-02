import { useState } from 'react';
import { Text } from 'react-native';
import { Stack, useRouter } from 'expo-router';
import { useAct, useApp } from '@/app-state';
import { PROFILE, REQUESTS, cents, monthYear } from '@/logic/investor';
import { color, space, type } from '@/theme';
import { Appear, Button, Check, Chip, Field, Notice, Screen, Small, Wrap } from '@/ui/kit';
import { Gate, Panel, Term, useInvestor } from '@/ui/investor';
import { NotifyPrefs } from '@/ui/owner-account';
// build once (REQ-791): the same parts the owner Account screen draws for these website components
import { SelfProfile } from '@/ui/clients/settings/SelfProfile';
import { SignInSettings } from '@/ui/clients/settings/SignInSettings';
import { NotifyChannelCard } from '@/ui/clients/smisc/NotifyChannel';
import type { Reach } from '../../../../web/src/features/phone/alerts.ts';
import { ChangeEmail } from '@/ui/clients/settings/ChangeEmail';
import { PHONE_CARDS } from '../../../../web/src/features/app-words/owner-account.ts';

// Account (app/investor/profile/page.tsx): contact details read only, the bank account's last four, the notices an
// investor may send (features/investor/Requests.tsx) and two-step sign-in, with the website's SelfProfile,
// SignInSettings and NotifyChannelCard after the contact details. Without sign-in settings, the site's ChangeEmail on its
// own (the shared counterpart, src/ui/clients/settings/ChangeEmail.tsx).
interface Home { investor: { legal_name: string; email: string | null; phone: string | null; address: string | null }; bank_last4: string | null; election_effective_month: string;
  investments: Array<{ id: string; invested_amount_cents: number; investment_date: string }> }

export default function InvestorProfile() {
  const router = useRouter();
  const { open } = useApp();
  const l = useInvestor<{ home: Home; two_step: boolean; self: Record<string, unknown> | null; sign_in: Record<string, unknown> | null; reach: Reach | null }>('investor.profile', 'investor.profile');
  if (!l.data) return <><Stack.Screen options={{ title: PROFILE.title }} /><Gate l={l} label="Loading your account" failed={PROFILE.loadFailed} /></>;
  const { home: h, two_step, self, sign_in, reach } = l.data;
  const ctx = { open, reload: l.reload, path: '/investor/profile' };
  return (
    <Screen grouped testID="investor-profile" onRefresh={l.reload} refreshing={l.refreshing}>
      <Stack.Screen options={{ title: PROFILE.title }} />
      <Small style={{ marginBottom: space.md }}>{PROFILE.purpose}</Small>
      <Panel title={PROFILE.contact}>
        <Term k={PROFILE.name} v={h.investor.legal_name} />
        <Term k={PROFILE.email} v={h.investor.email || PROFILE.none} />
        <Term k={PROFILE.phone} v={h.investor.phone || PROFILE.none} />
        <Term k={PROFILE.address} v={h.investor.address || PROFILE.none} />
        <Term k={PROFILE.bank} v={PROFILE.bankEnding(h.bank_last4)} />
        <Small style={{ marginTop: space.sm }}>{PROFILE.askUs}</Small>
      </Panel>
      {self ? <SelfProfile p={{ data: self as never }} ctx={ctx} /> : null}
      {sign_in ? <SignInSettings p={{ state: sign_in as never }} ctx={ctx} /> : <Panel title={PROFILE.email}><ChangeEmail p={{ current: h.investor.email }} ctx={ctx} /></Panel>}
      {reach ? <NotifyChannelCard p={{ reach }} ctx={ctx} /> : null}
      <Requests investments={h.investments.map((x) => ({ id: x.id, label: REQUESTS.investmentLabel(cents(x.invested_amount_cents), x.investment_date) }))} effective={monthYear(h.election_effective_month)} />
      <Text style={[type.small, { marginBottom: space.md }]}>{PROFILE.filesAt} <Text style={{ color: color.red }} accessibilityRole="link" onPress={() => router.push('/investor/documents?tab=files' as never)}>{PROFILE.filesLink}</Text>.</Text>
      <Panel title={PROFILE.twoStep} testID="two-step-offer">
        <Small>{two_step ? PROFILE.twoStepOn : PROFILE.twoStepOff}</Small>
        {!two_step ? <Button label={PROFILE.twoStepSetup} variant="outline" onPress={() => router.push('/two-step' as never)} /> : null}
      </Panel>
      {/* as on the website's Account page: phone alerts, the notification choices (the shared card) and Delete my account */}
      <Panel title={PHONE_CARDS.alerts}>
        <Small style={{ marginBottom: space.sm }}>Get an alert on this phone the moment something needs you, even with the app closed.</Small>
        <Button label={PHONE_CARDS.alerts} variant="outline" onPress={() => router.push('/settings/alerts' as never)} testID="investor-alerts" />
      </Panel>
      <NotifyPrefs portal="investor" idp="np-investor" />
      <Panel title={PHONE_CARDS.delete}>
        <Small style={{ marginBottom: space.sm }}>Close your account and delete your personal details: profile, licence and selfie photos, saved choices and alerts. We keep rental agreements, receipts and tax records as the law requires.</Small>
        <Button label={PHONE_CARDS.delete} variant="danger" onPress={() => router.push('/settings/delete-account' as never)} testID="investor-delete" />
      </Panel>
      <Button label="Account and settings" variant="outline" onPress={() => router.push('/profile' as never)} />
    </Screen>
  );
}

function Requests({ investments, effective }: { investments: Array<{ id: string; label: string }>; effective: string }) {
  const { api } = useApp();
  const { busy, act } = useAct();
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [mode, setMode] = useState<'pay' | 'reinvest'>('pay');
  const [inv, setInv] = useState(investments[0]?.id ?? '');
  const [to, setTo] = useState('');
  const [note, setNote] = useState('');
  const send = async (action: 'election_change' | 'bank_change' | 'transfer_request', p: Record<string, unknown>) => {
    const r = await act(action, () => api.call('investor.request', { body: { action, p } }));
    setMsg(r.ok ? { ok: true, text: REQUESTS.received } : { ok: false, text: r.message });
  };
  return (
    <>
      <Panel title={REQUESTS.electionTitle}>
        <Small>{REQUESTS.electionNote(effective)}</Small>
        <Check label={REQUESTS.paid} on={mode === 'pay'} onChange={() => setMode('pay')} />
        <Check label={REQUESTS.reinvested} on={mode === 'reinvest'} onChange={() => setMode('reinvest')} />
        <Button label={REQUESTS.send} onPress={() => void send('election_change', { mode })} busy={busy === 'election_change'} disabled={!!busy} testID="election-send" />
      </Panel>
      <Panel title={REQUESTS.bankTitle}>
        <Small>{REQUESTS.bankNote}</Small>
        <Button label={REQUESTS.bankAsk} variant="outline" onPress={() => void send('bank_change', {})} busy={busy === 'bank_change'} disabled={!!busy} />
      </Panel>
      {investments.length ? (
        <Panel title={REQUESTS.transferTitle}>
          <Small style={{ marginBottom: space.sm }}>{REQUESTS.transferNote}</Small>
          <Text style={type.label}>{REQUESTS.investment}</Text>
          <Wrap style={{ marginVertical: space.sm }}>{investments.map((x) => <Chip key={x.id} label={x.label} on={inv === x.id} onPress={() => setInv(x.id)} />)}</Wrap>
          <Field label={REQUESTS.to} value={to} onChangeText={setTo} autoCapitalize="words" />
          <Field label={REQUESTS.note} value={note} onChangeText={setNote} multiline />
          <Button label={REQUESTS.transferSend} variant="outline" onPress={() => void send('transfer_request', { investment: inv, to_name: to, note })} busy={busy === 'transfer_request'} disabled={!!busy || !to.trim()} hint={!to.trim() ? REQUESTS.transferWhy : undefined} />
        </Panel>
      ) : null}
      {msg ? <Appear><Notice tone={msg.ok ? 'ok' : 'bad'}>{msg.text}</Notice></Appear> : null}
    </>
  );
}
