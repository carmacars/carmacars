import { Text } from 'react-native';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useApp } from '@/app-state';
import { color, font, TITLE } from '@/theme';
import { Button, Notice, P, Screen } from '@/ui/kit';
import { COMMON, DoneBox, Kicker, LoadFailed, Loading, OneDocSign, SCREEN_FORM, signedHow, useOpenDoc, useOwnerLoad, type OneDoc } from '@/ui/owner-docs';

// Form A or Form B of the Title-Holding and Lease Agreement (the site's /owner/documents/screen/[code]): read on screen and
// signed with the same signature as the agreements. No witness is needed.
type Data = { code: string; title: string; signed: { method: string | null; signed_at: string | null; document_id: string | null } } | ({ code: string; title: string; signed: null } & OneDoc);

export default function ScreenForm() {
  const { code } = useLocalSearchParams<{ code: string }>();
  const router = useRouter();
  const { open } = useApp();
  const doc = useOpenDoc();
  const q = useOwnerLoad<Data>(`owner.screenForm:${code}`, 'owner.screenForm', { code: String(code) });
  if (q.loading) return <Loading label="Opening the form" />;
  if (!q.data) return <LoadFailed error={q.error} code={q.code} onRetry={q.reload} />;
  const d = q.data;
  return (
    <Screen grouped onRefresh={q.reload} refreshing={q.refreshing} testID="owner-screen-form">
      <Stack.Screen options={{ title: SCREEN_FORM.pageTitle }} />
      {doc.error ? <Notice tone="bad">{doc.error}</Notice> : null}
      {d.signed ? (<>
        <Text accessibilityRole="header" style={TITLE}>{d.title}</Text>
        <DoneBox title={COMMON.signed} body={`${signedHow(d.signed.method, d.signed.signed_at)}. ${COMMON.nothingElseForm}`} testID="screen-form-signed">
          {d.signed.document_id ? <Button label={COMMON.openSignedCopy} variant="outline" busy={doc.busy !== null} onPress={() => void doc.open(d.signed!.document_id!)} /> : null}
        </DoneBox>
        <Button label={COMMON.backToDocuments} variant="ghost" onPress={() => router.replace('/owner/documents' as never)} />
      </>) : (<>
        <Kicker>{SCREEN_FORM.kicker}</Kicker>
        <Text accessibilityRole="header" style={TITLE}>{d.title}</Text>
        <P>{SCREEN_FORM.lead} <Text accessibilityRole="link" style={{ color: color.red, fontFamily: font.semi }} onPress={() => open('/owner/sign')}>{SCREEN_FORM.leadLink}</Text>.</P>
        <OneDocSign d={d} signTitle={SCREEN_FORM.signTitle(d.title)} onReload={q.reload} testID="portal-sign-form-box" />
      </>)}
    </Screen>
  );
}
