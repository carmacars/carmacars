import { Text } from 'react-native';
import { Stack } from 'expo-router';
import { type, TITLE } from '@/theme';
import { Button, Notice, P, Screen } from '@/ui/kit';
import { COMMON, DoneBox, Kicker, LoadFailed, Loading, OneDocSign, PARTNER, signedHow, useOpenDoc, useOwnerLoad, type OneDoc } from '@/ui/owner-docs';

// The partner agreement (the site's /owner/partner-agreement): a partner rental company reads it, filled from its record,
// and signs it here. CarmaCars countersigns at once.
type Data = { title: string; signed: { method: string | null; signed_at: string | null; document_id: string | null } } | ({ title: string; signed: null; partner_number: string } & OneDoc);

export default function PartnerAgreement() {
  const doc = useOpenDoc();
  const q = useOwnerLoad<Data>('owner.partnerAgreement', 'owner.partnerAgreement');
  if (q.loading) return <Loading label="Opening the partner agreement" />;
  if (!q.data) return <LoadFailed error={q.error} code={q.code} onRetry={q.reload} />;
  const d = q.data;
  return (
    <Screen grouped onRefresh={q.reload} refreshing={q.refreshing} testID="owner-partner-agreement-screen">
      <Stack.Screen options={{ title: d.title }} />
      {doc.error ? <Notice tone="bad">{doc.error}</Notice> : null}
      {d.signed ? (<>
        <Text accessibilityRole="header" style={TITLE}>{d.title}</Text>
        <DoneBox title={COMMON.signed} body={`${signedHow(d.signed.method, d.signed.signed_at)}. ${COMMON.nothingElse}`} testID="partner-agreement-signed">
          {d.signed.document_id ? <Button label={COMMON.openSignedCopy} variant="outline" busy={doc.busy !== null} onPress={() => void doc.open(d.signed!.document_id!)} /> : null}
        </DoneBox>
      </>) : (<>
        <Kicker>{PARTNER.kicker(d.partner_number)}</Kicker>
        <Text accessibilityRole="header" style={TITLE}>{d.title}</Text>
        <P>{PARTNER.lead}</P>
        <OneDocSign d={d} signTitle={PARTNER.signTitle} onReload={q.reload} testID="partner-sign-box" />
      </>)}
    </Screen>
  );
}
