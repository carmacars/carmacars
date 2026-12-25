import { useContext, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { color, space, type } from '@/theme';
import { lookOf } from '@/logic/bar-look';
import { useBarAct, type BarItem } from '@/ui/head';
import { HeadCompact } from '@/ui/clients/sframe/parts';
import { registerClient } from '../../../registry';
import { useScreen } from '../../../render';

// REQ-984: the top bar's Create button (web/src/features/top-bar/CreateMenu.tsx): a tap shows the common starts of the
// role (Send an offer, an invoice, Record a payment, Add a rental, New message), each opening its page.
type L = { href: string; label: string };
registerClient('features/top-bar/CreateMenu.tsx#CreateMenu', ({ p }) => {
  const ctx = useScreen();
  const [open, setOpen] = useState(false);
  const compact = useContext(HeadCompact);
  const links = (p.links ?? []) as L[];
  // in the app: a plus in the screen's bar that opens the starts as a menu
  useBarAct('create', compact === 'quiet' && links.length ? { label: 'Create', items: links.map((l) => ({ label: l.label, ...lookOf(l.label), onPress: () => ctx.open(l.href) }) as BarItem) } : null);
  if (!links.length || compact) return null;
  return (
    <View testID="create-menu">
      <Pressable accessibilityRole="button" accessibilityState={{ expanded: open }} onPress={() => setOpen(!open)} style={{ minHeight: 44, paddingHorizontal: space.md, justifyContent: 'center' }}>
        <Text style={type.label}>+ Create</Text>
      </Pressable>
      {open ? <View style={{ gap: 4, paddingVertical: space.xs }}>{links.map((l) => (
        <Pressable key={l.href} accessibilityRole="link" onPress={() => { setOpen(false); ctx.open(l.href); }} style={({ pressed }) => [{ minHeight: 44, justifyContent: 'center', paddingHorizontal: space.md, borderRadius: 10 }, pressed && { backgroundColor: color.field }]}>
          <Text style={type.body}>{l.label}</Text>
        </Pressable>))}</View> : null}
    </View>
  );
});
