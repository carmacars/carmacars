import { Text } from 'react-native';
import { Stack, useLocalSearchParams } from 'expo-router';
import { type, TITLE } from '@/theme';
import { Button, Notice, P, Screen } from '@/ui/kit';
import { COMMON, DoneBox, Kicker, LoadFailed, Loading, OneDocSign, REFERRAL, useOpenDoc, useOwnerLoad, type OneDoc } from '@/ui/owner-docs';

// The Referral Override Agreement (the site's /owner/referral-agreement/[id]): the owner who referred another owner reads
// it, filled from the referral link an Admin set, and signs it here. The Company countersigns at once.
type Data = { title: string; referred: string; signed: { signed_at: string | null; document_id: string | null } } | ({ title: string; referred: string; signed: null } & OneDoc);

export default function ReferralAgreement() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const doc = useOpenDoc();
  const q = useOwnerLoad<Data>(`owner.referralAgreement:${id}`, 'owner.referralAgreement', { id: String(id) });
  if (q.loading) return <Loading label="Opening the agreement" />;
  if (!q.data) return <LoadFailed error={q.error} code={q.code} onRetry={q.reload} />;
  const d = q.data;
  return (
    <Screen grouped onRefresh={q.reload} refreshing={q.refreshing} testID="owner-referral-agreement">
      <Stack.Screen options={{ title: d.title }} />
      {doc.error ? <Notice tone="bad">{doc.error}</Notice> : null}
      {d.signed ? (<>
        <Text accessibilityRole="header" style={TITLE}>{d.title}</Text>
        <P>{REFERRAL.carsOf(d.referred)}</P>
        <DoneBox title={COMMON.signed} body={REFERRAL.signedOn(d.signed.signed_at)} testID="referral-agreement-signed">
          {d.signed.document_id ? <Button label={COMMON.openSignedCopy} variant="outline" busy={doc.busy !== null} onPress={() => void doc.open(d.signed!.document_id!)} /> : null}
        </DoneBox>
      </>) : (<>
        <Kicker>{REFERRAL.kicker(d.referred)}</Kicker>
        <Text accessibilityRole="header" style={TITLE}>{d.title}</Text>
        <P>{REFERRAL.lead}</P>
        <OneDocSign d={d} signTitle={REFERRAL.signTitle} onReload={q.reload} testID="referral-sign-box" />
      </>)}
    </Screen>
  );
}
