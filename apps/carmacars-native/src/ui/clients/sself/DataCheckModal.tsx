import { useEffect, useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { Modal } from '@/ui/modal';
import { SafeAreaView } from 'react-native-safe-area-context';
import type { ClientComp } from '../types';
import { color, space, type } from '@/theme';
import { Appear, Button, Card, Check, Field, Notice, Wrap } from '@/ui/kit';
import { WhenField } from '@/ui/inputs';
import { AddressField, small, useFn } from './parts';

// features/data-checks/DataCheckModal (r48, 3197): on sign-in and every portal page, a sheet that names exactly what looks
// wrong on the person's own record, with the input to fix it there. Saving checks again and closes it when nothing is
// left. A blocking issue keeps it open; a warning closes with Remind me later, and some take "It's correct" with the
// reason. order, closable and inputsOf are features/data-checks/model.ts, copied (that file is not shared yet).
type DataIssue = {
  key: string; audience: 'staff' | 'owner' | 'renter'; severity: 'blocking' | 'warning'; label: string; message: string; allow_confirm: boolean;
  fix: { kind?: 'agreement' | 'address' | 'licence' | 'phone' | 'whatsapp_tag' | 'link'; fields?: string[]; address?: string; postal?: string; value?: string | null; tag?: string; href?: string; label?: string };
};
const order = (issues: DataIssue[]) => [...issues].sort((a, b) => (a.severity === b.severity ? 0 : a.severity === 'blocking' ? -1 : 1));
const closable = (issues: DataIssue[]) => issues.every((i) => i.severity !== 'blocking');
type Input = { name: string; label: string; type: 'text' | 'address' | 'date' | 'tel' | 'check'; value?: string };
function inputsOf(i: DataIssue): Input[] {
  const k = i.fix.kind;
  if (k === 'agreement') return [
    ...(i.fix.fields?.includes('licence') ? [{ name: 'licence_number', label: 'Driver\'s licence number', type: 'text' as const }, { name: 'licence_expiry', label: 'Licence expiry date', type: 'date' as const }] : []),
    ...(i.fix.fields?.includes('address') ? [{ name: 'home_address', label: 'Home address (number, street, city, province)', type: 'address' as const }, { name: 'home_postal_code', label: 'Postal code', type: 'text' as const }] : [])];
  if (k === 'address') return [{ name: 'home_address', label: 'Home address', type: 'address', value: i.fix.address ?? '' }, { name: 'home_postal_code', label: 'Postal code', type: 'text', value: i.fix.postal ?? '' }];
  if (k === 'licence') return [{ name: 'licence_number', label: 'Driver\'s licence number (if it changed)', type: 'text' }, { name: 'licence_expiry', label: 'Licence expiry date', type: 'date' }];
  if (k === 'phone') return [{ name: 'phone', label: 'Mobile number', type: 'tel', value: i.fix.value ?? '' }];
  if (k === 'whatsapp_tag') return [{ name: 'tag_set', label: `I set my member tag "${i.fix.tag ?? ''}" in each group`, type: 'check' }];
  return [];
}
type Out = { ok: true; open: DataIssue[]; agreement?: string } | { ok: false; message: string };
type Ctx = Parameters<ClientComp>[0]['ctx'];

export const DataCheckModal: ClientComp<{ issues: DataIssue[]; inline?: boolean }> = ({ p, ctx }) => {
  const fn = useFn();
  const [issues, setIssues] = useState(() => order(p.issues ?? []));
  const [hidden, setHidden] = useState(false);
  // new issues from the server (after a reload) replace the list
  useEffect(() => { setIssues(order(p.issues ?? [])); }, [p.issues]);
  if (!issues.length) return null;
  const canClose = closable(issues);
  const body = (
    <View testID="data-check">
      <Text accessibilityRole="header" style={[type.h3, { marginBottom: space.md }]}>{issues.length === 1 ? 'One thing to check on your record' : `${issues.length} things to check on your record`}</Text>
      {issues.map((i) => <IssueForm key={i.key} i={i} ctx={ctx} done={(open) => { setIssues(order(open)); ctx.reload(); }} />)}
      {canClose && !p.inline ? <Button label="Remind me later" variant="outline" style={small} testID="data-check-later"
        onPress={() => { void Promise.all(issues.map((i) => fn('dataAnswer', { key: i.key, action: 'dismiss' }).catch(() => null))); setHidden(true); }} /> : null}
    </View>
  );
  if (p.inline) return <Card>{body}</Card>;
  return (
    <Modal visible={!hidden} animationType="slide" presentationStyle="pageSheet" onRequestClose={() => { if (canClose) setHidden(true); }}>
      <SafeAreaView style={{ flex: 1, backgroundColor: color.white }} accessibilityViewIsModal>
        <ScrollView contentContainerStyle={{ padding: space.lg, paddingBottom: space.xxl }} keyboardShouldPersistTaps="handled">
          <Appear>{body}</Appear>
        </ScrollView>
      </SafeAreaView>
    </Modal>
  );
};

function IssueForm({ i, ctx, done }: { i: DataIssue; ctx: Ctx; done: (open: DataIssue[]) => void }) {
  const fn = useFn();
  const inputs = inputsOf(i);
  const [v, setV] = useState<Record<string, string | boolean>>(() => Object.fromEntries(inputs.map((x) => [x.name, x.type === 'check' ? false : x.value ?? ''])));
  const [why, setWhy] = useState('');
  const [mode, setMode] = useState<'fix' | 'confirm'>('fix');
  const [err, setErr] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setErr(null); setBusy(true);
    const r = (await (mode === 'confirm' ? fn('dataAnswer', { key: i.key, action: 'confirm', reason: why })
      : fn('dataFix', { kind: i.fix.kind ?? '', audience: i.audience, values: v })).catch(() => null)) as unknown as Out | null;
    setBusy(false);
    if (!r) { setErr('Something went wrong. Try again.'); return; }
    if (!r.ok) { setErr(r.message); return; }
    if (r.agreement === 'sent') setNote('Your agreement is ready: open Documents to sign.');
    done(r.open);
  };
  return (
    <View testID={`data-check-${i.key}`} style={{ marginBottom: space.lg }}>
      <Notice tone={i.severity === 'blocking' ? 'bad' : 'warn'}>{i.message}</Notice>
      {i.fix.kind === 'link' ? <Button label={i.fix.label ?? 'Fix it'} style={small} onPress={() => ctx.open(i.fix.href ?? '/')} /> : <>
        {i.allow_confirm ? <Wrap style={{ marginBottom: space.md }}>
          <Button label="Fix it" variant={mode === 'fix' ? 'primary' : 'ghost'} style={small} onPress={() => setMode('fix')} />
          <Button label="It's correct" variant={mode === 'confirm' ? 'primary' : 'ghost'} style={small} onPress={() => setMode('confirm')} testID={`data-check-correct-${i.key}`} />
        </Wrap> : null}
        {mode === 'confirm'
          ? <Field label="Why it is correct" value={why} onChangeText={setWhy} testID={`data-check-why-${i.key}`} />
          : inputs.map((x) => x.type === 'check'
            ? <Check key={x.name} label={x.label} on={Boolean(v[x.name])} onChange={(on) => setV({ ...v, [x.name]: on })} />
            : x.type === 'address'
              ? <AddressField key={x.name} label={x.label} value={String(v[x.name] ?? '')} onChange={(a) => setV((o) => ({ ...o, [x.name]: a }))} testID={`data-check-${i.key}-${x.name}`} />
              : x.type === 'date'
                ? <WhenField key={x.name} label={x.label} mode="date" value={String(v[x.name] ?? '')} onChange={(d) => setV({ ...v, [x.name]: d })} testID={`data-check-${i.key}-${x.name}`} />
                : <Field key={x.name} label={x.label} value={String(v[x.name] ?? '')} onChangeText={(t) => setV({ ...v, [x.name]: t })}
                    keyboardType={x.type === 'tel' ? 'phone-pad' : 'default'} autoComplete={x.type === 'tel' ? 'tel' : undefined} testID={`data-check-${i.key}-${x.name}`} />)}
        <Button label={busy ? 'Saving' : 'Save'} busy={busy} style={small} onPress={() => void save()} testID={`data-check-save-${i.key}`} />
      </>}
      {err ? <Text accessibilityRole="alert" style={[type.small, { color: color.red, marginTop: space.sm }]}>{err}</Text> : null}
      {note ? <Text accessibilityLiveRegion="polite" style={[type.small, { marginTop: space.sm }]}>{note}</Text> : null}
    </View>
  );
}
