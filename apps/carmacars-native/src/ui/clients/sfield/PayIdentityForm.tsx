import { useState } from 'react';
import { Text, View } from 'react-native';
import { color, space, type } from '@/theme';
import { Button, Card, Field, Small } from '@/ui/kit';
import type { ClientComp } from '../types';
import { validSin } from './model';
import { Done, failed, PhotoPick, useField, type Picked } from './parts';

// web/src/features/field-portal/PayIdentityForm.tsx: My pay > Pay details, the step before the first pay. The SIN is checked
// here, encrypted on the server and never shown again: only its last 3 digits. The void cheque is a private file. Finance
// and Admin alone can open either, and each view is logged.
interface PayIdentity { legal_name: string | null; email: string | null; phone: string | null; sin: string | null; cheque: boolean; complete: boolean; missing: string[] }

export const PayIdentityForm: ClientComp<{ v: PayIdentity }> = ({ p: { v }, ctx }) => {
  const { fn } = useField();
  const [open, setOpen] = useState(!v.complete);
  const [f, setF] = useState({ legal_name: v.legal_name ?? '', email: v.email ?? '', phone: v.phone ?? '', sin: '' });
  const [cheque, setCheque] = useState<Picked | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [ok, setOk] = useState(false);
  const [pending, setPending] = useState(false);
  const set = (k: keyof typeof f, x: string) => setF((s) => ({ ...s, [k]: x }));
  const save = async () => {
    setErr(null); setOk(false);
    if (f.sin && !validSin(f.sin)) { setErr('Check the SIN: 9 digits, as on your SIN letter.'); return; }
    setPending(true);
    const r = await fn<PayIdentity>('payIdentity', { ...f, cheque });
    setPending(false);
    if (!r.ok) { setErr(failed(r)); return; }
    setOk(true); set('sin', ''); setCheque(null);
    if (r.data.complete) setOpen(false);
    ctx.reload();
  };
  return (
    <Card testID="pay-identity" style={v.complete ? { borderColor: color.ok } : undefined}>
      <Text accessibilityRole="header" style={[type.h3, { marginBottom: space.sm }]}>{v.complete ? 'Pay details: done' : 'Pay details: needed before you are paid'}</Text>
      {v.complete ? <Done text={`${v.legal_name}, SIN ${v.sin}, void cheque on file.`} /> : <Small style={{ marginBottom: space.sm }}>Still needed: {v.missing.join(', ')}.</Small>}
      {!open ? <Button label="Change my pay details" variant="outline" onPress={() => setOpen(true)} testID="pid-change" /> : (
        <View>
          <Field label="Full legal name (as on your SIN letter)" value={f.legal_name} onChangeText={(x) => set('legal_name', x)} autoComplete="name" textContentType="name" testID="pid-name" />
          <Field label="Email" value={f.email} onChangeText={(x) => set('email', x)} autoComplete="email" keyboardType="email-address" autoCapitalize="none" textContentType="emailAddress" />
          <Field label="Phone" value={f.phone} onChangeText={(x) => set('phone', x)} autoComplete="tel" keyboardType="phone-pad" textContentType="telephoneNumber" />
          <Field label={`SIN ${v.sin ? `(on file: ${v.sin}; type it only to change it)` : ''}`} value={f.sin} maxLength={11} keyboardType="number-pad" autoComplete="off"
            onChangeText={(x) => set('sin', x.replace(/[^\d -]/g, ''))} help="Kept encrypted. Only Finance and Admin can see it, and every look is recorded." testID="pid-sin" />
          <PhotoPick file={cheque} set={setCheque} pdf label={v.cheque ? 'Void cheque on file: tap to replace' : 'Photo of a void cheque'} testId="pid-cheque" />
          <Button label={pending ? 'Saving' : 'Save my pay details'} busy={pending} onPress={() => void save()} testID="pid-save" />
          {err ? <Text accessibilityRole="alert" style={[type.body, { color: color.red }]}>{err}</Text> : null}
          {ok ? <Done text="Saved." /> : null}
        </View>)}
    </Card>
  );
};
