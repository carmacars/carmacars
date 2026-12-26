// Mirrors features/onboarding/GovFormEditor.tsx: one government form corrected before it is signed (a new version, always with a reason).
import { newestFirst } from '@/ui/clients/common/rules';
import { useMemo, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { Badge, Button, Card, Field, H3, Row, Small } from '@/ui/kit';
import { color, font, space, type } from '@/theme';
import type { ClientComp } from '../types';
import { Disclosure, MsgLine, useBusy, usePeopleFn, type Msg } from './bits';
import { whenToronto } from './rules';

interface GovField { target: 'pdf' | 'sheet'; name: string; label: string; page?: number | null; max_length?: number | null; value: string | null; records?: string | null; edited: boolean }
interface GovEdit { id: string; target: 'pdf' | 'sheet'; field: string; label: string; value: string | null; reason: string; at: string; by: string | null; ended_at: string | null; end_reason: string | null }
interface GovVersion { id: string; version: number; generated_at: string; status: string; current: boolean; edits: number; official: boolean; by: string }
const STATUS: Record<string, string> = { draft: 'Something is missing', ready: 'Ready to print', printed: 'Printed', signed: 'Signed in ink', filed: 'Filed at the registry' };

export const GovFormEditor: ClientComp<{ fill: string; canEdit: boolean; fields: GovField[]; edits: GovEdit[]; refresh: string[]; base: '/admin' | '/staff' }> = ({ p, ctx }) => {
  const fn = usePeopleFn();
  const { busy, run } = useBusy();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const [value, setValue] = useState('');
  const [reason, setReason] = useState('');
  const [query, setQuery] = useState('');
  const [msg, setMsg] = useState<Msg>(null);
  const picked = p.fields.find((f) => f.name === name) ?? null;
  const shown = useMemo(() => { const q = query.trim().toLowerCase(); return (q ? p.fields.filter((f) => `${f.label} ${f.value ?? ''}`.toLowerCase().includes(q)) : p.fields).slice(0, 60); }, [p.fields, query]);
  const pick = (f: GovField) => { setName(f.name); setValue(f.value ?? ''); setReason(''); setMsg(null); };
  const save = (restore: boolean) => void run(async () => {
    if (!picked) return;
    const r = await fn<{ fill: string; version: number }>('governmentFormEdit', { fill: p.fill, field: picked.name, target: picked.target, value, reason, restore, paths: p.refresh });
    if (!r.ok) { setMsg({ ok: false, text: r.message }); return; }
    setMsg({ ok: true, text: `Saved. Version ${r.data.version} of the form is made${restore ? ' with the value from the records' : ''}.` });
    setName('');
    ctx.open(`${p.base}/government-forms/${r.data.fill}`);
    ctx.reload();
  });
  const active = p.edits.filter((e) => !e.ended_at);
  const short = reason.trim().length < 3;
  return (
    <Card testID="gov-form-editor">
      <H3>Values on this form</H3>
      <Small style={{ marginVertical: space.sm }}>{active.length ? `${active.length} value${active.length === 1 ? '' : 's'} changed by hand on this car's form; they stay through Make again unless discarded.` : 'Every value comes from the records.'} Only the boxes are filled: the official form's own text and layout never change.</Small>
      {p.canEdit && !open ? <Button label="Change a value" variant="outline" onPress={() => setOpen(true)} testID="gov-form-change" /> : null}
      {p.canEdit && open ? (
        <View>
          <Field label="Find a box" value={query} onChangeText={setQuery} placeholder="Name, VIN, address" />
          {shown.map((f) => (
            <Pressable key={`${f.target}:${f.name}`} testID="gov-form-pick" accessibilityRole="button" accessibilityLabel={`Change ${f.label}`} accessibilityState={{ selected: f.name === name }} onPress={() => pick(f)}
              style={{ minHeight: 48, paddingVertical: space.sm, borderBottomWidth: 1, borderColor: color.line, backgroundColor: f.name === name ? color.field : color.white }}>
              <Text style={[type.small, { fontFamily: font.semi, color: color.ink }]}>{f.label}{f.page ? `, page ${f.page}` : ''}</Text>
              <Text style={type.small}>{f.value ?? 'empty'}</Text>
              {f.edited ? <Row><Badge label="Changed by hand" tone="muted" />{f.records !== undefined ? <Small>records: {f.records ?? 'empty'}</Small> : null}</Row> : null}
            </Pressable>))}
          {picked ? (
            <View accessibilityLabel={`Change ${picked.label}`} style={{ marginTop: space.md }}>
              <Field label={picked.label} value={value} onChangeText={setValue} maxLength={picked.max_length ?? 500} help={`${picked.max_length ? `At most ${picked.max_length} characters fit in this box. ` : ''}Empty leaves the box empty.`} testID="gov-form-value" />
              <Field label="Reason (kept in the audit log)" value={reason} onChangeText={setReason} testID="gov-form-reason" />
              <Button label={busy ? 'Saving' : 'Save as a new version'} onPress={() => save(false)} busy={busy} disabled={short} hint={short ? 'Write the reason first (3 characters or more)' : undefined} testID="gov-form-save" />
              {picked.edited ? <Button label="Back to the records" variant="outline" onPress={() => save(true)} disabled={busy || short} hint={short ? 'Write the reason first (3 characters or more)' : undefined} testID="gov-form-restore" /> : null}
              <Button label="Close" variant="outline" onPress={() => { setName(''); setOpen(false); }} />
            </View>) : null}
        </View>) : null}
      <View testID="gov-form-msg"><MsgLine m={msg} /></View>
      {p.edits.length > 0 ? (
        <Disclosure title={`Changes made by hand (${p.edits.length})`}>
          <View testID="gov-form-edits">
            {newestFirst(p.edits, 'at').map((e) => <Small key={e.id} style={{ marginBottom: space.xs }}>{e.label}: {e.value ?? 'empty'}. {e.reason} ({e.by ?? 'staff'}, {whenToronto(e.at)}){e.ended_at ? ` Ended ${whenToronto(e.ended_at)}: ${e.end_reason}` : ''}</Small>)}
          </View>
        </Disclosure>) : null}
    </Card>
  );
};

export const GovFormVersions: ClientComp<{ versions: GovVersion[]; base: '/admin' | '/staff' }> = ({ p, ctx }) => {
  if (p.versions.length < 2) return null;
  return (
    <Card testID="gov-form-versions">
      <H3>Versions</H3>
      <Small style={{ marginBottom: space.sm }}>Every version of this form stays downloadable. The owner sees the current one only.</Small>
      {newestFirst(p.versions, 'generated_at').map((v) => (
        <View key={v.id} testID="gov-form-version" style={{ marginBottom: space.sm }}>
          <Small>Version {v.version}{v.current ? ' (current)' : ''}: {STATUS[v.status] ?? v.status}, {whenToronto(v.generated_at)}, {v.by === 'automatic' ? 'by itself' : `by ${v.by}`}{v.edits ? `, ${v.edits} value${v.edits === 1 ? '' : 's'} changed by hand` : ''}</Small>
          <Row><Button label={`Version ${v.version}`} variant="outline" onPress={() => ctx.open(`${p.base}/government-forms/${v.id}`)} /><Button label="Data sheet" variant="outline" onPress={() => ctx.open(`${p.base}/government-forms/${v.id}/sheet`)} /></Row>
        </View>))}
    </Card>
  );
};
