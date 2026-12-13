import { useRef, useState } from 'react';
import { Pressable, Share, Text, TextInput, View } from 'react-native';
import { usePortalAct, type ActResult } from '@/api/portal';
import { color, radius, space, TOUCH, type } from '@/theme';
import { Button, Field, Small } from '@/ui/kit';

// Parts the staff member's own pages share (profile, welcome, sign): the named server calls of this area
// (web/src/server/mobile/portal/fns-sself.ts), the address lookup and the copy box.

/** One of this area's named server calls: the website's own action, run as the signed-in person. */
export function useFn() {
  const act = usePortalAct();
  return <T = unknown>(name: string, p: Record<string, unknown> = {}) => act<T>('fn', `sself.${name}`, p);
}
/** The message of a failed answer, as the server wrote it. */
export const failText = (r: ActResult<unknown> | { ok: boolean; message?: string }, fallback = 'Not saved.') => ('message' in r && r.message) || fallback;

/** A small button that keeps its width to its words, still 48 high. */
export const small = { alignSelf: 'flex-start' as const, minHeight: TOUCH, marginBottom: 0 };

const token = () => Array.from({ length: 24 }, () => 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789'[Math.floor(Math.random() * 62)]).join('');
type Item = { id: string; label: string };
export type AddressParts = { street?: string; unit?: string; city?: string; province?: string; postal_code?: string; country?: string };

/** The site's address lookup (features/forms/AddressInput, "anywhere"): suggestions from 3 characters, a choice fills the
 *  parts (a Canadian suggestion gives the postal code); any other address is typed. */
export function AddressField({ label, value, onChange, onParts, help, testID }: { label: string; value: string; onChange: (v: string) => void;
  onParts?: (parts: AddressParts, label: string) => void; help?: string; testID?: string }) {
  const fn = useFn();
  const [items, setItems] = useState<Item[]>([]);
  const [limited, setLimited] = useState(false);
  const session = useRef('');
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const seq = useRef(0);
  const search = (q: string) => {
    if (timer.current) clearTimeout(timer.current);
    if (q.trim().length < 3) { setItems([]); return; }
    if (!session.current) session.current = token();
    const n = ++seq.current;
    timer.current = setTimeout(() => {
      void fn<{ items?: Item[]; limited?: boolean }>('address', { q, s: session.current }).then((r) => {
        if (n !== seq.current) return;
        const j = r as unknown as { items?: Item[]; limited?: boolean };
        setItems(j.items ?? []); setLimited(!!j.limited);
      }).catch(() => setItems([]));
    }, 250);
  };
  const choose = (it: Item) => {
    const s = session.current;
    onChange(it.label); setItems([]); session.current = ''; seq.current++;
    if (onParts) void fn('addressPlace', { id: it.id, s }).then((r) => {
      const p = r as unknown as { label?: string; parts?: AddressParts | null } | null;
      if (p?.parts) onParts(p.parts, p.label ?? it.label);
    }).catch(() => undefined);
  };
  return (
    <View>
      <Field label={label} value={value} onChangeText={(t) => { onChange(t); search(t); }} help={items.length ? undefined : help} autoComplete="street-address" textContentType="fullStreetAddress" testID={testID} />
      {items.length ? (
        <View accessibilityLabel="Address suggestions" style={{ marginTop: -space.sm, marginBottom: space.md, borderWidth: 1, borderColor: color.line, borderRadius: radius.sm, overflow: 'hidden' }}>
          {items.map((it) => (
            <Pressable key={it.id} accessibilityRole="button" accessibilityLabel={it.label} onPress={() => choose(it)}
              style={({ pressed }) => ({ minHeight: TOUCH, justifyContent: 'center', paddingHorizontal: space.md, paddingVertical: space.sm, backgroundColor: pressed ? color.field : color.white, borderBottomWidth: 1, borderBottomColor: color.line })}>
              <Text style={type.body}>{it.label}</Text>
            </Pressable>))}
        </View>) : null}
      {limited ? <Small style={{ marginTop: -space.sm, marginBottom: space.md }}>Address suggestions are paused for today: type the full address.</Small> : null}
    </View>
  );
}

/** A text to paste elsewhere (features/ads/CopyText): shown whole with its length, and Copy. The phone's share sheet
 *  holds Copy (the app has no clipboard module). */
export function CopyText({ label, value, testID }: { label: string; value: string; testID?: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <View style={{ marginBottom: space.md }}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: space.sm, marginBottom: space.xs }}>
        <Text style={[type.label, { flexShrink: 1 }]}>{label}</Text>
        <Text accessibilityLiveRegion="polite" style={type.small}>{`${value.length} characters`}</Text>
      </View>
      <TextInput accessibilityLabel={label} value={value} editable={false} selectTextOnFocus testID={testID}
        style={[type.body, { minHeight: TOUCH, borderRadius: radius.sm, borderWidth: 1.5, borderColor: color.line, backgroundColor: color.field, paddingHorizontal: space.md, color: color.ink }]} />
      <Button label={copied ? 'Copied' : `Copy ${label.toLowerCase()}`} variant="outline" style={[small, { marginTop: space.xs }]} testID={testID ? `${testID}-copy` : undefined}
        onPress={() => { void Share.share({ message: value }).then((r) => { if (r.action === Share.sharedAction) { setCopied(true); setTimeout(() => setCopied(false), 1500); } }).catch(() => undefined); }} />
    </View>
  );
}
