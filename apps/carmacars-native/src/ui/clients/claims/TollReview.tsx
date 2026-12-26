// Mirrors web/src/features/tolls/TollReview.tsx: check what was read from a notice, line by line, then confirm and import (migration 0042).
import { useState } from 'react';
import { Text, View } from 'react-native';
import { color, space, type } from '@/theme';
import { Appear, Badge, Button, Card, Check, Field, H2, H3, P, Pair, Small } from '@/ui/kit';
import { WhenField } from '@/ui/inputs';
import type { ClientComp } from '../types';
import { Disclosure, Pick, Status, Why, useCall, useFileView, type Say } from './_ui';
import { SourceSheet, SourceView, type Mark } from './SourceView';
import { KINDS, money, type Box } from './web';

export type RLine = {
  id: string; line_no: number; kind: string | null; authority: string | null; notice_number: string | null; plate: string | null; transponder: string | null;
  occurred_at: string | null; time_unknown: boolean; place: string | null; entry: string | null; exit: string | null; amount_cents: number | null; fees_cents: number | null;
  due_on: string | null; confidence: number; problems: string[]; source_text: string | null; page: number | null; box: Box | null; vehicle_name: string | null;
  status: 'pending' | 'checked' | 'excluded' | 'imported' | 'duplicate' | 'exception'; result_reason: string | null; toll_ticket_id: string | null; edited: boolean;
  ticket: { id: string; status: string; matched_to: string; match_confidence: string | null; booking_number: string | null; charged_at: string | null } | null;
};
export type Read = {
  id: string; read_number: string; method: string; file_name: string | null; mime_type: string | null; document_id: string | null; authority: string | null; kind: string;
  statement_number: string | null; account_number: string | null; statement_date: string | null; due_on: string | null; total_cents: number | null; page_count: number | null;
  model: string | null; neurons: number; problems: string[]; charge_hold?: string[]; status: 'in_review' | 'confirmed' | 'discarded'; created_at: string; created_by_name: string | null;
  confirmed_at: string | null; confirmed_by_name: string | null; discard_reason: string | null; min_confidence: number; auto_charge: boolean; profile_name: string | null;
  result: { imported?: number; duplicates?: number; exceptions?: number; charged?: number } | null; lines: RLine[];
};

const METHOD: Record<string, string> = { pdf_text: 'The text of the PDF', vision: 'The vision model', csv: 'CSV columns', manual: 'Typed by staff' };
const STATUS: Record<RLine['status'], string> = { pending: 'To check', checked: 'Checked', excluded: 'Left out', imported: 'Imported', duplicate: 'Already logged', exception: 'Not imported' };
const toronto = (iso: string | null) => {
  if (!iso) return '';
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Toronto', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
    .formatToParts(new Date(iso)).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`;
};
const omit = <T,>(o: Record<string, T>, k: string) => Object.fromEntries(Object.entries(o).filter(([x]) => x !== k));
const dollars = (c: number | null) => (c == null ? '' : (c / 100).toFixed(2));
type Draft = { kind: string; authority: string; notice_number: string; plate: string; transponder: string; when: string; time_unknown: boolean; place: string; entry: string; exit: string; amount: string; fees: string; due_on: string };
const draftOf = (l: RLine): Draft => ({ kind: l.kind ?? '', authority: l.authority ?? '', notice_number: l.notice_number ?? '', plate: l.plate ?? '', transponder: l.transponder ?? '', when: toronto(l.occurred_at),
  time_unknown: l.time_unknown, place: l.place ?? '', entry: l.entry ?? '', exit: l.exit ?? '', amount: dollars(l.amount_cents), fees: dollars(l.fees_cents), due_on: l.due_on ?? '' });

export const TollReview: ClientComp<{ read: Read; base: '/admin' | '/staff' }> = ({ p, ctx }) => {
  const { read, base } = p;
  const { busy: pending, fn } = useCall();
  const view = useFileView();
  const [focus, setFocus] = useState<string | null>(read.lines[0]?.id ?? null);
  const [sheet, setSheet] = useState(false);
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const [errs, setErrs] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState<Say>(null);
  const [charge, setCharge] = useState(read.auto_charge);
  // 5147: a credit left out or lines that do not add up to the statement hold the charging until a person has checked them
  const held = read.charge_hold ?? [];
  const [release, setRelease] = useState(false);
  const [discard, setDiscard] = useState('');
  const [exclude, setExclude] = useState<Record<string, string>>({});
  // a long statement is shown 30 lines at a time
  const [shown, setShown] = useState(30);
  const open = read.status === 'in_review';
  const here = [`${base}/tolls/read/${read.id}`];
  const goes = read.lines.filter((l) => l.status === 'checked' || (l.status === 'pending' && !l.problems.length));
  const stays = read.lines.filter((l) => l.status === 'pending' && l.problems.length);
  const sum = read.lines.filter((l) => l.status !== 'excluded').reduce((n, l) => n + (l.amount_cents ?? 0), 0);
  const focused = read.lines.find((l) => l.id === focus) ?? null;
  const mark: Mark = focused ? (focused.box ? { ...focused.box, line: focused.line_no } : { page: focused.page ?? 1, y: 0, h: 0, line: focused.line_no }) : null;
  const editable = (l: RLine) => read.status !== 'discarded' && ['pending', 'checked', 'exception'].includes(l.status);

  const values = (l: RLine) => {
    const d = drafts[l.id]; if (!d) return null;
    const o = draftOf(l); const v: Record<string, unknown> = {};
    const cents = (s: string) => (s.trim() ? Math.round(Number(s.replace(/[$,\s]/g, '')) * 100) : null);
    if (d.kind !== o.kind) v.kind = d.kind || null;
    for (const k of ['authority', 'notice_number', 'plate', 'transponder', 'place', 'entry', 'exit', 'due_on'] as const) if (d[k] !== o[k]) v[k] = d[k] || null;
    if (d.when !== o.when) v.occurred_at = d.when ? `${d.when}:00` : null;
    if (d.time_unknown !== o.time_unknown) v.time_unknown = d.time_unknown;
    if (d.amount !== o.amount) { const c = cents(d.amount); if (c != null && !Number.isFinite(c)) return 'Enter the amount in dollars'; v.amount_cents = c; }
    if (d.fees !== o.fees) { const c = cents(d.fees); if (c != null && !Number.isFinite(c)) return 'Enter the fees in dollars'; v.fees_cents = c; }
    return v;
  };
  const saveLine = async (l: RLine, status?: 'checked' | 'excluded' | 'pending') => {
    const v = values(l);
    if (typeof v === 'string') { setErrs({ ...errs, [l.id]: v }); return; }
    const r = await fn('claims.tollReadLine', { p: { line: l.id, values: v ?? {}, ...(status ? { status } : {}), ...(status === 'excluded' ? { reason: exclude[l.id] ?? '' } : {}) }, refresh: here });
    if (!r.ok) { setErrs({ ...errs, [l.id]: r.message }); return; }
    setErrs({ ...errs, [l.id]: '' }); setDrafts((x) => omit(x, l.id)); ctx.reload();
  };
  const act = async (go: () => Promise<{ ok: boolean; message?: string }>, ok: string) => { const r = await go(); setMsg(r.ok ? { ok: true, text: ok } : { ok: false, text: r.message ?? 'Refused.' }); if (r.ok) ctx.reload(); };
  const put = (l: RLine, patch: Partial<Draft>) => setDrafts((x) => ({ ...x, [l.id]: { ...(x[l.id] ?? draftOf(l)), ...patch } }));
  const F = (l: RLine, k: keyof Draft, label: string, kb?: 'decimal-pad') => {
    const d = drafts[l.id] ?? draftOf(l);
    return <Field label={label} value={String(d[k])} editable={editable(l) && !pending} keyboardType={kb} autoCapitalize={k === 'plate' ? 'characters' : undefined} testID={`line-${l.line_no}-${k}`} onFocus={() => setFocus(l.id)} onChangeText={(v) => put(l, { [k]: v })} />;
  };
  const tone = read.status === 'in_review' ? 'red' : read.status === 'confirmed' ? 'dark' : 'muted';

  return (
    <Appear><View testID="toll-review">
      {read.document_id ? <SourceView readId={read.id} mime={read.mime_type} name={read.file_name} mark={mark} /> : null}
      {view.node}
      {sheet && read.document_id ? <SourceSheet readId={read.id} mime={read.mime_type} name={read.file_name} mark={mark} onClose={() => setSheet(false)} /> : null}
      <Card style={{ marginBottom: space.md }}>
        <H2>{read.read_number}: {read.authority ?? 'Issuer not read'}</H2>
        <Badge label={read.status === 'in_review' ? 'To check' : read.status === 'confirmed' ? 'Confirmed' : 'Discarded'} tone={tone} />
        {read.document_id ? <Button variant="outline" label={`Open the file${read.file_name ? `: ${read.file_name}` : ''}`} onPress={() => void view.open(`/api/staff/toll-read/${read.id}/file`)} /> : null}
        <Pair k="Read from" v={`${METHOD[read.method] ?? read.method}${read.model ? ` (${read.model}, ${read.neurons} neurons)` : ''}${read.profile_name ? `, profile "${read.profile_name}"` : ''}`} />
        {read.file_name ? <Pair k="File" v={read.file_name} /> : null}
        {read.statement_number ? <Pair k="Statement" v={`${read.statement_number}${read.account_number ? `, account ${read.account_number}` : ''}`} /> : null}
        {read.due_on ? <Pair k="Due" v={read.due_on} /> : null}
        <Pair k="Lines" v={`${read.lines.length}, ${money(sum, { cents: true })}${read.total_cents != null ? `; the statement says ${money(read.total_cents, { cents: true })}${read.total_cents !== sum ? ' (check the difference)' : ''}` : ''}`} />
        {read.confirmed_at ? <Pair k="Confirmed" v={`${read.confirmed_by_name ?? ''}: ${read.result?.imported ?? 0} imported, ${read.result?.duplicates ?? 0} already logged, ${read.result?.exceptions ?? 0} not imported${read.result?.charged ? `, ${read.result.charged} charged to the renter` : ''}`} /> : null}
        {read.discard_reason ? <Pair k="Discarded" v={read.discard_reason} /> : null}
        {read.problems.length > 0 ? <View testID="read-problems">{read.problems.map((x, i) => <Small key={i} style={{ color: color.warn }}>{x}</Small>)}</View> : null}
        {open ? <View>
          {held.length > 0 ? <View testID="read-hold">
            <Small style={{ color: color.red }}>Nothing on this statement is charged by itself until you check these:</Small>
            {held.map((h, i) => <Small key={i}>{h}</Small>)}
            <Check label="I checked these against the statement" on={release} onChange={setRelease} testID="read-release" />
          </View> : null}
          <Check sw label={`Charge renters matched with high confidence now (the notice and the administration fee)${held.length > 0 && !release ? ': held until you check the items above' : ''}`} on={charge} onChange={setCharge} testID="read-charge" />
          <Small style={{ marginBottom: space.sm }}>{goes.length} line(s) will be imported. {stays.length ? `${stays.length} line(s) with a problem not checked by a person stay here as exceptions.` : ''} Lines read at {read.min_confidence}% or more with nothing missing need no check.</Small>
          <Button label={pending ? 'Working' : 'Confirm and import'} busy={pending} testID="read-confirm" disabled={pending || !read.lines.some((l) => l.status !== 'excluded') || Object.keys(drafts).length > 0}
            onPress={() => void act(() => fn('claims.tollReadConfirm', { p: { read: read.id, charge, release_hold: held.length > 0 && release }, refresh: [...here, `${base}/tolls`] }), 'Confirmed: the lines went to the toll work queue.')} />
          <Why why={(!read.lines.some((l) => l.status !== 'excluded') || Object.keys(drafts).length > 0) ? 'Keep at least one line and save every draft first' : null} />
          {Object.keys(drafts).length > 0 ? <Small style={{ color: color.red }}>Save or undo your changes first.</Small> : null}
          <Button variant="outline" label="Add a line" disabled={pending} testID="read-add" onPress={() => void act(() => fn('claims.tollReadLineAdd', { p: { read: read.id }, refresh: here }), 'A line was added.')} />
          <Disclosure title="Discard this read">
            <Field label="Why" value={discard} onChangeText={setDiscard} />
            <Button variant="outline" label="Discard" disabled={pending || !discard.trim()} onPress={() => void act(() => fn('claims.tollReadDiscard', { p: { read: read.id, reason: discard }, refresh: here }), 'Discarded.')} />
            <Why why={!discard.trim() ? 'Say why it is discarded first' : null} />
          </Disclosure>
        </View> : null}
        <Status s={msg} />
        {read.status === 'confirmed' ? <Button variant="outline" label="Open the toll work queue" onPress={() => ctx.open(`${base}/tolls`)} /> : null}
      </Card>

      {read.lines.length === 0 ? <P>No lines were read. Add each trip or offence by hand, with the notice beside it.</P> : null}
      {read.lines.slice(0, shown).map((l) => {
        const d = drafts[l.id] ?? draftOf(l);
        const low = l.confidence < read.min_confidence;
        const [day, time] = d.when.split('T');
        return (
          <Card key={l.id} testID={`read-line-${l.line_no}`} style={{ marginBottom: space.md }}>
            <H3>Line {l.line_no}</H3>
            {read.document_id ? <Button variant="outline" label="Show it on the notice" onPress={() => { setFocus(l.id); setSheet(true); }} /> : null}
            <View style={{ flexDirection: 'row', gap: space.sm, marginVertical: space.xs }}>
              <Badge label={`${l.confidence}% sure`} tone={low ? 'red' : 'muted'} />
              <Badge label={STATUS[l.status]} tone={l.status === 'imported' ? 'dark' : l.status === 'exception' ? 'red' : 'muted'} />
            </View>
            {l.problems.length > 0 && ['pending', 'checked', 'exception'].includes(l.status) ? <View testID={`line-${l.line_no}-problems`}><Small style={{ color: color.red }}>{l.problems.join('; ')}</Small></View> : null}
            {l.result_reason && l.status !== 'exception' ? <Small>{l.result_reason}</Small> : null}
            {l.status === 'exception' && l.result_reason ? <Small style={{ color: color.red }}>Not imported: {l.result_reason}</Small> : null}
            <Pick label="Kind" value={d.kind} onChange={(v) => put(l, { kind: v })} disabled={!editable(l) || pending} options={[['', 'As the read'], ...(KINDS as Array<[string, string]>)]} />
            {F(l, 'authority', 'Issuer')}{F(l, 'notice_number', 'Notice number')}{F(l, 'plate', 'Plate')}
            <WhenField label="Date and time (Toronto)" mode="date" value={day ?? ''} onChange={(v) => put(l, { when: `${v}T${time || '10:00'}` })} testID={`line-${l.line_no}-when`} />
            <WhenField label="Date and time (Toronto): time" mode="time" value={time ?? ''} onChange={(v) => put(l, { when: `${day || ''}T${v}` })} />
            <Check sw label="Time not on the notice" on={d.time_unknown} onChange={(v) => { if (editable(l) && !pending) put(l, { time_unknown: v }); }} />
            {F(l, 'amount', 'Amount ($)', 'decimal-pad')}{F(l, 'fees', 'Of which fees ($)', 'decimal-pad')}
            {F(l, 'entry', 'Entry')}{F(l, 'exit', 'Exit')}{F(l, 'place', 'Location')}{F(l, 'transponder', 'Transponder')}
            <WhenField label="Due date" mode="date" value={d.due_on} onChange={(v) => put(l, { due_on: v })} testID={`line-${l.line_no}-due_on`} />
            <Small>{l.vehicle_name ? `Car: ${l.vehicle_name}` : l.plate ? 'No car of the fleet has this plate on that date' : ''}{l.source_text ? ` · Read as: ${l.source_text}` : ''}</Small>
            {l.ticket ? <View><Small>Logged: {l.ticket.status.replace(/_/g, ' ')}, matched to {l.ticket.matched_to.replace(/_/g, ' ')}{l.ticket.booking_number ? ` ${l.ticket.booking_number}` : ''}{l.ticket.match_confidence ? ` (${l.ticket.match_confidence})` : ''}{l.ticket.charged_at ? ', charged' : ''}</Small>
              <Button variant="outline" label="Open it" onPress={() => ctx.open(`${base}/tolls${base === '/admin' ? `/${l.ticket!.id}` : ''}`)} /></View> : null}
            {errs[l.id] ? <Text accessibilityRole="alert" style={[type.small, { color: color.red }]}>{errs[l.id]}</Text> : null}
            {editable(l) ? <View>
              {drafts[l.id] ? <><Button label="Save" disabled={pending} testID={`line-${l.line_no}-save`} onPress={() => void saveLine(l)} />
                <Button variant="ghost" label="Undo" disabled={pending} onPress={() => setDrafts((x) => omit(x, l.id))} /></> : null}
              {open && l.status !== 'checked' ? <Button variant="outline" label={drafts[l.id] ? 'Save as checked' : 'Checked against the notice'} disabled={pending} testID={`line-${l.line_no}-check`} onPress={() => void saveLine(l, 'checked')} /> : null}
              {read.status === 'confirmed' && ['exception', 'pending', 'checked'].includes(l.status) && !drafts[l.id] ? <Button label="Import this line" disabled={pending} testID={`line-${l.line_no}-import`}
                onPress={() => void act(() => fn('claims.tollReadLineImport', { p: { line: l.id }, refresh: here }), `Line ${l.line_no} imported.`)} /> : null}
              <Field label={`Why line ${l.line_no} is left out`} placeholder="Why it is left out" value={exclude[l.id] ?? ''} onChangeText={(v) => setExclude({ ...exclude, [l.id]: v })} />
              <Button variant="outline" label="Leave out" disabled={pending || !(exclude[l.id] ?? '').trim()} onPress={() => void saveLine(l, 'excluded')} />
              <Why why={!(exclude[l.id] ?? '').trim() ? 'Say why the line is left out first' : null} />
            </View> : null}
            {open && l.status === 'excluded' ? <Button variant="ghost" label="Put it back" disabled={pending} onPress={() => void saveLine(l, 'pending')} /> : null}
          </Card>);
      })}
      {read.lines.length > shown ? <Button variant="outline" label={`Show ${Math.min(30, read.lines.length - shown)} more of ${read.lines.length - shown} lines`} testID="read-more" onPress={() => setShown(shown + 30)} /> : null}
    </View></Appear>
  );
};
