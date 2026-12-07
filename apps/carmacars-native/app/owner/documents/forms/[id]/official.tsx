import { Text } from 'react-native';
import { Stack, useLocalSearchParams } from 'expo-router';
import { openSite } from '@/native';
import { useApp } from '@/app-state';
import { type } from '@/theme';
import { Button, Card, Notice, P, Screen, Small } from '@/ui/kit';
import { COMMON, Kicker, LoadFailed, Loading, OFFICIAL, useOpenDoc, useOwnerLoad } from '@/ui/owner-docs';

// A registry form (the site's /owner/documents/forms/[id]/official): the official ServiceOntario form with only its empty
// text boxes filled from the owner's records. It is printed and signed in ink.
interface Data { id: string; form_code: string; title: string | null; vehicle_name: string; status: string; missing: string[]; signed_document_id: string | null }

export default function OfficialForm() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { config } = useApp();
  const doc = useOpenDoc();
  const q = useOwnerLoad<Data>(`owner.official:${id}`, 'owner.official', { id: String(id) });
  if (q.loading) return <Loading label="Opening the form" />;
  if (!q.data) return <LoadFailed error={q.error} code={q.code} onRetry={q.reload} />;
  const f = q.data;
  const signed = f.status === 'signed' || f.status === 'filed';
  return (
    <Screen onRefresh={q.reload} refreshing={q.refreshing} testID="official-form">
      <Stack.Screen options={{ title: OFFICIAL.pageTitle }} />
      <Kicker>{COMMON.documents}</Kicker>
      <Text accessibilityRole="header" style={type.h1}>{OFFICIAL.heading(f.form_code, f.title)}</Text>
      <P>{f.vehicle_name}</P>
      <Card>
        <Text style={type.h3}>{OFFICIAL.boxTitle}</Text>
        {f.missing.length ? <Notice tone="bad">{OFFICIAL.missing(f.missing)}</Notice> : null}
        <Small>{OFFICIAL.body}</Small>
        <Text style={[type.small, { marginVertical: 8 }]} testID="official-ink"><Text style={{ fontWeight: '700' }}>{OFFICIAL.inkTitle}</Text> {OFFICIAL.inkBody}</Text>
        {/* the filled PDF is made from the official form by the site (pdf filling runs where the file is opened) */}
        <Button label={OFFICIAL.download} onPress={() => void openSite(`/owner/documents/forms/${f.id}/official`, config?.site_url)} testID="official-download" />
        {signed && f.signed_document_id ? <Button label={COMMON.openSignedCopy} variant="outline" busy={doc.busy !== null} onPress={() => void doc.open(f.signed_document_id!)} testID="official-signed-copy" /> : null}
      </Card>
      {signed ? <Small>{f.status === 'filed' ? OFFICIAL.filed : OFFICIAL.signedNote}</Small> : null}
      {doc.error ? <Notice tone="bad">{doc.error}</Notice> : null}
    </Screen>
  );
}
