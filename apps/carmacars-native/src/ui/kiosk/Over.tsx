import type { ReactNode } from 'react';
import { StyleSheet, Text, View, type TextStyle, type ViewStyle } from 'react-native';
import { Modal } from '@/ui/modal';
import { color, space, type } from '@/theme';

// The customer tablet's full-screen question (REQ-1306): Still there?, Start again?, No connection.
export const mid: { mid: ViewStyle; c: TextStyle; w: TextStyle; btns: ViewStyle } = {
  mid: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: space.lg, padding: space.xl },
  c: { textAlign: 'center' }, w: { maxWidth: 520 },
  btns: { alignSelf: 'center', width: '100%', maxWidth: 380, gap: space.md }
};
const s = StyleSheet.create({ ...mid, page: { ...mid.mid, backgroundColor: color.white } });

export function Over({ open, title, body, onTouch, children }: { open: boolean; title: string; body: string; onTouch?: () => boolean; children: ReactNode }) {
  return (
    <Modal visible={open} animationType="none" onRequestClose={() => undefined}>
      <View style={s.page} onStartShouldSetResponderCapture={onTouch} accessibilityViewIsModal>
        <Text accessibilityRole="header" style={[type.h1, s.c]}>{title}</Text><Text style={[type.lead, s.c, s.w]} accessibilityLiveRegion="polite">{body}</Text>
        <View style={s.btns}>{children}</View>
      </View>
    </Modal>
  );
}
