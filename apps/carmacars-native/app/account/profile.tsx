import { useEffect, useState } from 'react';
import { Text, View } from 'react-native';
import { Stack } from 'expo-router';
import { useApp, useAct, useLoad } from '@/app-state';
import type { AccProfile } from '@/logic/account/shared';
import { space, textSize, type } from '@/theme';
import { Avatar, Pill } from '@/ui/look';
import { Busy, Button, Failed, Field, Screen, Small } from '@/ui/kit';
import { AccountTabs, breakable, Dl, Say, Section } from '@/ui/account/parts';
import { AddressFields, type AddressValue } from '@/ui/account/address';
import { BirthdayForm } from '@/ui/account/birthday';
import { ProfileChecklistCard } from '@/ui/account/profile-checklist';
import { ChannelCard, SelfProfileCard, SignInCard } from '@/ui/account/profile-cards';

// Account > Profile (/account/profile, web app/account/profile/ProfileTab.tsx): who you are, your contact details with the
// address lookup, a secondary contact, your birthday, your name and password, sign-in, card on file, drivers and how we
// reach you. Alerts on this phone, the app lock, passkeys, location and deleting the account are on the Profile tab.
const STATUS: Record<string, string> = { verified: 'Verified', pending: 'In review', unverified: 'Not verified yet', rejected: 'Needs new photos' };

export default function Profile() {
  const { api, reloadMe } = useApp();
  const r = useLoad<AccProfile>('account:profile', () => api.call('account.profile'));
  const saved = () => { r.reload(); void reloadMe(); };
  const p = r.data;
  const rn = p?.renter;
  return (
    <Screen onRefresh={r.reload} refreshing={r.refreshing} testID="account-profile" grouped>
      <Stack.Screen options={{ title: 'Account' }} />
      <AccountTabs on="profile" />
      {r.loading ? <Busy label="Loading your account" shape="form" /> : !p ? <Failed message={r.error ?? 'Not loaded.'} onRetry={r.reload} /> : (<>
        {p.missing ? <ProfileChecklistCard m={p.missing} /> : null}
        <Section>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md, marginBottom: space.md }}>
            <Avatar name={rn?.legal_name ?? p.user?.full_name ?? ''} size={56} tone="ink" />
            <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
              <Text style={type.h3} accessibilityLabel={`Legal name: ${rn?.legal_name ?? p.user?.full_name ?? ''}`}>{rn?.legal_name ?? p.user?.full_name ?? ''}</Text>
              <Text style={[type.small, { fontSize: textSize.sub, lineHeight: 20 }]}>{breakable(p.user?.email ?? p.email ?? '')}</Text>
              <Pill label={rn ? STATUS[rn.identity_status] ?? rn.identity_status : 'Checked with your first booking'} tone={rn?.identity_status === 'verified' ? 'ok' : rn?.identity_status === 'rejected' ? 'red' : 'grey'} />
            </View>
          </View>
          {/* REQ-852: a complete profile with a verified ID is Rewards Gold and books instantly */}
          {rn?.identity_status !== 'verified' ? <Small style={{ marginBottom: 6 }}>With a complete profile and a verified ID you are Rewards Gold, you can book instantly, and an open request turns into an instant booking when the car is still free at the same price.</Small> : null}
          <Small>Your legal name is locked once you are verified: ask for a change under Your name and password. You change your email under Sign-in below.</Small>
        </Section>
        <Section title="Contact details" icon="home" fold={!!(rn?.mobile && rn.address_line1)} delay={40}>
          {rn ? <ContactForm initial={{ mobile: rn.mobile ?? p.user?.phone ?? '', address_line1: rn.address_line1 ?? '', address_line2: rn.address_line2 ?? '', city: rn.city ?? '', province: rn.province ?? '',
            postal_code: rn.postal_code ?? '', country: rn.country ?? 'Canada' }} onSaved={saved} />
            : <Small>Your contact details are saved with your first booking request.</Small>}
        </Section>
        {rn ? <Section title="Secondary contact (optional)" icon="users" fold testID="profile-secondary-contact" delay={80}>
          <Small style={{ marginBottom: space.sm }}>Someone we may call if we cannot reach you during a rental.</Small>
          <SecondaryContact initial={p.secondary} onSaved={saved} />
        </Section> : null}
        {rn && p.birthday ? <Section title="Birthday (optional)" icon="gift" fold testID="profile-birthday" delay={120}>
          <Small style={{ marginBottom: space.sm }}>For your Rewards birthday reward: a discount on a rental near your birthday from the Gold tier up.</Small>
          <BirthdayForm b={p.birthday as never} idp="profile-birthday" onSaved={r.reload} />
        </Section> : null}
        {p.self ? <SelfProfileCard data={p.self} onSaved={saved} delay={160} /> : null}
        {p.sign_in ? <SignInCard state={p.sign_in} onSaved={saved} delay={200} /> : null}
        <Section title="Card on File" icon="wallet" delay={240}>
          {p.cards.length ? <Dl rows={p.cards.map((c) => [`${c.brand.toUpperCase()} ending ${c.last4}`, `Expires ${String(c.exp_month).padStart(2, '0')}/${c.exp_year}`])} />
            : <Small>Saved when you pay for your first booking.</Small>}
        </Section>
        <Section title="Drivers" icon="car" delay={280}>
          {p.drivers.length ? <Dl rows={p.drivers.map((d) => [d.full_name, `${d.is_account_holder ? 'You' : 'Additional driver'}, ${STATUS[d.identity_status] ?? d.identity_status}`])} />
            : <Small>None yet. Add a driver from a booking: Manage your trip, Add a driver.</Small>}
        </Section>
        {p.reach ? <ChannelCard reach={p.reach} onSaved={r.reload} delay={320} /> : null}
      </>)}
    </Screen>
  );
}

type Contact = AddressValue & { mobile: string };
function ContactForm({ initial, onSaved }: { initial: Contact; onSaved: () => void }) {
  const { api } = useApp();
  const a = useAct();
  const [v, setV] = useState<Contact>(initial);
  const [ok, setOk] = useState(false);
  useEffect(() => setV(initial), [JSON.stringify(initial)]); // eslint-disable-line react-hooks/exhaustive-deps
  const save = async () => {
    setOk(false);
    const r = await a.act('save', () => api.call('account.profileAct', { body: { action: 'details', p: v } }));
    if (r.ok) { setOk(true); onSaved(); }
  };
  const fe = a.fieldErrors;
  return (
    <View>
      <Field label="Mobile" keyboardType="phone-pad" autoComplete="tel" value={v.mobile} onChangeText={(t) => setV({ ...v, mobile: t })} error={fe.mobile} testID="pt-p-mobile" />
      <AddressFields idp="pt-p" value={v} onChange={(patch) => setV((x) => ({ ...x, ...patch }))} streetLabel="Home address" lookupLabel="Find your home address" errors={fe} />
      {a.error && !Object.keys(fe).length ? <View style={{ marginBottom: space.sm }}><Say tone="bad">{a.error}</Say></View> : null}
      {ok ? <View style={{ marginBottom: space.sm }}><Say tone="ok">Saved.</Say></View> : null}
      <Button label={a.busy ? 'Saving' : 'Save'} busy={!!a.busy} onPress={() => void save()} testID="pt-p-save" />
    </View>
  );
}

function SecondaryContact({ initial, onSaved }: { initial: AccProfile['secondary']; onSaved: () => void }) {
  const { api } = useApp();
  const a = useAct();
  const [f, setF] = useState({ name: initial?.name ?? '', relationship: initial?.relationship ?? '', phone: initial?.phone ?? '', email: initial?.email ?? '' });
  const [ok, setOk] = useState(false);
  const set = (k: keyof typeof f) => (t: string) => { setOk(false); a.setError(null); setF((x) => ({ ...x, [k]: t })); };
  const save = async () => {
    const r = await a.act('sc', () => api.call('account.profileAct', { body: { action: 'secondary', p: f } }));
    if (r.ok) { setOk(true); onSaved(); }
  };
  return (
    <View testID="secondary-contact-form">
      <Field label="Name" value={f.name} maxLength={120} onChangeText={set('name')} autoComplete="off" />
      <Field label="How they are related to you" value={f.relationship} maxLength={60} placeholder="Spouse, parent, friend" onChangeText={set('relationship')} />
      <Field label="Phone" keyboardType="phone-pad" value={f.phone} onChangeText={set('phone')} />
      <Field label="Email" keyboardType="email-address" autoCapitalize="none" value={f.email} onChangeText={set('email')} help="A phone, an email or both. Leave the name empty to remove the contact." />
      {a.error ? <View style={{ marginBottom: space.sm }}><Say tone="warn">{a.error}</Say></View> : null}
      {ok ? <View style={{ marginBottom: space.sm }}><Say tone="ok">Saved.</Say></View> : null}
      <Button variant="outline" label={a.busy ? 'Saving' : 'Save the contact'} busy={!!a.busy} onPress={() => void save()} testID="secondary-contact-form-save" />
    </View>
  );
}
