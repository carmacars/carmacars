import { useState, type ReactNode } from 'react';
import { Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { KeyboardAvoidingView } from '@/ui/keyboard';
import { Modal } from '@/ui/modal';
import { usePortalAct, type ActResult } from '@/api/portal';
import { RowPlace } from '@/ui/screen/place';
import { color, radius, space, type } from '@/theme';
import { Appear, Button, Chip, Field, Notice, Small, Wrap } from '@/ui/kit';

// The parts every lead counterpart shares: the website's leadAct and its other lead calls, the message line, a choice list
// (the web's select), a bottom sheet (the web's pop-ups) and the reason box (the web's window.prompt).

export type Msg = { ok: boolean; text: string } | null;

/** leadAct(action, p), leadContextRead(lead), meetingAct(action, p) and the /api/staff/phone POST, as the website calls them. */
export function useLeads() {
  const act = usePortalAct();
  return {
    lead: <T = Record<string, unknown>>(action: string, p: Record<string, unknown>) => act<T>('fn', 'leads.act', { action, p }),
    context: <T = Record<string, unknown>>(lead: string) => act<T>('fn', 'leads.context', { lead }),
    meeting: <T = Record<string, unknown>>(action: string, p: Record<string, unknown>) => act<T>('fn', 'leads.meeting', { action, p }),
    phone: <T = Record<string, unknown>>(action: string, p: Record<string, unknown>) => act<T>('fn', 'leads.phone', { action, ...p })
  };
}
export const said = (r: ActResult<unknown>, ok: string): Msg => (r.ok ? { ok: true, text: ok } : { ok: false, text: r.message });

/** The status or error line under a set of buttons. */
export function MsgLine({ msg }: { msg: Msg }) {
  if (!msg) return null;
  return <Appear><Notice tone={msg.ok ? 'ok' : 'bad'}>{msg.text}</Notice></Appear>;
}

/** The web's hint beside a greyed-out button (WhyDisabled). */
export const Why = ({ why }: { why: string | null | false | undefined }) => (why ? <Small style={{ marginBottom: space.sm }}>{why}</Small> : null);

/** A select as chips: one is chosen. */
export function Choice({ label, options, value, onChange, testID }: { label: string; options: Array<[string, string]>; value: string; onChange: (v: string) => void; testID?: string }) {
  return (
    <View style={{ marginBottom: space.md }} testID={testID}>
      <Text style={[type.label, { marginBottom: space.xs }]}>{label}</Text>
      <Wrap>{options.map(([v, l]) => <Chip key={v} label={l} on={value === v} onPress={() => onChange(v)} />)}</Wrap>
    </View>
  );
}

/** A bottom sheet with a title and a Close. */
export function Sheet({ title, open, onClose, children, testID }: { title: string; open: boolean; onClose: () => void; children: ReactNode; testID?: string }) {
  return (
    <Modal visible={open} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={s.back} onPress={onClose} accessibilityRole="button" accessibilityLabel="Close" />
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <View style={s.sheet} testID={testID}>
          <Text accessibilityRole="header" style={[type.h3, { marginBottom: space.md }]}>{title}</Text>
          <ScrollView keyboardShouldPersistTaps="handled" style={{ maxHeight: 520 }}><RowPlace.Provider value={null}>{children}</RowPlace.Provider></ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

/** The web's window.prompt: a question, a box and OK; onAnswer gets the text (Cancel gets nothing). */
export function Ask({ open, question, onAnswer, onCancel }: { open: boolean; question: string; onAnswer: (v: string) => void; onCancel: () => void }) {
  const [v, setV] = useState('');
  return (
    <Sheet title={question} open={open} onClose={() => { setV(''); onCancel(); }}>
      <Field label={question} value={v} onChangeText={setV} multiline maxLength={300} autoFocus />
      <Button label="OK" onPress={() => { const x = v; setV(''); onAnswer(x); }} />
      <Button label="Cancel" variant="ghost" onPress={() => { setV(''); onCancel(); }} />
    </Sheet>
  );
}

const s = StyleSheet.create({
  back: { flex: 1, backgroundColor: color.scrim },
  sheet: { backgroundColor: color.white, borderTopLeftRadius: radius.lg, borderTopRightRadius: radius.lg, padding: space.lg, paddingBottom: space.xxl }
});
