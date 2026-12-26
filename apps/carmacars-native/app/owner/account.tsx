import { useState } from 'react';
import { Text, View } from 'react-native';
import { Redirect, Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useApp, useLoad } from '@/app-state';
import { space, type } from '@/theme';
import { Appear, Busy, Button, Card, Check, Failed, Field, H2, Notice, Pair, Row, Screen, Small } from '@/ui/kit';
import { DateBox } from '@/ui/clients/money/parts';
import { AccountTabs, AddressLookup, CardTitle, NoticeList, NotifyPrefs, OffersCard, Said } from '@/ui/owner-account';
// build once (REQ-791): the same parts the Admin and staff screens draw for these website components
import { SelfProfile } from '@/ui/clients/settings/SelfProfile';
import { SignInSettings } from '@/ui/clients/settings/SignInSettings';
import { NotifyChannelCard } from '@/ui/clients/smisc/NotifyChannel';
import type { OwnerProfile } from '../../../../web/src/features/owner/types.ts';
import type { Notice as SiteNotice } from '../../../../web/src/features/portal/types.ts';
import type { Reach } from '../../../../web/src/features/phone/alerts.ts';
import { ACCOUNT, ADDRESS, NOTICES, MISSING_DETAILS, OWNER_PROFILE as W, PHONE_CARDS } from '../../../../web/src/features/app-words/owner-account.ts';

// Account (web app/owner/account/page.tsx): the Profile and Notifications tabs, with the website's words and its server
// actions through the mobile API. /owner/profile and /owner/notifications open this screen on their tab, as the site
// redirects them. Banking is the owner money screens' (owner-money area): its tab opens /owner/banking.
type Tab = 'profile' | 'notifications';
interface AccountData { owner: OwnerProfile; unread: number; banking: number; sign_in: Record<string, unknown> | null; reach: Reach | null; self: Record<string, unknown> | null; marketing: boolean; marketing_text: string }
type Load<T> = Promise<{ ok: true; data: T } | { ok: false; code: string; message: string }>;
const KEYS = ['email', 'phone', 'address_line1', 'address_line2', 'city', 'province', 'postal_code', 'hst_number',
  // REQ-1456: a detail still missing on file
  'licence_number', 'date_of_birth', 'corporation_name', 'corporation_number', 'signing_officer_name', 'signing_officer_title'] as const;
type Form = Record<(typeof KEYS)[number], string>;

export function OwnerAccountScreen({ initial }: { initial?: Tab }) {
  const { api, open } = useApp();
  const q = useLocalSearchParams<{ tab?: string }>();
  const [tab, setTab] = useState<Tab>(initial ?? (q.tab === 'notifications' ? q.tab : 'profile'));
  const [version, setVersion] = useState(0);
  const banking = q.tab === 'banking' && !initial;
  const acc = useLoad<AccountData>('owner.account', () => api.call('owner.account') as Load<AccountData>);
  const notes = useLoad<SiteNotice[]>(tab === 'notifications' ? 'notices' : null, () => api.call('notices') as Load<SiteNotice[]>);
  const reload = () => { acc.reload(); if (tab === 'notifications') { notes.reload(); setVersion((v) => v + 1); } };
  if (banking) return <Redirect href={'/owner/banking' as never} />;
  const title = <Stack.Screen options={{ title: ACCOUNT.title }} />;
  if (acc.loading) return <>{title}<Screen grouped><Busy label={ACCOUNT.title} /></Screen></>;
  if (!acc.data) return <>{title}<Failed message={acc.error ?? 'Your account could not be loaded.'} onRetry={acc.reload} /></>;
  const d = acc.data;
  const counts: Record<string, number> = { notifications: d.unread, banking: d.banking };
  return (
    <Screen grouped onRefresh={reload} refreshing={acc.refreshing} testID="owner-account">
      {title}
      {tab !== 'notifications' ? <Text style={[type.lead, { marginBottom: space.md }]}>{ACCOUNT.purposeProfile}</Text> : null}
      <AccountTabs current={tab} counts={counts} onPick={(k) => { if (k === 'banking') open('/owner/banking'); else setTab(k as Tab); }} />
      {tab === 'notifications' ? (
        <Appear>
          <Text style={[type.body, { marginBottom: space.md }]}>{ACCOUNT.purposeNotifications}</Text>
          <H2 style={{ marginTop: 0 }}>{NOTICES.title}</H2>
          {notes.loading ? <Busy label={NOTICES.title} rows={2} /> : !notes.data ? <Failed message={notes.error ?? 'Your messages could not be loaded.'} onRetry={notes.reload} />
            : <NoticeList items={notes.data} onChanged={() => { notes.reload(); acc.reload(); }} />}
          <OffersCard on={d.marketing} text={d.marketing_text} />
          <NotifyPrefs portal="owner" idp="np-owner" version={version} />
        </Appear>
      ) : <ProfileTab d={d} onSaved={acc.reload} />}
    </Screen>
  );
}

function ProfileTab({ d, onSaved }: { d: AccountData; onSaved: () => void }) {
  const { api, open, lockAvailable, lockEnabled, setLockEnabled } = useApp();
  const router = useRouter();
  const ctx = { open, reload: onSaved, path: '/owner/account' };
  const o = d.owner;
  const [v, setV] = useState<Form>({ email: o.email ?? '', phone: o.phone ?? '', address_line1: o.address_line1 ?? '', address_line2: o.address_line2 ?? '', city: o.city ?? '', province: o.province ?? 'ON', postal_code: o.postal_code ?? '', hst_number: o.hst_number ?? '',
    licence_number: '', date_of_birth: '', corporation_name: '', corporation_number: '', signing_officer_name: '', signing_officer_title: '' });
  const [busy, setBusy] = useState(false);
  const [res, setRes] = useState<{ ok: boolean; message?: string; fieldErrors?: Record<string, string> } | null>(null);
  const [lockMsg, setLockMsg] = useState<string | null>(null);
  const set = (k: keyof Form) => (x: string) => setV((p) => ({ ...p, [k]: x }));
  const err = (k: keyof Form) => res?.fieldErrors?.[k] ?? null;
  const save = async () => {
    setBusy(true); setRes(null);
    const r = await api.call('owner.profileSave', { body: { ...v, ...Object.fromEntries(['address_line2', 'hst_number', ...Object.values(MISSING_DETAILS)].map((k) => [k, v[k as keyof Form].trim() || undefined])) } });
    setBusy(false);
    setRes(r.ok ? { ok: true } : { ok: false, message: r.message, fieldErrors: r.fieldErrors });
    if (r.ok) onSaved();
  };
  return (
    <View>
      <Appear>
        <Card testID="owner-contact">
          <CardTitle>{W.contactTitle}</CardTitle>
          <Field label={W.email} value={v.email} onChangeText={set('email')} error={err('email')} keyboardType="email-address" autoCapitalize="none" autoComplete="email" testID="ow-pr-email" />
          <Field label={W.phone} value={v.phone} onChangeText={set('phone')} error={err('phone')} keyboardType="phone-pad" autoComplete="tel" testID="ow-pr-phone" />
          <AddressLookup testID="ow-pr-lookup" onParts={(p) => setV((x) => ({ ...x, ...(p.street ? { address_line1: p.street } : {}), ...(p.unit ? { address_line2: p.unit } : {}), ...(p.city ? { city: p.city } : {}),
            ...(p.province ? { province: p.province } : {}), ...(p.postal_code ? { postal_code: p.postal_code } : {}) }))} />
          <Field label={ADDRESS.street} value={v.address_line1} onChangeText={set('address_line1')} error={err('address_line1')} autoComplete="street-address" testID="ow-pr-address_line1" />
          <Field label={`${ADDRESS.unit}${ADDRESS.optional}`} value={v.address_line2} onChangeText={set('address_line2')} testID="ow-pr-address_line2" />
          <Field label={ADDRESS.city} value={v.city} onChangeText={set('city')} error={err('city')} testID="ow-pr-city" />
          <Row style={{ alignItems: 'flex-start' }}>
            <View style={{ flex: 1 }}><Field label={ADDRESS.province} value={v.province} onChangeText={set('province')} error={err('province')} autoCapitalize="characters" testID="ow-pr-province" /></View>
            <View style={{ flex: 1 }}><Field label={ADDRESS.postal} value={v.postal_code} onChangeText={set('postal_code')} error={err('postal_code')} autoCapitalize="characters" autoComplete="postal-code" testID="ow-pr-postal_code" /></View>
          </Row>
          <Field label={W.hst} value={v.hst_number} onChangeText={set('hst_number')} error={err('hst_number')} placeholder={W.hstPlaceholder} autoCapitalize="characters" testID="ow-pr-hst_number" />
          {o.missing.length ? <View style={{ gap: space.sm }} testID="owner-missing-details">
            <Notice tone="warn">{W.missing(o.missing)}</Notice>
            {o.missing.filter((m) => MISSING_DETAILS[m]).map((m) => { const k = MISSING_DETAILS[m]!; return k === 'date_of_birth' ? <DateBox key={k} label={m} value={v[k]} onChange={set(k)} testID={`ow-pr-${k}`} />
              : <Field key={k} label={m} value={v[k]} onChangeText={set(k)} error={err(k)} autoCapitalize={k === 'licence_number' ? 'characters' : 'words'} testID={`ow-pr-${k}`} />; })}
            {o.missing.some((m) => MISSING_DETAILS[m]) ? <Small>{W.missingOnce}</Small> : null}
          </View> : null}
          {res && !res.ok && !res.fieldErrors ? <Notice tone="bad">{res.message}</Notice> : null}
          {res?.ok ? <Said msg={{ ok: true, text: W.saved }} /> : null}
          <Button label={busy ? W.saving : W.save} onPress={() => void save()} busy={busy} testID="ow-pr-save" />
        </Card>
      </Appear>
      {d.self ? <SelfProfile p={{ data: d.self as never }} ctx={ctx} /> : null}
      {d.sign_in ? <SignInSettings p={{ state: d.sign_in as never }} ctx={ctx} /> : null}
      {d.reach ? <NotifyChannelCard p={{ reach: d.reach }} ctx={ctx} /> : null}
      <Card>
        <CardTitle>{PHONE_CARDS.alerts}</CardTitle>
        <Small style={{ marginBottom: space.sm }}>Get an alert on this phone the moment something needs you, even with the app closed.</Small>
        <Button label={PHONE_CARDS.alerts} variant="outline" onPress={() => router.push('/settings/alerts' as never)} testID="owner-alerts" />
        <CardTitle>{PHONE_CARDS.location}</CardTitle>
        <Small style={{ marginBottom: space.sm }}>Only two hours either side of your pickup or return, so the team can meet you. Never otherwise.</Small>
        <Button label={PHONE_CARDS.location} variant="outline" onPress={() => router.push('/settings/location' as never)} testID="owner-location" />
        {lockAvailable ? (<>
          <CardTitle>{PHONE_CARDS.lock}</CardTitle>
          <Check label={PHONE_CARDS.lock} on={lockEnabled} onChange={(x) => void setLockEnabled(x).then((done) => setLockMsg(done ? null : PHONE_CARDS.lockNotChanged))} testID="owner-lock" />
          <Small>{PHONE_CARDS.lockHint}</Small>
          {lockMsg ? <Notice tone="bad">{lockMsg}</Notice> : null}
        </>) : null}
      </Card>
      <Card testID="owner-legal">
        <CardTitle>{W.legalTitle}</CardTitle>
        <Pair k={W.legalName} v={o.legal_name} />
        <Pair k={W.enrolledAs} v={o.owner_type === 'corporation' ? W.aCorporation : W.anIndividual} />
        {o.corporation_name ? <Pair k={W.corporation} v={W.corpNo(o.corporation_name, o.corporation_number)} /> : null}
        {o.signing_officer_name ? <Pair k={W.officer} v={W.officerLine(o.signing_officer_name, o.signing_officer_title)} /> : null}
        <Small style={{ marginTop: space.sm }}>{W.legalNote}</Small>
      </Card>
      <Card>
        <CardTitle>{PHONE_CARDS.delete}</CardTitle>
        <Small style={{ marginBottom: space.sm }}>Close your account and delete your personal details: profile, licence and selfie photos, saved choices and alerts. We keep rental agreements, receipts and tax records as the law requires.</Small>
        <Button label={PHONE_CARDS.delete} variant="danger" onPress={() => router.push('/settings/delete-account' as never)} testID="owner-delete" />
      </Card>
    </View>
  );
}

export default function OwnerAccount() {
  return <OwnerAccountScreen />;
}
