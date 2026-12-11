// Mirrors web/src/features/tolls/Profiles.tsx: reading profiles for toll notices (migration 0042), adjusted without code.
import { useMemo, useState } from 'react';
import { View } from 'react-native';
import { color, space } from '@/theme';
import { Appear, Button, Card, Field, H2, P, Small } from '@/ui/kit';
import type { ClientComp } from '../types';
import { Disclosure, Pick, Status, Switch, useCall, type Say } from './_ui';
import { FIELD_LABELS, KINDS, money, readText, type FieldKey, type Kind, type Profile, type Rules } from './web';

type Row = Profile & { is_active: boolean; notes: string | null; sample_text: string | null; reads: number };
const FIELDS: FieldKey[] = ['statement_number', 'account_number', 'statement_date', 'due_on', 'total', 'authority', 'notice_number', 'plate', 'transponder', 'date', 'time', 'place', 'amount', 'fees'];
const list = (s: string) => s.split('\n').map((x) => x.trim()).filter(Boolean);
const text = (a?: string[]) => (a ?? []).join('\n');

function ProfileEditor({ p, reload }: { p: Row | null; reload: () => void }) {
  const { busy, fn } = useCall();
  const [msg, setMsg] = useState<Say>(null);
  const r = p?.rules ?? {};
  const [v, setV] = useState({ operator: p?.operator ?? '', name: p?.name ?? '', kind: (p?.notice_kind ?? 'toll_invoice') as Kind, layout: r.layout ?? 'single', detect: text(r.detect), authority: r.authority ?? '',
    date_order: r.date_order ?? 'auto', amount: r.trip?.amount ?? 'last', skip: text(r.trip?.skip_words), fees: text(r.trip?.statement_fee_words), priority: String(p?.priority ?? 100),
    is_active: p?.is_active ?? true, notes: p?.notes ?? '', sample: p?.sample_text ?? '', fields: Object.fromEntries(FIELDS.map((k) => [k, text(r.fields?.[k])])) as Record<FieldKey, string> });
  const rules: Rules = useMemo(() => ({ layout: v.layout, detect: list(v.detect), authority: v.authority.trim() || undefined, date_order: v.date_order,
    fields: Object.fromEntries(FIELDS.filter((k) => list(v.fields[k]).length).map((k) => [k, list(v.fields[k])])),
    trip: { skip_words: list(v.skip), statement_fee_words: list(v.fees), amount: v.amount } }), [v]);
  const trial = useMemo(() => {
    if (!v.sample.trim()) return null;
    const lines = v.sample.split('\n').map((t, i, a) => ({ text: t, page: 1, y: i / a.length }));
    return readText(lines, { id: p?.id ?? 'new', operator: v.operator, name: v.name, source: 'pdf_text', notice_kind: v.kind, rules, priority: Number(v.priority) || 100 }, { plates: [] });
  }, [v.sample, v.operator, v.name, v.kind, v.priority, rules, p?.id]);
  const T = (label: string, val: string, set: (s: string) => void, hint?: string) => <Field label={label} value={val} onChangeText={set} multiline autoCapitalize="none" help={hint} />;
  const save = async () => {
    const res = await fn('claims.tollProfileUpsert', { p: { id: p?.id ?? null, operator: v.operator, name: v.name, source: 'pdf_text', notice_kind: v.kind, rules, priority: Number(v.priority) || 100, is_active: v.is_active, notes: v.notes, sample_text: v.sample } });
    setMsg(res.ok ? { ok: true, text: 'Saved. The next notice read uses it.' } : { ok: false, text: res.message });
    if (res.ok) reload();
  };
  return (
    <View testID={`profile-${p?.id ?? 'new'}`}>
      <Field label="Issuer" value={v.operator} onChangeText={(x) => setV({ ...v, operator: x })} />
      <Field label="Name" value={v.name} onChangeText={(x) => setV({ ...v, name: x })} />
      <Pick label="Kind of notice" value={v.kind} onChange={(x) => setV({ ...v, kind: x as Kind })} options={KINDS as Array<[string, string]>} />
      <Pick label="Layout" value={v.layout as string} onChange={(x) => setV({ ...v, layout: x as 'single' })} options={[['statement', 'A statement: one line per trip'], ['single', 'One notice: one offence'], ['auto', 'Find out from the text']]} />
      <Pick label="Dates are written" value={v.date_order as string} onChange={(x) => setV({ ...v, date_order: x as 'auto' })} options={[['auto', 'Find out from the dates'], ['ymd', 'Year, month, day'], ['mdy', 'Month, day, year'], ['dmy', 'Day, month, year']]} />
      <Field label="Issuer name on every line (empty: read it)" value={v.authority} onChangeText={(x) => setV({ ...v, authority: x })} />
      <Field label="Order (lower is tried first)" value={v.priority} onChangeText={(x) => setV({ ...v, priority: x })} keyboardType="number-pad" />
      <Switch label="In use" on={v.is_active} onChange={(x) => setV({ ...v, is_active: x })} />
      {T('Words that identify this issuer (one a line)', v.detect, (s) => setV({ ...v, detect: s }), 'A notice whose text has the most of these words is read with this profile.')}
      <P>Labels in front of each value (one a line; the longest that matches wins)</P>
      {FIELDS.map((k) => <View key={k}>{T(FIELD_LABELS[k], v.fields[k], (s) => setV({ ...v, fields: { ...v.fields, [k]: s } }))}</View>)}
      {v.layout !== 'single' ? <View>
        {T('Lines that are not trips (words, one a line)', v.skip, (s) => setV({ ...v, skip: s }))}
        {T('Statement fees, kept apart (words, one a line)', v.fees, (s) => setV({ ...v, fees: s }))}
        <Pick label="The amount of a trip is" value={v.amount as string} onChange={(x) => setV({ ...v, amount: x as 'last' })} options={[['last', 'The last amount on the line (its total); the rest are fees'], ['first', 'The first amount on the line'], ['sum', 'Every amount on the line added up']]} />
      </View> : null}
      {T('Notes', v.notes, (s) => setV({ ...v, notes: s }))}
      {T('Try it: paste the text of a notice', v.sample, (s) => setV({ ...v, sample: s }), 'Copy the text from the PDF (select all, copy) and paste it here. It is kept with the profile as an example.')}
      {trial ? <View testID={`profile-trial-${p?.id ?? 'new'}`} style={{ marginBottom: space.md }}>
        <Small>{trial.layout === 'statement' ? 'Statement' : 'One notice'}: {trial.lines.length} line(s){trial.statement_number ? `, statement ${trial.statement_number}` : ''}{trial.due_on ? `, due ${trial.due_on}` : ''}{trial.total_cents != null ? `, total ${money(trial.total_cents, { cents: true })}` : ''}.</Small>
        {trial.lines.slice(0, 20).map((l, i) => <Small key={i}>{[l.notice_number, l.plate ?? 'no plate', l.occurred_at?.replace('T', ' ').slice(0, 16), l.entry && l.exit ? `${l.entry} to ${l.exit}` : l.place, l.amount_cents != null ? money(l.amount_cents, { cents: true }) : 'no amount', `${l.confidence}%`].filter(Boolean).join(' · ')}</Small>)}
        {trial.problems.length > 0 ? <Small style={{ color: color.red }}>{trial.problems.join('; ')}</Small> : null}</View> : null}
      <Button label={busy ? 'Saving' : p ? 'Save the profile' : 'Add the profile'} busy={busy} disabled={busy} onPress={() => void save()} />
      <Status s={msg} />
    </View>
  );
}

export const ProfileList: ClientComp<{ profiles: Row[] }> = ({ p, ctx }) => {
  const textP = p.profiles.filter((x) => x.source === 'pdf_text');
  const csv = p.profiles.filter((x) => x.source === 'csv');
  return (
    <Appear><View testID="toll-profiles">
      {textP.map((x) => (
        <Card key={x.id} style={{ marginBottom: space.md }}><Disclosure title={`${x.name} (${x.operator}, ${x.rules.layout ?? 'auto'}, ${x.reads} read${x.reads === 1 ? '' : 's'}${x.is_active ? '' : ', not in use'})`}>
          {x.notes ? <Small>{x.notes}</Small> : null}<ProfileEditor p={x} reload={ctx.reload} /></Disclosure></Card>))}
      <Card style={{ marginBottom: space.md }}><Disclosure title="Add a profile"><ProfileEditor p={null} reload={ctx.reload} /></Disclosure></Card>
      <Card><H2>CSV column mappings</H2>
        {csv.length ? csv.map((x) => <Small key={x.id}>{x.operator}: {Object.values(x.mapping ?? {}).filter(Boolean).join(', ')}{x.date_format ? `; dates ${x.date_format}` : ''}</Small>)
          : <Small>None saved yet. A mapping is saved from the CSV import.</Small>}</Card>
    </View></Appear>
  );
};
