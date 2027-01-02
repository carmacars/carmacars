import { Text } from 'react-native';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { DOCS, FILE_PATHS, SIGN, day } from '@/logic/investor';
import { color, space, type } from '@/theme';
import { Button, Notice, Screen, Small } from '@/ui/kit';
import { Gate, Panel, useFile, useInvestor } from '@/ui/investor';
import { SignForm, type SignDoc, type SignWords } from '@/ui/investor-sign';
import { SignSummary } from '@/ui/owner-docs';

// One document sent to sign (features/manual/SignPages.tsx SignOne): check the details, read it, sign it here.
interface Facts extends SignDoc, SignWords { status: string; signed_at: string | null; method: string | null; signed_document_id: string | null; summary: Array<{ label: string; value: string; fix?: string | null }> }

export default function SignOne() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const file = useFile();
  const l = useInvestor<Facts>(`investor.signOne:${id}`, 'investor.signOne', { params: { id } });
  if (!l.data) return <><Stack.Screen options={{ title: SIGN.title }} /><Gate l={l} label="Opening the document" failed={DOCS.loadFailed} /></>;
  const f = l.data;
  const doc = f.signed_document_id ?? f.document_id;
  return (
    <Screen grouped testID="sign-one" onRefresh={l.reload} refreshing={l.refreshing}>
      <Stack.Screen options={{ title: f.title }} />
      <Button label={SIGN.back} variant="ghost" onPress={() => router.replace('/investor/documents?tab=sign' as never)} />
      <Text accessibilityRole="header" style={[type.h1, { marginBottom: space.xs }]}>{f.title}</Text>
      {f.agreement_number ? <Small>{SIGN.agreement(f.agreement_number)}</Small> : null}
      {file.error ? <Notice tone="bad">{file.error}</Notice> : null}
      {f.status === 'signed' ? (
        <Panel title={SIGN.signed} testID="sign-one-signed">
          <Small>{SIGN.oneSigned(f.method === 'paper', f.signed_at ? day(f.signed_at) : null)}</Small>
          <Button label={SIGN.openSigned} variant="outline" onPress={() => void file.open(FILE_PATHS.signDoc(doc))} busy={!!file.busy} />
        </Panel>
      ) : f.status !== 'sent' ? <Small>{SIGN.withdrawn}</Small> : <>
        <Small style={{ color: color.body, marginVertical: space.sm }}>{SIGN.oneNext}</Small>
        <SignSummary rows={f.summary} next={SIGN.checkNextOne} />
        <Panel title={SIGN.read}>
          <Button label={SIGN.openPdf} variant="outline" onPress={() => void file.open(FILE_PATHS.signDoc(f.document_id))} busy={!!file.busy} testID="sign-read" />
          <Small>{SIGN.questions}</Small>
        </Panel>
        <Panel title={SIGN.sign}><SignForm docs={[f]} words={f} onDone={l.reload} /></Panel>
      </>}
    </Screen>
  );
}
