import { useState, type ReactNode } from 'react';
import { Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { KeyboardAvoidingView } from '@/ui/keyboard';
import { Modal } from '@/ui/modal';
import { SafeAreaView } from '@/ui/safe';
import { usePortalAct, type ActResult } from '@/api/portal';
import { color, font, radius, space, TOUCH, type } from '@/theme';
import { Appear, Button, CHIP, Notice, Small, useReducedMotion } from '@/ui/kit';
import { RowPlace } from '@/ui/screen/place';
import { LongPick, MANY } from '../money/parts';
import { Pop } from '@/ui/moves';

// The parts the To do pop-ups share (REQ-842): the web <dialog> as a bottom sheet, the radio, the select as chips,
// the folding <details>, the hint beside a greyed-out button, and one server call with its busy state.

/** The prompt fields the pop-ups read (web features/admin/todo/types.ts Prompt). */
export interface Terms { revenue_share_bps: string | number | null; insurance_fee_cents: string | number | null; tracker_fee_cents: string | number | null; install_fee_cents: string | number | null; first_last_cents: string | number | null }
export interface Prompt {
  key: string; title: string; vehicle_id?: string; owner?: string; owner_id?: string | null;
  cars?: Array<{ vehicle_id: string; name: string; plate?: string | null; voided_cents?: number | null; signed?: boolean; terms?: Terms }>;
  drafts?: Array<{ invoice_id: string; invoice_number: string; total_cents: number }>; grid?: Terms;
  candidates?: string[]; transmission?: string | null; seats?: number | null; seats_default?: boolean;
}

/** Today in Toronto, "2026-12-07" (the web's en-CA date). */
export const today = () => new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Toronto', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
/** The web's money(c, { cents: true }): always two decimals, "$1,234.00". */
export const cents2 = (c: number | null | undefined) => (c === null || c === undefined ? '' : `${c < 0 ? '−$' : '$'}${Math.abs(c / 100).toLocaleString('en-CA', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`);

/** One server call at a time, with its busy state. */
export function useCall() {
  const act = usePortalAct();
  const [pending, setPending] = useState(false);
  const run = async <T,>(fn: (a: typeof act) => Promise<ActResult<T>>): Promise<ActResult<T>> => {
    setPending(true);
    try { return await fn(act); } catch { return { ok: false, code: 'network', message: 'No connection. Try again.' }; } finally { setPending(false); }
  };
  return { pending, run };
}

/** The web's <dialog>: a sheet from the bottom with its title and Close. Content mounts only while it is open. */
export function Sheet({ open, onClose, title, children, testID }: { open: boolean; onClose: () => void; title: string; children: ReactNode; testID?: string }) {
  const reduce = useReducedMotion();
  return (
    <Modal visible={open} transparent animationType={reduce ? 'none' : 'slide'} onRequestClose={onClose} statusBarTranslucent>
      <View style={s.back}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityRole="button" accessibilityLabel="Close" />
        <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={s.wrap}>
          <SafeAreaView edges={['bottom']} style={s.sheet} testID={testID}>
            <View style={s.head}>
              <Text accessibilityRole="header" style={[type.h3, { flex: 1, flexShrink: 1 }]}>{title}</Text>
              <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel="Close" hitSlop={8} style={s.close}>
                <Text style={[type.label, { color: color.muted }]}>Close</Text>
              </Pressable>
            </View>
            <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: space.lg, paddingTop: space.sm }}>
              {open ? <RowPlace.Provider value={null}><Appear>{children}</Appear></RowPlace.Provider> : null}
            </ScrollView>
          </SafeAreaView>
        </KeyboardAvoidingView>
      </View>
    </Modal>
  );
}

/** The web's btn variants on the kit's pill: primary is red, ghost is the outlined one, quiet has no border. */
export const kitVariant = (v: 'primary' | 'ghost' | 'quiet' | undefined) => (v === 'primary' ? 'primary' : v === 'quiet' ? 'ghost' : 'outline') as 'primary' | 'outline' | 'ghost';

/** The hint beside a greyed-out button (web WhyDisabled). */
export const Why = ({ why }: { why: string | null | false | undefined }) => (why ? <Small style={{ marginTop: -space.xs, marginBottom: space.sm }}>{why}</Small> : null);

/** The server's sentence, as the web's alert (ok or error). */
export const Msg = ({ msg, testID }: { msg: { ok: boolean; text: string } | null; testID?: string }) => (msg ? <View testID={testID}><Notice tone={msg.ok ? 'ok' : 'bad'}>{msg.text}</Notice></View> : null);

/** A group's small heading (pt-kicker, legend). */
export const Kicker = ({ children }: { children: ReactNode }) => <Text style={[type.label, { color: color.muted, textTransform: 'uppercase', letterSpacing: 0.6, marginTop: space.sm, marginBottom: space.xs }]}>{children}</Text>;

export function Radio({ label, on, onPress, testID }: { label: string; on: boolean; onPress: () => void; testID?: string }) {
  return (
    <Pressable testID={testID} onPress={onPress} accessibilityRole="radio" accessibilityState={{ checked: on }} accessibilityLabel={label} style={s.radio}>
      <View style={[s.dot, on && { borderColor: color.red }]}>{on ? <Pop style={s.dotIn} /> : null}</View>
      <Text style={[type.body, { flex: 1, flexShrink: 1 }]}>{label}</Text>
    </Pressable>
  );
}

/** A choice with its count, as the web's ui-chip with a number; greyed out when off. */
export function CountChip({ label, n, on, disabled, onPress, testID }: { label: string; n?: number; on: boolean; disabled?: boolean; onPress: () => void; testID?: string }) {
  return (
    <Pressable testID={testID} onPress={onPress} disabled={disabled} accessibilityRole="button" accessibilityState={{ selected: on, disabled: !!disabled }}
      accessibilityLabel={n === undefined ? label : `${label} ${n}`} style={[s.chip, on && { backgroundColor: color.black, borderColor: color.black }, disabled && { opacity: 0.5 }]}>
      <Text style={[type.label, { color: on ? color.white : color.ink }]}>{label}{n === undefined ? '' : ' '}{n === undefined ? null : <Text style={{ fontFamily: font.displayHeavy }}>{n}</Text>}</Text>
    </Pressable>
  );
}

/** The web's <select>: its label, then one chip per option. */
export function Pick<V extends string | number>({ label, value, options, onChange, error, testID }: { label: string; value: V; options: ReadonlyArray<readonly [V, string]>; onChange: (v: V) => void; error?: string | null; testID?: string }) {
  if (options.length > MANY) return <LongPick label={label} value={value} options={options} onChange={onChange} error={error} testID={testID} />;
  return (
    <View style={{ marginBottom: space.md }} accessibilityRole="radiogroup" accessibilityLabel={label}>
      <Text style={[type.label, { marginBottom: space.xs }]}>{label}</Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
        {options.map(([v, l]) => <CountChip key={String(v)} label={l} on={value === v} onPress={() => onChange(v)} testID={testID ? `${testID}-${v}` : undefined} />)}
      </View>
      {error ? <Small style={{ color: color.red, marginTop: space.xs }}>{error}</Small> : null}
    </View>
  );
}

/** The web's <details>: a line that opens what is under it. */
export function Fold({ summary, open, onToggle, children, testID }: { summary: string; open: boolean; onToggle: () => void; children?: ReactNode; testID?: string }) {
  return (
    <View style={{ marginBottom: space.sm }}>
      <Pressable testID={testID} onPress={onToggle} accessibilityRole="button" accessibilityState={{ expanded: open }} accessibilityLabel={summary} style={s.fold}>
        <Text style={[type.small, { color: color.ink, flex: 1, flexShrink: 1 }]}>{open ? '▾ ' : '▸ '}{summary}</Text>
      </Pressable>
      {open ? <Appear>{children}</Appear> : null}
    </View>
  );
}

/** A row of buttons that wraps on a narrow phone. */
export const Buttons = ({ children }: { children: ReactNode }) => <View style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: space.sm, alignItems: 'flex-start' }}>{children}</View>;
export { Button };

const s = StyleSheet.create({
  back: { flex: 1, backgroundColor: color.scrim, justifyContent: 'flex-end' },
  wrap: { maxHeight: '92%' },
  sheet: { backgroundColor: color.white, borderTopLeftRadius: radius.lg, borderTopRightRadius: radius.lg, overflow: 'hidden' },
  head: { flexDirection: 'row', alignItems: 'flex-start', gap: space.md, paddingHorizontal: space.lg, paddingTop: space.lg, paddingBottom: space.sm },
  close: { minHeight: TOUCH, minWidth: TOUCH, alignItems: 'center', justifyContent: 'center' },
  radio: { flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: TOUCH },
  dot: { width: 24, height: 24, borderRadius: 12, borderWidth: 2, borderColor: color.muted, alignItems: 'center', justifyContent: 'center' },
  dotIn: { width: 12, height: 12, borderRadius: 6, backgroundColor: color.red },
  chip: CHIP,
  fold: { minHeight: TOUCH, justifyContent: 'center' }
});
