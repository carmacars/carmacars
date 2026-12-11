// Mirrors web/src/features/forms/AddressInput.tsx: an address field with suggestions while typing (from 3 characters, 350 ms
// after the last key, never twice for the same text, a slower answer to older text dropped; one session token per lookup).
// The suggestions come from the website's /api/address through the named step fleet.addressSuggest.
import { useEffect, useRef, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import * as Crypto from 'expo-crypto';
import { useAct } from './act';
import { color, radius, space, type } from '@/theme';
import { Field } from '@/ui/kit';
import { Small } from './parts';

export interface AddressValue { label: string; placeId: string; session?: string }
type Item = { id: string; label: string };

export function AddressLookup({ label, value, onChange, testID, help }: { label: string; value: AddressValue; onChange: (v: AddressValue) => void; testID?: string; help?: string }) {
  const act = useAct();
  const [items, setItems] = useState<Item[]>([]);
  const [limited, setLimited] = useState(false);
  const session = useRef('');
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const latest = useRef('');
  const seen = useRef(new Map<string, Item[]>());
  useEffect(() => () => clearTimeout(timer.current), []);
  const search = (raw: string) => {
    clearTimeout(timer.current);
    const q = raw.trim().replace(/\s+/g, ' ').toLowerCase();
    latest.current = q;
    if (q.length < 3) { setItems([]); return; }
    const known = seen.current.get(q);
    if (known) { setItems(known); return; }
    session.current ||= Crypto.randomUUID();
    const s = session.current;
    timer.current = setTimeout(() => {
      void act<{ data: { items?: Item[]; limited?: boolean } }>('fn', 'fleet.addressSuggest', { q, session: s }).then((r) => {
        if (latest.current !== q) return;
        if (!r.ok) { setItems([]); return; }
        const got = r.data.data.items ?? [];
        setLimited(!!r.data.data.limited);
        seen.current.set(q, got);
        setItems(got);
      }).catch(() => { if (latest.current === q) setItems([]); });
    }, 350);
  };
  const choose = (it: Item) => {
    const sess = session.current || undefined;
    onChange({ label: it.label, placeId: it.id, session: sess });
    setItems([]); session.current = ''; seen.current.clear(); latest.current = '';
  };
  return (
    <View>
      <Field label={label} testID={testID} autoCorrect={false} value={value.label} help={help} onChangeText={(v) => { onChange({ label: v, placeId: '' }); search(v); }} />
      {items.length > 0 ? (
        <View accessibilityLabel="Address suggestions" style={{ marginBottom: space.md, borderWidth: 1.5, borderColor: color.line, borderRadius: radius.sm, backgroundColor: color.field }}>
          {items.map((it) => (
            <Pressable key={it.id} accessibilityRole="button" accessibilityLabel={it.label} onPress={() => choose(it)} style={{ minHeight: 44, justifyContent: 'center', paddingHorizontal: space.md, paddingVertical: space.sm }}>
              <Text style={type.body}>{it.label}</Text>
            </Pressable>))}
        </View>) : null}
      {limited ? <Small testID={testID ? `${testID}-limited` : undefined}>Address suggestions are paused for today: type the full address.</Small> : null}
    </View>
  );
}
