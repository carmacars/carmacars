// Mirrors web/src/features/forms/AddressInput.tsx (AddressInput) and AddressFields.tsx (AddressLookup).
import { useEffect, useRef, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import * as Crypto from 'expo-crypto';
import { Field, Small } from '@/ui/kit';
import { color, radius, space, type } from '@/theme';
import { useAct } from './lib';

// Address lookup while typing, through the website's own /api/address (named actions owners.addressSuggest and addressPlace).
// From 3 characters, 350 ms after the last key, never twice for the same text, a slower answer to an older text is dropped.
// One session token covers every suggestion of one lookup and goes with the chosen place.
const MIN_CHARS = 3;
const DEBOUNCE_MS = 350;
type Item = { id: string; label: string };
export interface AddressParts { street: string; unit: string; city: string; province: string; postal_code: string; country: string }

export function AddressInput({ label, value, onChange, onParts, placeholder, testID, anywhere, error, help }: {
  label: string; value: string; onChange: (label: string) => void; onParts?: (p: AddressParts, label: string) => void; placeholder?: string; testID?: string; anywhere?: boolean; error?: string | null; help?: string;
}) {
  const act = useAct<Record<string, unknown>>();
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
    if (q.length < MIN_CHARS) { setItems([]); return; }
    const known = seen.current.get(q);
    if (known) { setItems(known); return; }
    session.current ||= Crypto.randomUUID();
    timer.current = setTimeout(() => {
      void act.fn('addressSuggest', { q, s: session.current, w: anywhere ? '1' : '' }, (r) => {
        if (latest.current !== q) return;
        const j = (r.ok ? r.data : {}) as { items?: Item[]; limited?: boolean };
        const got = j.items ?? [];
        setLimited(!!j.limited);
        seen.current.set(q, got);
        setItems(got);
      }).catch(() => { if (latest.current === q) setItems([]); });
    }, DEBOUNCE_MS);
  };
  const choose = (it: Item) => {
    const sess = session.current || '';
    onChange(it.label);
    latest.current = '';
    setItems([]); session.current = ''; seen.current.clear();
    if (onParts) {
      void act.fn('addressPlace', { id: it.id, s: sess }, (r) => {
        const place = r.ok ? (r.data as { place?: { label: string; parts: AddressParts | null } | null }).place : null;
        if (place?.parts) onParts(place.parts, place.label);
      }).catch(() => undefined);
    }
  };
  return (
    <View testID={testID ? `${testID}-field` : undefined}>
      <Field label={label} value={value} placeholder={placeholder} autoCorrect={false} autoComplete="off" error={error} help={help} testID={testID} onChangeText={(t) => { onChange(t); search(t); }} />
      {items.length > 0 ? <View accessibilityLabel="Address suggestions" testID={testID ? `${testID}-list` : undefined} style={{ borderWidth: 1, borderColor: color.line, borderRadius: radius.sm, backgroundColor: color.white, marginTop: -space.sm, marginBottom: space.md }}>
        {items.map((it) => (
          <Pressable key={it.id} accessibilityRole="button" onPress={() => choose(it)} style={{ minHeight: 44, justifyContent: 'center', paddingHorizontal: space.md, paddingVertical: space.xs }}>
            <Text style={type.body}>{it.label}</Text>
          </Pressable>))}
      </View> : null}
      {limited ? <View testID={testID ? `${testID}-limited` : undefined}><Small>Address suggestions are paused for today: type the full address.</Small></View> : null}
    </View>
  );
}

/** The web's AddressLookup: a lookup line whose chosen place fills the form's own address fields. */
export function AddressLookup({ idp, onParts, label = 'Find the address', hint = 'Start typing and choose it: the address fields fill in. Check them.' }: { idp: string; onParts: (p: AddressParts, label: string) => void; label?: string; hint?: string }) {
  const [look, setLook] = useState('');
  return <AddressInput label={label} value={look} onChange={setLook} onParts={onParts} placeholder="Start typing the street address" help={hint} testID={`${idp}-lookup`} />;
}
