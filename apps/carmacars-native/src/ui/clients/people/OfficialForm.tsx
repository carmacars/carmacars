// Mirrors features/official-forms/OfficialForm.tsx: the owner's official registry form, printed and signed in ink.
// Filling the publisher's PDF on the phone (features/official-forms/fill.ts, pdf-lib) needs pdf-lib, which the app does not
// have: the values on record are listed, and the filled PDF is downloaded on the website.
import { useState } from 'react';
import { Text, View } from 'react-native';
import { Button, Card, H3, Notice, Row, Small } from '@/ui/kit';
import { space, type } from '@/theme';
import type { ClientComp } from '../types';
import { MsgLine, type Msg } from './bits';
import { readableMissing } from './rules';

type Official = { id: string; form_code: string; title: string | null; vehicle_name: string; status: string; missing: string[]; field_values: Record<string, string | null>; field_map: Record<string, unknown>; signed_document_id: string | null };

export const OfficialForm: ClientComp<{ f: Official; templateHref?: string; docBase?: string }> = ({ p: { f, docBase }, ctx }) => {
  const staff = !!docBase;
  const [msg, setMsg] = useState<Msg>(null);
  const signed = f.status === 'signed' || f.status === 'filed';
  const rows = Object.entries(f.field_values).filter(([, v]) => v);
  return (
    <View testID="official-form">
      <Card>
        <H3>{staff ? 'The form, filled from the owner\'s records' : 'Your form, filled from your records'}</H3>
        {f.missing.length > 0 ? <Notice tone="bad">{`Still missing: ${(staff ? f.missing : readableMissing(f.missing)).join(', ')}. Ask us to add it before you print it.`}</Notice> : null}
        <Small style={{ marginVertical: space.sm }}>This is the official ServiceOntario form, exactly as ServiceOntario publishes it. Only its empty text boxes are filled in, from your application and your vehicle.</Small>
        {staff
          ? <Text testID="official-ink" style={[type.small, { marginBottom: space.sm }]}><Text style={{ fontFamily: 'inter-600' }}>Print ready, with no signature on it.</Text> The owner's on-screen signature is kept beside the form, never on it. Print this form for the registry: the owner ticks its boxes and signs it in ink there.</Text>
          : <Text testID="official-ink" style={[type.small, { marginBottom: space.sm }]}><Text style={{ fontFamily: 'inter-600' }}>Sign it on screen. Print it and sign it in ink.</Text> Your on-screen signature is kept with us as your agreement to the values; it is never put on the form. Tick its boxes and sign the printed form by hand, at the registry office or before you go, as we tell you.</Text>}
        <Row style={{ flexWrap: 'wrap' }}>
          <Button label={staff ? 'Download the print-ready form' : 'Download the filled form'} testID="official-download" onPress={() => setMsg({ ok: false, text: 'The filled PDF cannot be made in the app yet. Open this page on the website to download it.' })} />
          {signed && f.signed_document_id ? <Button label="Open the signed copy" variant="outline" testID="official-signed-copy" onPress={() => ctx.open(`${docBase ?? '/owner/documents'}/${f.signed_document_id}`)} /> : null}
        </Row>
        {rows.length ? <View style={{ marginTop: space.md }}>{rows.map(([k, v]) => <Small key={k}>{k.replace(/_/g, ' ')}: {v}</Small>)}</View> : null}
      </Card>
      {signed ? <View testID="official-signed"><Small>{f.status === 'filed' ? 'Filed at the registry.' : 'Signed. We file it at the registry with you.'}</Small></View> : null}
      <MsgLine m={msg} />
    </View>
  );
};
