import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { useAct, useApp } from '@/app-state';
import { space } from '@/theme';
import { Button, Field } from '@/ui/kit';
import { AddressFields, type AddressValue } from '@/ui/account/address';
import { Say } from '@/ui/account/parts';

// The renter's mobile number and home address: on Account > Profile, and on the final step of a request (REQ-1420).
export type Contact = AddressValue & { mobile: string };
export function ContactForm({ initial, onSaved }: { initial: Contact; onSaved: () => void }) {
  const { api } = useApp();
  const a = useAct();
  const [v, setV] = useState<Contact>(initial);
  const [ok, setOk] = useState(false);
  useEffect(() => setV(initial), [JSON.stringify(initial)]); // eslint-disable-line react-hooks/exhaustive-deps
  const save = async () => {
    setOk(false);
    const r = await a.act('save', () => api.call('account.profileAct', { body: { action: 'details', p: v } }));
    if (r.ok) { setOk(true); onSaved(); }
  };
  const fe = a.fieldErrors;
  return (
    <View>
      <Field label="Mobile" keyboardType="phone-pad" autoComplete="tel" value={v.mobile} onChangeText={(t) => setV({ ...v, mobile: t })} error={fe.mobile} testID="pt-p-mobile" />
      <AddressFields idp="pt-p" value={v} onChange={(patch) => setV((x) => ({ ...x, ...patch }))} streetLabel="Home address" lookupLabel="Find your home address" errors={fe} />
      {a.error && !Object.keys(fe).length ? <View style={{ marginBottom: space.sm }}><Say tone="bad">{a.error}</Say></View> : null}
      {ok ? <View style={{ marginBottom: space.sm }}><Say tone="ok">Saved.</Say></View> : null}
      <Button label={a.busy ? 'Saving' : 'Save'} busy={!!a.busy} onPress={() => void save()} testID="pt-p-save" />
    </View>
  );
}
