import { useEffect, useRef, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import * as Crypto from 'expo-crypto';
import { useApp } from '@/app-state';
import type { Address } from '@/logic/book/form';
import { ADDRESS_LIMITED } from '@/logic/book/web';
import { color, radius, space, type } from '@/theme';
import { Field } from '@/ui/kit';

// The website's address field (features/forms/AddressInput.tsx): from 3 letters, suggestions from our own address list
// and then the maps search (book.address), one session token per lookup that goes with the chosen place. Over the daily
// cap it says to type the full address.
export function AddressField({ label, value, onChange, error, hint, testID }: { label: string; value: Address; onChange: (v: Address) => void; error?: string; hint: string; testID?: string }) {
  const { api } = useApp();
  const [items, setItems] = useState<Array<{ id: string; label: string }>>([]);
  const [limited, setLimited] = useState(false);
  const session = useRef('');
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const seq = useRef(0);
  useEffect(() => () => clearTimeout(timer.current), []);
  const typed = (text: string) => {
    onChange({ label: text, placeId: '' });
    clearTimeout(timer.current);
    const q = text.trim().replace(/\s+/g, ' ').toLowerCase();
    if (q.length < 3) { setItems([]); return; }
    session.current ||= Crypto.randomUUID();
    const n = ++seq.current;
    timer.current = setTimeout(() => {
      void api.call('book.address', { query: { q, s: session.current } }).then((r) => {
        if (n !== seq.current) return;
        setItems(r.ok ? r.data.items : []); setLimited(r.ok && r.data.limited);
      });
    }, 350);
  };
  const choose = (it: { id: string; label: string }) => {
    seq.current++;
    onChange({ label: it.label, placeId: it.id, session: session.current || undefined });
    setItems([]); session.current = '';
  };
  return (
    <View>
      <Field label={label} value={value.label} onChangeText={typed} error={error} help={hint} autoComplete="street-address" textContentType="fullStreetAddress" autoCorrect={false} testID={testID} />
      {items.length ? (
        <View accessibilityRole="list" style={{ borderWidth: 1, borderColor: color.line, borderRadius: radius.sm, marginTop: -space.sm, marginBottom: space.md, overflow: 'hidden' }}>
          {items.map((it) => (
            <Pressable key={it.id} accessibilityRole="button" onPress={() => choose(it)} style={({ pressed }) => [{ padding: space.md, minHeight: 48, backgroundColor: pressed ? color.field : color.white, borderBottomWidth: 1, borderBottomColor: color.line }]}>
              <Text style={type.body}>{it.label}</Text>
            </Pressable>))}
        </View>) : null}
      {limited ? <Text style={[type.small, { marginBottom: space.sm }]} accessibilityLiveRegion="polite">{ADDRESS_LIMITED}</Text> : null}
    </View>
  );
}
