import { useState } from 'react';
import { View } from 'react-native';
import type { ClientComp } from '../types';
import { space } from '@/theme';
import { Button, Field, Notice, Small } from '@/ui/kit';
import { AddressField, failText, small, useFn } from './parts';

// features/staff/HomeAddressForm: the staff member's own home address (migration 0059), at the first sign-in, in the
// agreement signing step, before Add a rental and in the profile.
type P = { portal: 'va' | 'field'; canada?: boolean; address?: string | null; postal?: string | null; button?: string; testId?: string };
export const HomeAddressForm: ClientComp<P> = ({ p, ctx }) => {
  const fn = useFn();
  const [a, setA] = useState(p.address ?? '');
  const [pc, setP] = useState(p.postal ?? '');
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const testId = p.testId ?? 'home-address-form';
  const submit = async () => {
    setMsg(null); setBusy(true);
    const r = await fn('homeAddress', { portal: p.portal, address: a, postal: pc }).catch(() => null);
    setBusy(false);
    if (!r || !r.ok) { setMsg({ ok: false, text: r ? failText(r) : 'Not saved.' }); return; }
    setMsg({ ok: true, text: 'Saved.' });
    ctx.reload();
  };
  return (
    <View testID={testId}>
      <AddressField label="Home address" value={a} onChange={setA} testID="home-address"
        help={p.canada ? 'Number, street and city, for example 100 Queen Street West, Toronto' : 'Number, street, city and country, for example 12 Rizal Street, Quezon City, Philippines'}
        onParts={(x, label) => { setA(label.replace(/,\s*Canada$/i, '')); if (x.postal_code) setP(x.postal_code); }} />
      <Field label="Postal code" value={pc} onChangeText={setP} autoComplete="postal-code" textContentType="postalCode" autoCapitalize="characters" style={{ maxWidth: 192 }} testID="home-postal" />
      {msg ? (msg.ok ? <Small style={{ marginBottom: space.sm }}>{msg.text}</Small> : <Notice tone="bad">{msg.text}</Notice>) : null}
      <Button label={busy ? 'Saving' : p.button ?? 'Save my home address'} busy={busy} onPress={() => void submit()} style={small} testID="home-address-save" />
    </View>
  );
};
