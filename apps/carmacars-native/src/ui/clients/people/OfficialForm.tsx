// Mirrors features/official-forms/OfficialForm.tsx: the owner's official registry form, printed and signed in ink. The
// publisher's PDF is filled by the website's own fill.ts (people.officialFill: the browser's code, run on the server, as
// the phone has no CompressionStream or Web Crypto for it), then saved or shared from the phone.
import { useState } from 'react';
import { cacheFile, shareFile } from '../claims/_ui';
import { Text, View } from 'react-native';
import { Button, Card, H3, Notice, Row, Small } from '@/ui/kit';
import { font, space, type } from '@/theme';
import type { ClientComp } from '../types';
import { MsgLine, useBusy, usePeopleFn, type Msg } from './bits';
import { readableMissing } from './rules';

type Official = { id: string; form_code: string; title: string | null; vehicle_name: string; status: string; missing: string[]; field_values: Record<string, string | null>; field_map: Record<string, unknown>; signed_document_id: string | null };

export const OfficialForm: ClientComp<{ f: Official; templateHref?: string; docBase?: string }> = ({ p: { f, templateHref, docBase }, ctx }) => {
  const staff = !!docBase;
  const fn = usePeopleFn();
  const { busy, run } = useBusy();
  const [msg, setMsg] = useState<Msg>(null);
  const signed = f.status === 'signed' || f.status === 'filed';
  const download = () => void run(async () => {
    setMsg(null);
    const r = await fn<{ b64: string; xfaOnly: boolean }>('officialFill', { path: templateHref ?? `/owner/documents/forms/${f.id}/template`, values: f.field_values, map: f.field_map });
    if (!r.ok) { setMsg({ ok: false, text: r.code === 'not_found' ? 'The form could not be opened. Try again.' : r.message }); return; }
    try {
      await shareFile(await cacheFile({ name: `${f.form_code}-${f.vehicle_name.replace(/[^\w]+/g, '-')}.pdf`, b64: r.data.b64 }), 'application/pdf');
      setMsg({ ok: true, text: r.data.xfaOnly
        ? 'Downloaded. This form is an Adobe form: open it in Adobe Acrobat Reader (free) to see and print it; other PDF viewers show a blank page, as they do with the form from ServiceOntario.'
        : 'Downloaded. Check every value, then print it.' });
    } catch { setMsg({ ok: false, text: 'The form could not be made.' }); }
  });
  return (
    <View testID="official-form">
      <Card>
        <H3>{staff ? 'The form, filled from the owner\'s records' : 'Your form, filled from your records'}</H3>
        {f.missing.length > 0 ? <Notice tone="bad">{`Still missing: ${(staff ? f.missing : readableMissing(f.missing)).join(', ')}. Ask us to add it before you print it.`}</Notice> : null}
        <Small style={{ marginVertical: space.sm }}>This is the official ServiceOntario form, exactly as ServiceOntario publishes it. Only its empty text boxes are filled in, from your application and your vehicle.</Small>
        {staff
          ? <Text testID="official-ink" style={[type.small, { marginBottom: space.sm }]}><Text style={{ fontFamily: font.semi }}>Print ready, with no signature on it.</Text> The owner's on-screen signature is kept beside the form, never on it. Print this form for the registry: the owner ticks its boxes and signs it in ink there.</Text>
          : <Text testID="official-ink" style={[type.small, { marginBottom: space.sm }]}><Text style={{ fontFamily: font.semi }}>Sign it on screen. Print it and sign it in ink.</Text> Your on-screen signature is kept with us as your agreement to the values; it is never put on the form. Tick its boxes and sign the printed form by hand, at the registry office or before you go, as we tell you.</Text>}
        <Row style={{ flexWrap: 'wrap' }}>
          <Button label={busy ? 'Preparing' : staff ? 'Download the print-ready form' : 'Download the filled form'} busy={busy} testID="official-download" onPress={download} />
          {signed && f.signed_document_id ? <Button label="Open the signed copy" variant="outline" testID="official-signed-copy" onPress={() => ctx.open(`${docBase ?? '/owner/documents'}/${f.signed_document_id}`)} /> : null}
        </Row>
      </Card>
      {signed ? <View testID="official-signed"><Small>{f.status === 'filed' ? 'Filed at the registry.' : 'Signed. We file it at the registry with you.'}</Small></View> : null}
      <MsgLine m={msg} />
    </View>
  );
};
