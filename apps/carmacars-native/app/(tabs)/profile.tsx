import { useEffect, useState } from 'react';
import { Alert, Platform, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useApp } from '@/app-state';
import { APP_VERSION, openSite } from '@/native';
import { heldMessage, portalPath, tabsFor } from '@/logic/roles';
import { useChosenPortal } from '@/ui/auth/portal-choice';
import { disablePush, enablePush, pushIsOn } from '@/push';
import { StyleSheet } from 'react-native';
import { color, font, space } from '@/theme';
import { Button, Glow, Notice, PortalHero, Screen, Small } from '@/ui/kit';
import { ListGroup, ListRow } from '@/ui/list';
import { WalletPasses } from '@/ui/wallet-passes';

// Profile: the account, alerts on this phone, the app lock, passkeys, deleting the account, and the rest of the site.
export default function Profile() {
  const { api, me, session, signOut, lockEnabled, lockAvailable, setLockEnabled, config, portal, reloadMe, open } = useApp();
  // REQ-1132: Messages moved off the renter's tab bar for Rewards; it is the first row here when it is not a tab
  const tabs = tabsFor(me?.roles ?? null, useChosenPortal(me?.user.id));
  const messagesRow = !!me && (me.roles.renter || me.roles.owner) && !tabs.includes('inbox');
  const router = useRouter();
  const [push, setPush] = useState(false);
  const [msg, setMsg] = useState<{ tone: 'ok' | 'bad'; text: string } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  useEffect(() => { void pushIsOn().then(setPush); }, [session]);
  // REQ-780: the Rewards stamp card in Apple Wallet (iPhone, once the server has its pass certificate)
  const rewardsCard = async () => {
    setBusy('wallet'); setMsg(null);
    const r = await api.call('me.rewardsWallet');
    setBusy(null);
    if (r.ok) await openSite(r.data.url); else setMsg({ tone: 'bad', text: r.code === 'not_found' ? 'You have no Rewards card yet. It starts with your first finished trip.' : r.message });
  };

  if (!session) {
    return (
      <Screen testID="profile" grouped>
        <PortalHero mark kicker="Your account" title="Welcome" lead="Sign in to book a car, sign your agreement, pay, check in and follow your trip.">
          <Button label="Sign in" onPress={() => router.push('/sign-in')} testID="go-sign-in" style={{ marginTop: space.lg }} />
        </PortalHero>
        <View style={{ height: space.sm }} />
        <ListGroup>
          <ListRow icon="info" label="How it works" role="link" onPress={() => open('/how-it-works')} />
          <ListRow icon="lock" label="Privacy" role="link" onPress={() => open('/privacy')} />
          <ListRow icon="file" label="Terms" role="link" onPress={() => open('/terms')} />
        </ListGroup>
        <Small style={{ textAlign: 'center', color: color.groupedText }}>CarmaCars {APP_VERSION}</Small>
      </Screen>
    );
  }
  const togglePush = async (on: boolean) => {
    setBusy('push'); setMsg(null);
    if (on) { const r = await enablePush(api, portal); if (r.ok) setPush(true); else setMsg({ tone: 'bad', text: r.message }); }
    else { await disablePush(api); setPush(false); }
    setBusy(null);
  };
  const test = async () => { setBusy('test'); const r = await api.call('me.pushTest'); setBusy(null); setMsg(r.ok ? { tone: 'ok', text: 'A test alert is on its way to your devices.' } : { tone: 'bad', text: r.message }); };
  const toggleLock = async (on: boolean) => { if (!(await setLockEnabled(on))) setMsg({ tone: 'bad', text: 'The app lock was not changed.' }); };
  const out = () => Alert.alert('Sign out?', 'This phone forgets your session. Your account and bookings stay as they are.', [{ text: 'Cancel', style: 'cancel' }, { text: 'Sign out', style: 'destructive', onPress: () => { void signOut().then(() => router.replace('/')); } }]);
  const held = heldMessage(me?.roles ?? null);
  const portalHome = portalPath(me?.roles ?? null);

  const name = me?.roles.greeting ?? me?.roles.name ?? 'Your account';
  return (
    <Screen onRefresh={() => void reloadMe()} testID="profile" grouped>
      {msg ? <Notice tone={msg.tone}>{msg.text}</Notice> : null}
      {me?.needs_two_step ? <Notice tone="warn" title="Two-step sign-in needed"><Button label="Enter the code" onPress={() => router.push('/two-step')} /></Notice> : null}
      {held ? <Notice tone="warn">{held}</Notice> : null}
      {/* REQ-998: the account as iOS Settings draws it: who you are first, then grouped rows */}
      {/* Dec 12 02:00Z (the owner: "gradients and black are ok in some places"): who you are on the brand's red panel */}
      <View style={st.who} testID="profile-who">
        <Glow id="glow-who" tone="red" />
        <View style={st.avatar}><Text style={st.initial}>{name.trim().charAt(0).toUpperCase() || 'C'}</Text></View>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={st.name} numberOfLines={1}>{name}</Text>
          {me?.user.email ? <Text style={st.sub} numberOfLines={1}>{me.user.email}</Text> : null}
          {me?.user.phone ? <Text style={st.sub} numberOfLines={1}>{me.user.phone}</Text> : null}
        </View>
      </View>
      <ListGroup>
        {messagesRow ? <ListRow icon="chat" label="Messages" hint="Your conversations with CarmaCars" onPress={() => router.push('/inbox' as never)} testID="open-messages" /> : null}
        <ListRow icon="user" label="My details" hint="Name, phone, address and licence" onPress={() => open('/account/profile')} testID="edit-details" />
        {Platform.OS === 'ios' && config?.wallet && me?.roles.renter ? <ListRow icon="wallet" label="Add my Rewards card to Apple Wallet" onPress={() => void rewardsCard()} busy={busy === 'wallet'} testID="rewards-wallet" /> : null}
      </ListGroup>

      {me && (me.roles.renter || me.roles.tracker_client) ? (
        <ListGroup title="Trackers">
          <ListRow icon="pin" label={me.roles.tracker_client ? 'My trackers' : 'I have a CarmaCars tracker'} hint={me.roles.tracker_client ? 'Where each one is, its battery, and your points' : 'Add it with the serial number on the box'} onPress={() => router.push('/trackers' as never)} testID="open-trackers" />
        </ListGroup>
      ) : null}

      <WalletPasses />

      <ListGroup title="Notifications">
        <ListRow icon="gear" label="Notification preferences" hint="Push, email and text, quiet hours, summaries" onPress={() => router.push('/settings/notifications' as never)} testID="notify-prefs-open" />
        <ListRow icon="grid" label="Widget" hint="What the Home Screen widget shows" onPress={() => router.push('/settings/widget' as never)} testID="widget-open" />
        {me?.push_available ? <ListRow icon="bell" label="Alerts on this phone" hint="Offers, payments, pickups and messages" on={push} onToggle={(v) => void togglePush(v)} busy={busy === 'push'} testID="push-toggle" /> : null}
        {me?.push_available && push ? <ListRow icon="list" label="Choose what alerts me" onPress={() => router.push('/settings/alerts' as never)} /> : null}
        {me?.push_available && push ? <ListRow icon="phoneApp" label="Send a test alert" onPress={() => void test()} busy={busy === 'test'} /> : null}
      </ListGroup>

      <ListGroup title="Security" foot={lockAvailable ? undefined : 'Set up Face ID, a fingerprint or a passcode on this phone to lock the app.'}>
        {lockAvailable ? <ListRow icon="lock" label="App lock" hint="Face ID, fingerprint or passcode after 5 minutes away" on={lockEnabled} onToggle={(v) => void toggleLock(v)} testID="lock-toggle" /> : null}
        <ListRow icon="key" label="Passkeys" onPress={() => router.push('/settings/passkeys' as never)} testID="passkeys" />
      </ListGroup>

      <ListGroup title="Privacy" foot="Staff only on shift or on a job; renters and owners only around a pickup or return.">
        <ListRow icon="map" label="Location on the live map" onPress={() => router.push('/settings/location' as never)} testID="location-open" />
      </ListGroup>

      {portalHome ? (
        <ListGroup title={me?.roles.admin ? 'Admin' : 'More of your work'}>
          <ListRow icon="briefcase" label={me?.roles.admin ? 'Admin portal' : 'My portal'} onPress={() => open(portalHome)} testID="open-portal" />
          {/* R51 (5302, REQ-131): a manager's team, read only */}
          {me?.roles.manager && !me.roles.admin ? <ListRow icon="users" label="My team" onPress={() => open('/staff/team')} testID="open-team" /> : null}
        </ListGroup>
      ) : null}

      <ListGroup title="Help and legal">
        <ListRow icon="phone" label="Contact us" onPress={() => open('/contact')} />
        <ListRow icon="shield" label="Privacy" onPress={() => open('/privacy')} />
        <ListRow icon="file" label="Terms" onPress={() => open('/terms')} />
      </ListGroup>

      <ListGroup>
        <ListRow icon="logout" label="Sign out" tone="red" onPress={out} testID="sign-out" />
        <ListRow icon="trash" label="Delete my account" tone="red" onPress={() => router.push('/settings/delete-account' as never)} testID="delete-account" />
      </ListGroup>
      <Small style={{ textAlign: 'center', marginTop: space.sm, color: '#8E8E93' }}>CarmaCars {APP_VERSION} · 18122211 Canada Inc.</Small>
    </Screen>
  );
}

const st = StyleSheet.create({
  who: { flexDirection: 'row', alignItems: 'center', gap: space.md, backgroundColor: color.red, borderRadius: 16, overflow: 'hidden', padding: space.lg, marginBottom: space.lg },
  avatar: { width: 56, height: 56, borderRadius: 28, backgroundColor: color.white, alignItems: 'center', justifyContent: 'center' },
  initial: { fontFamily: font.display, fontSize: 24, color: color.red },
  name: { fontFamily: font.semi, fontSize: 20, color: color.white },
  sub: { fontFamily: font.text, fontSize: 15, color: 'rgba(255,255,255,0.85)' }
});
