import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useApp } from '@/app-state';
import { color, font, space, type } from '@/theme';
import { Messenger } from '@/ui/clients/msg/Messenger';
import { usePoll } from '@/ui/clients/ops/_kit';
import { registerClient } from '../../../registry';
import { useScreen } from '../../../render';

// REQ-982: the Messages page of every portal (web/src/features/messenger/Messenger.tsx) and the top bar's Messages
// button with its unread number (MessagesButton.tsx), drawn natively.
registerClient('features/messenger/Messenger.tsx#Messenger', ({ p }) => {
  const ctx = useScreen();
  return <Messenger p={p as never} ctx={{ open: ctx.open, reload: ctx.reload, path: ctx.path }} />;
});

function MessagesButton({ href }: { href: string }) {
  const { api } = useApp();
  const ctx = useScreen();
  const [n, setN] = useState(0);
  const read = () => void api.call('msg.read', { body: { side: 'staff', what: 'unread' } } as never).then((r) => { if (r.ok) setN(Number((r.data as { n?: number }).n) || 0); });
  usePoll(read, 30_000);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(read, []);
  return (
    <Pressable testID="top-messages" accessibilityRole="link" accessibilityLabel={n > 0 ? `Messages, ${n} unread` : 'Messages'} onPress={() => ctx.open(href)} style={({ pressed }) => [s.cell, pressed && { backgroundColor: color.field }]}>
      <Text style={type.label}>Messages</Text>
      {n > 0 ? <View style={s.n}><Text style={s.nt}>{n > 99 ? '99+' : n}</Text></View> : null}
    </Pressable>
  );
}
registerClient('features/messenger/MessagesButton.tsx#MessagesButton', ({ p }) => <MessagesButton href={String(p.href ?? '/staff/messages')} />);

const s = StyleSheet.create({
  cell: { minHeight: 44, paddingHorizontal: space.md, borderRadius: 12, borderWidth: 1, borderColor: 'transparent', alignItems: 'center', justifyContent: 'center' },
  n: { position: 'absolute', top: 0, right: 0, minWidth: 18, height: 18, borderRadius: 9, backgroundColor: color.red, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 4 },
  nt: { color: color.white, fontFamily: font.semi, fontSize: 11 }
});
