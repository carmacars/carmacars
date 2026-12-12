import { useContext, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { color, font, space, type } from '@/theme';
import { Icon } from '@/ui/icons';
import { Sheet } from '@/ui/book/parts';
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
  if (!links.length) return null;
  // in the app's title bar: a plus that opens the starts as a sheet from the bottom, in thumb reach
  if (compact === 'row') return null;
  if (compact === 'head') return (
    <>
      <Pressable testID="create-menu" accessibilityRole="button" accessibilityLabel="Create" accessibilityState={{ expanded: open }} onPress={() => setOpen(true)} hitSlop={6}
        style={({ pressed }) => [{ width: 40, height: 40, alignItems: 'center', justifyContent: 'center' }, pressed && { opacity: 0.6 }]}>
        <Icon name="plus" size={24} tint={color.white} />
      </Pressable>
      <Sheet open={open} onClose={() => setOpen(false)} title="Create">
        {links.map((l) => (
          <Pressable key={l.href} accessibilityRole="link" onPress={() => { setOpen(false); ctx.open(l.href); }} style={({ pressed }) => [{ minHeight: 52, justifyContent: 'center', paddingHorizontal: space.sm, borderBottomWidth: 1, borderBottomColor: color.line }, pressed && { backgroundColor: color.field }]}>
            <Text style={[type.body, { fontFamily: font.semi, color: color.ink }]}>{l.label}</Text>
          </Pressable>))}
      </Sheet>
    </>
  );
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
