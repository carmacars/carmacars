import { useState } from 'react';
import { Text } from 'react-native';
import { Stack, useLocalSearchParams } from 'expo-router';
import { useApp } from '@/app-state';
import { fillOfficial } from '@/logic/official-fill';
import type { Spec } from '../../../../../../../web/src/features/official-forms/fill.ts';
import { type, TITLE } from '@/theme';
import { Button, Card, Notice, P, Screen, Small } from '@/ui/kit';
import { COMMON, Kicker, LoadFailed, Loading, OFFICIAL, useOpenDoc, useOwnerLoad } from '@/ui/owner-docs';

// A registry form (the site's /owner/documents/forms/[id]/official): the official ServiceOntario form with only its empty
// text boxes filled from the owner's records. It is printed and signed in ink.
interface Data { id: string; form_code: string; title: string | null; vehicle_name: string; status: string; missing: string[]; signed_document_id: string | null;
  field_values: Record<string, string | null>; field_map: Record<string, Spec | string> }

export default function OfficialForm() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { api } = useApp();
  const doc = useOpenDoc();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const q = useOwnerLoad<Data>(`owner.official:${id}`, 'owner.official', { id: String(id) });
  if (q.loading) return <Loading label="Opening the form" />;
  if (!q.data) return <LoadFailed error={q.error} code={q.code} onRetry={q.reload} />;
  const f = q.data;
  const signed = f.status === 'signed' || f.status === 'filed';
  // as the web page: the publisher's blank form, filled here from the values on record, then opened to print or save
  const download = async () => {
    setBusy(true); setMsg(null);
    const t = await api.call('owner.officialTemplate', { params: { id: f.id } });
    const r = t.ok ? await fillOfficial(t.data as { b64: string }, f, `${f.form_code}-${f.vehicle_name.replace(/[^\w]+/g, '-')}.pdf`) : { ok: false as const, text: OFFICIAL.notOpened };
    setMsg(r.ok ? { ok: true, text: r.xfaOnly ? OFFICIAL.downloadedXfa : OFFICIAL.downloaded } : { ok: false, text: r.text });
    setBusy(false);
  };
  return (
    <Screen grouped onRefresh={q.reload} refreshing={q.refreshing} testID="official-form">
      <Stack.Screen options={{ title: OFFICIAL.pageTitle }} />
      <Kicker>{COMMON.documents}</Kicker>
      <Text accessibilityRole="header" style={TITLE}>{OFFICIAL.heading(f.form_code, f.title)}</Text>
      <P>{f.vehicle_name}</P>
      <Card>
        <Text style={type.h3}>{OFFICIAL.boxTitle}</Text>
        {f.missing.length ? <Notice tone="bad">{OFFICIAL.missing(f.missing)}</Notice> : null}
        <Small>{OFFICIAL.body}</Small>
        <Text style={[type.small, { marginVertical: 8 }]} testID="official-ink"><Text style={{ fontWeight: '700' }}>{OFFICIAL.inkTitle}</Text> {OFFICIAL.inkBody}</Text>
        <Button label={busy ? OFFICIAL.preparing : OFFICIAL.download} busy={busy} onPress={() => void download()} testID="official-download" />
        {signed && f.signed_document_id ? <Button label={COMMON.openSignedCopy} variant="outline" busy={doc.busy !== null} onPress={() => void doc.open(f.signed_document_id!)} testID="official-signed-copy" /> : null}
      </Card>
      {signed ? <Small>{f.status === 'filed' ? OFFICIAL.filed : OFFICIAL.signedNote}</Small> : null}
      {msg ? <Notice tone={msg.ok ? 'ok' : 'bad'}>{msg.text}</Notice> : null}
      {doc.error ? <Notice tone="bad">{doc.error}</Notice> : null}
    </Screen>
  );
}
