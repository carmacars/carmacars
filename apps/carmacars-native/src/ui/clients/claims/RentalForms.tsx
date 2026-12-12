// Mirrors web/src/features/blindspot/RentalForms.tsx: Admin > Settings > Forms, the second agreement of each booking (0127).
import { useState } from 'react';
import { Text, View } from 'react-native';
import { color, space, type } from '@/theme';
import { Appear, Badge, Button, Card, Field, H2, Small, Wrap } from '@/ui/kit';
import type { ClientComp } from '../types';
import { Status, pickDoc, useCall, useFileView, type Say } from './_ui';

export interface RentalForm {
  form_code: string;
  current: { id: string; version: string; title: string | null; notes: string | null; file_name: string | null; has_file: boolean; sha256: string | null; page_count: number | null;
    verified: boolean; verified_at: string | null; verified_by_name: string | null; uploaded_at: string | null; uploaded_by_name: string | null } | null;
  versions: number;
  rep: { name: string; full_name: string | null; has_signature: boolean; signature_at: string | null; signature_by_name: string | null } | null;
  bookings: { open: number; signed: number };
  mailing_address: string | null;
  hst_number: string | null;
}

const LINK = { color: color.ink, textDecorationLine: 'underline' as const };

function FormCard({ f, ctx }: { f: RentalForm; ctx: Parameters<ClientComp>[0]['ctx'] }) {
  const { busy, fn } = useCall();
  const view = useFileView();
  const [msg, setMsg] = useState<Say>(null);
  const [name, setName] = useState(f.rep?.name ?? 'Ahmad');
  const [full, setFull] = useState(f.rep?.full_name ?? '');
  const t = f.current; const code = f.form_code;
  const inUse = !!t?.has_file && t.verified;
  const send = async (kind: 'pdf' | 'png') => {
    const file = await pickDoc([kind === 'pdf' ? 'application/pdf' : 'image/png']);
    if (!file) return;
    if (typeof file === 'string') { setMsg({ ok: false, text: file }); return; }
    setMsg(null);
    const r = await fn<{ same?: boolean }>(kind === 'pdf' ? 'claims.uploadRentalForm' : 'claims.uploadRentalSignature', { file, form_code: code });
    setMsg(r.ok ? { ok: true, text: kind === 'pdf' ? ((r.data as { same?: boolean } | null)?.same ? 'That is the PDF already stored.' : 'Stored. Download the filled sample, then press "Checked: use for bookings".') : 'Signature stored: it is used on every new agreement.' } : { ok: false, text: r.message });
    if (r.ok) ctx.reload();
  };
  const uploadPdf = () => void send('pdf');
  const uploadPng = () => send('png');
  const check = async (checked: boolean) => {
    const r = await fn('claims.rentalFormCheck', { template: t!.id, checked });
    setMsg(r.ok ? { ok: true, text: checked ? 'In use: each booking gets it with its rental agreement from now on.' : 'No longer used for new agreements.' } : { ok: false, text: r.message });
    if (r.ok) ctx.reload();
  };
  const saveRep = async (clear = false) => {
    const r = await fn('claims.rentalFormRep', { p: clear ? { form_code: code, clear_signature: true } : { form_code: code, rep_name: name, rep_full_name: full } });
    setMsg(r.ok ? { ok: true, text: clear ? 'Signature image removed: the name is written in a script hand.' : 'Saved.' } : { ok: false, text: r.message });
    if (r.ok) ctx.reload();
  };
  return (
    <Card testID={`rental-form-${code}`} style={{ marginBottom: space.md }}>
      <H2>{t?.title ?? code}</H2>
      <View testID={`rental-form-state-${code}`}><Badge label={inUse ? 'In use for bookings' : t?.has_file ? 'To check' : 'No PDF yet'} tone={inUse ? 'dark' : t?.has_file ? 'red' : 'muted'} /></View>
      <Small style={{ marginVertical: space.sm }}>The second agreement of every booking, beside CarmaCars&apos; rental agreement: filled from the booking, the renter and the car, and signed by the renter with the same one signature. The old address (top left and twice in box 15) is replaced by the mailing address, box 1 by CarmaCars&apos; HST number, and the representative&apos;s signature in box 21.</Small>
      <Small style={{ marginBottom: space.sm }}>{t?.has_file ? `${t.file_name ?? 'PDF'}${t.page_count ? `, ${t.page_count} pages` : ''}, version ${t.version}${t.uploaded_by_name ? `, uploaded by ${t.uploaded_by_name}` : ''}.` : 'Upload Blind Spot\'s blank PDF. It is stored privately, never on the website.'}
        {t?.verified_at ? ` Checked by ${t.verified_by_name ?? 'an Admin'}.` : ''} Bookings: {f.bookings.open} waiting to sign, {f.bookings.signed} signed.</Small>
      {/* as the website: each value, then its settings page as an inline link */}
      <Small>Mailing address: {f.mailing_address ?? 'not set'} <Text accessibilityRole="link" style={LINK} onPress={() => ctx.open('/admin/settings/site')}>Site settings</Text></Small>
      <Small style={{ marginBottom: space.sm }}>HST number (box 1): {f.hst_number ?? 'not set, left blank'} <Text accessibilityRole="link" style={LINK} onPress={() => ctx.open('/admin/settings/program')}>Program settings</Text></Small>
      <Button variant="outline" label={t?.has_file ? 'Upload a new version of the PDF' : 'Upload Blind Spot\'s PDF'} disabled={busy} onPress={uploadPdf} testID={`rental-form-upload-${code}`} />
      {t?.has_file ? <Wrap>
        <Button variant="outline" label="Download the filled sample" onPress={() => void view.open(`/api/staff/rental-form/${t.id}`)} testID={`rental-form-sample-${code}`} />
        <Button variant="outline" label="Sample billed to an insurer" onPress={() => void view.open(`/api/staff/rental-form/${t.id}?insurer=1`)} />
        {t.verified ? <Button variant="outline" label="Stop using it" disabled={busy} onPress={() => void check(false)} />
          : <Button label="Checked: use for bookings" disabled={busy} onPress={() => void check(true)} testID={`rental-form-check-${code}`} />}
      </Wrap> : null}
      <View testID={`rental-form-rep-${code}`} style={{ marginTop: space.md }}>
        <Text accessibilityRole="header" style={[type.label, { marginBottom: space.xs }]}>Authorized company representative (box 21)</Text>
        <Small style={{ marginBottom: space.sm }}>{f.rep?.has_signature ? `Signature image uploaded${f.rep.signature_by_name ? ` by ${f.rep.signature_by_name}` : ''}: it is used in box 21.` : `No signature image: "${f.rep?.name ?? 'Ahmad'}" is written in box 21 in a script hand. Upload a PNG of the signature to use it instead.`}</Small>
        <Field label="Name written in box 21" value={name} maxLength={60} onChangeText={setName} />
        <Field label="Full name, for the signature record" value={full} maxLength={120} onChangeText={setFull} />
        <View style={{ alignItems: 'flex-start' }}><Button variant="outline" label="Save" disabled={busy} onPress={() => void saveRep(false)} /></View>
        <Button variant="outline" label="Signature image (PNG, optional)" disabled={busy} onPress={() => void uploadPng()} />
        {f.rep?.has_signature ? <View style={{ alignItems: 'flex-start' }}><Button variant="outline" label="Remove the image" disabled={busy} onPress={() => void saveRep(true)} /></View> : null}
      </View>
      <Status s={msg} />
      {view.node}
    </Card>
  );
}

export const RentalForms: ClientComp<{ forms: RentalForm[] }> = ({ p, ctx }) => {
  if (!p.forms.length) return null;
  return <Appear><View testID="rental-forms">{p.forms.map((f) => <FormCard key={f.form_code} f={f} ctx={ctx} />)}</View></Appear>;
};
// The website also exports the RentalForm type of the same name; the id RentalForm is a type only and has no counterpart.
