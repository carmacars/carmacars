import { useEffect, useRef, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import * as Crypto from 'expo-crypto';
import { useApp } from '@/app-state';
import { color, radius, space, type } from '@/theme';
import { Field, Small } from '@/ui/kit';

// The site's address lookup (web features/forms/AddressFields.tsx and AddressInput.tsx): type 3 letters, choose a
// suggestion, and the street, unit, city, province, postal code and country fill in; each line stays editable.
export type AddressValue = { address_line1: string; address_line2: string; city: string; province: string; postal_code: string; country: string };
type Item = { id: string; label: string };

export function AddressFields({ value, onChange, errors = {}, streetLabel = 'Street address', lookupLabel = 'Find the address', idp = 'addr' }: {
  value: AddressValue; onChange: (patch: Partial<AddressValue>) => void; errors?: Record<string, string | undefined>; streetLabel?: string; lookupLabel?: string; idp?: string;
}) {
  const { api } = useApp();
  const [q, setQ] = useState('');
  const [items, setItems] = useState<Item[]>([]);
  const [limited, setLimited] = useState(false);
  const session = useRef('');
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const seen = useRef(new Map<string, Item[]>());
  useEffect(() => () => clearTimeout(timer.current), []);

  const search = (raw: string) => {
    setQ(raw);
    clearTimeout(timer.current);
    const k = raw.trim().replace(/\s+/g, ' ').toLowerCase();
    if (k.length < 3) { setItems([]); return; }
    const known = seen.current.get(k);
    if (known) { setItems(known); return; }
    session.current ||= Crypto.randomUUID();
    timer.current = setTimeout(async () => {
      const r = await api.call('account.address', { query: { q: k, s: session.current } });
      if (!r.ok) { setItems([]); return; }
      setLimited(!!r.data.limited);
      seen.current.set(k, r.data.items);
      setItems(r.data.items);
    }, 350);
  };
  const choose = async (it: Item) => {
    const s = session.current;
    setQ(it.label); setItems([]); session.current = ''; seen.current.clear();
    const r = await api.call('account.addressPlace', { query: { id: it.id, s } });
    const p = r.ok ? r.data.place?.parts : null;
    if (!p) return;
    const patch: Partial<AddressValue> = {};
    if (p.street) patch.address_line1 = p.street;
    if (p.unit) patch.address_line2 = p.unit;
    if (p.city) patch.city = p.city;
    if (p.province) patch.province = p.province;
    if (p.postal_code) patch.postal_code = p.postal_code;
    if (p.country) patch.country = p.country;
    onChange(patch);
  };
  const line = (k: keyof AddressValue, label: string, auto: 'address-line1' | 'address-line2' | 'postal-code' | 'country' | 'off', opt = false) => (
    <Field label={opt ? `${label} (optional)` : label} value={k === 'country' && value[k] === 'CA' ? 'Canada' : value[k] ?? ''} onChangeText={(t) => onChange({ [k]: t })} error={errors[k]} autoComplete={auto} testID={`${idp}-${k}`}
      autoCapitalize={k === 'postal_code' || k === 'province' ? 'characters' : 'words'} />
  );
  return (
    <View testID={`${idp}-address`}>
      <Field label={lookupLabel} value={q} onChangeText={search} placeholder="Start typing your address" autoComplete="off" autoCorrect={false} testID={`${idp}-lookup`}
        /* typed in full and not chosen from the list: it is the street, not lost words */
        onBlur={() => { if (!value.address_line1 && /\d+\s+\S{2,}/.test(q)) onChange({ address_line1: q.trim() }); }}
        help="Start typing and choose it: the lines below fill in. Check them, or type them yourself." />
      {items.length > 0 ? (
        <View accessibilityLabel="Address suggestions" style={{ borderWidth: 1, borderColor: color.line, borderRadius: radius.md, marginTop: -space.sm, marginBottom: space.md, overflow: 'hidden' }}>
          {items.map((it, i) => (
            <Pressable key={it.id} accessibilityRole="button" onPress={() => void choose(it)} style={({ pressed }) => ({ padding: space.md, minHeight: 48, backgroundColor: pressed ? color.field : color.white, borderTopWidth: i ? 1 : 0, borderTopColor: color.line })}>
              <Text style={type.body}>{it.label}</Text>
            </Pressable>))}
        </View>) : null}
      {limited ? <Small style={{ marginBottom: space.sm }}>Address suggestions are paused for today: type the full address.</Small> : null}
      {line('address_line1', streetLabel, 'address-line1')}
      {line('address_line2', 'Apartment or unit', 'address-line2', true)}
      {line('city', 'City', 'off')}
      {line('province', 'Province or state', 'off')}
      {line('postal_code', 'Postal code', 'postal-code')}
      {line('country', 'Country', 'country')}
    </View>
  );
}
