import { Text } from 'react-native';
import { Redirect, Stack, useRouter } from 'expo-router';
import { useApp, useLoad } from '@/app-state';
import { color, font, space, type } from '@/theme';
import { Busy, Button, Empty, Failed, H1, P, Screen, Small } from '@/ui/kit';
import { as, LinkText, NOT_OWNER, useGo } from '@/ui/owner-cars';

// No owner account here yet (/owner/not-an-owner, web features/access/Access.tsx NoAccess for the owner portal): who is
// signed in, how to apply, and the portals this account has.
export default function NotAnOwner() {
  const { api, me } = useApp();
  const router = useRouter();
  const go = useGo();
  const p = useLoad<{ email: string; portals: Array<{ label: string; href: string }>; owner: boolean }>(me ? 'owner.notOwner' : null, () => as(api.call('owner.notOwner')));
  const head = <Stack.Screen options={{ title: 'Owner portal' }} />;
  if (!me) return <Screen grouped testID="no-access">{head}<Empty title={NOT_OWNER.title} body={NOT_OWNER.signIn} action={<Button label={NOT_OWNER.signInButton} onPress={() => router.push('/sign-in' as never)} />} /></Screen>;
  if (p.loading) return <>{head}<Screen grouped><Busy /></Screen></>;
  if (!p.data) return <>{head}<Failed message={p.error ?? 'This page could not be loaded.'} onRetry={p.reload} /></>;
  const d = p.data;
  // REQ-1307: an owner has an account, so their portal, not "no owner account"
  if (d.owner) return <Redirect href={'/owner' as never} />;
  return (
    <Screen grouped onRefresh={p.reload} refreshing={p.refreshing} testID="no-access">
      {head}
      <H1>{NOT_OWNER.title}</H1>
      <P>{NOT_OWNER.signedInAs} <Text style={[type.body, { color: color.ink, fontFamily: font.semi }]} testID="no-access-email">{d.email}</Text></P>
      <Small style={{ marginBottom: space.md }}>{NOT_OWNER.text}</Small>
      <Button label={NOT_OWNER.apply} onPress={() => router.push('/list-your-car/apply' as never)} testID="no-access-apply" />
      {d.portals.length ? <><Small style={{ marginTop: space.md }}>{NOT_OWNER.portals}</Small>{d.portals.map((x) => <LinkText key={x.href} label={x.label} onPress={() => go(x.href)} />)}</> : null}
    </Screen>
  );
}
