// Mirrors web/src/features/admin/TollImport.tsx: bulk import of a toll or ticket statement (10-tolls-tickets-damages.md section 3).
import { useState } from 'react';
import { View } from 'react-native';
import { Appear, Badge, Button, Card, Field, H2, P, Small } from '@/ui/kit';
import type { ClientComp } from '../types';
import { Pick, Status, pickDoc, textOf, useCall, type Say } from './_ui';
import { money, parseCsv } from './web';

const TARGETS: Array<[string, string]> = [['plate', 'Plate'], ['transponder', 'Transponder'], ['occurred_at', 'Date and time'], ['date', 'Date only'], ['time', 'Time only'], ['amount', 'Amount ($)'],
  ['notice_number', 'Notice or transaction number'], ['external_ref', 'Other reference'], ['place', 'Place'], ['entry', 'Entry'], ['exit', 'Exit'], ['due_on', 'Due date']];
type Result = { batch_id: string; rows: number; imported: number; duplicates: number; invalid: number; rows_total_cents: number; difference_cents: number | null; matched: Record<string, number> | null; results: Array<{ row_no: number; result: string; reason?: string; ticket_id?: string }> };

export const TollImport: ClientComp = ({ ctx }) => {
  const { busy, call, fn } = useCall();
  const [operator, setOperator] = useState('407 ETR');
  const [kind, setKind] = useState('toll_invoice');
  const [statement, setStatement] = useState('');
  const [total, setTotal] = useState('');
  const [csv, setCsv] = useState('');
  const [rows, setRows] = useState<string[][]>([]);
  const [map, setMap] = useState<Record<string, string>>({});
  const [profile, setProfile] = useState<string | null>(null);
  const [doc, setDoc] = useState<{ id: string; name: string } | null>(null);
  const [res, setRes] = useState<Result | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [say, setSay] = useState<Say>(null);
  const header = rows[0] ?? [];
  const sig = header.map((h) => h.trim().toLowerCase()).join('|');

  const load = async (text: string) => {
    setCsv(text);
    const r = parseCsv(text); setRows(r); setRes(null); setErr(null);
    const h = r[0] ?? [];
    const guess: Record<string, string> = {};
    h.forEach((x, i) => { const s = x.toLowerCase(); const t = s.includes('plate') ? 'plate' : s.includes('transponder') || s.includes('tag') ? 'transponder' : s.includes('amount') || s.includes('charge') || s.includes('total') ? 'amount'
      : s.includes('date') && s.includes('time') ? 'occurred_at' : s.includes('date') ? 'date' : s.includes('time') ? 'time' : s.includes('trip') || s.includes('transaction') || s.includes('notice') ? 'notice_number' : s.includes('entry') ? 'entry' : s.includes('exit') ? 'exit' : s.includes('location') || s.includes('place') ? 'place' : '';
      if (t && !Object.values(guess).includes(t)) guess[String(i)] = t; });
    if (!h.length) return;
    const p = await call<{ id: string; mapping: Record<string, string> } | null>('preview', 'toll_profile', { operator, header_signature: h.map((x) => x.trim().toLowerCase()).join('|') });
    if (p.ok && p.data) { setProfile(p.data.id); setMap(p.data.mapping); } else { setProfile(null); setMap(guess); }
  };
  const built = () => rows.slice(1).map((r, i) => {
    const v: Record<string, string> = {};
    for (const [col, t] of Object.entries(map)) if (t) v[t] = (r[Number(col)] ?? '').trim();
    const when = v.occurred_at || [v.date, v.time].filter(Boolean).join(' ');
    const d = when ? new Date(when.replace(/^(\d{4}-\d{2}-\d{2}) (\d)/, '$1T$2')) : null;
    const amt = v.amount ? Math.round(Number(v.amount.replace(/[$,\s]/g, '')) * 100) : null;
    return { row_no: i + 2, plate: v.plate || null, transponder: v.transponder || null, occurred_at: d && !Number.isNaN(d.getTime()) ? d.toISOString() : null, time_unknown: !v.occurred_at && !v.time,
      amount_cents: Number.isFinite(amt) ? amt : null, notice_number: v.notice_number || null, external_ref: v.external_ref || null, place: v.place || null, entry: v.entry || null, exit: v.exit || null, due_on: v.due_on || null };
  });
  const saveProfile = async () => { const r = await call<{ id: string }>('admin', 'toll_profile_save', { profile: { operator, name: operator, header_signature: sig, mapping: map } }); if (r.ok) setProfile(r.data.id); else setErr(r.message); };
  const run = async () => {
    setErr(null);
    const r = await call<Result>('admin', 'toll_import', { batch: { operator, kind, statement_number: statement || null, total_cents: total ? Math.round(Number(total) * 100) : null, profile_id: profile, document_id: doc?.id ?? null, rows: built(), confirm_difference: true } });
    if (r.ok) { setRes(r.data); ctx.reload(); } else setErr(r.message);
  };
  const attach = async () => {
    const f = await pickDoc(['application/pdf', 'image/jpeg', 'image/png']);
    if (!f) return;
    if (typeof f === 'string') { setErr(f); return; }
    const r = await fn<{ id: string }>('claims.uploadAdminDocument', { file: f, kind: 'toll_ticket_notice', title: `${operator} statement ${statement}`.trim() });
    if (r.ok) setDoc({ id: r.data.id, name: f.name }); else setErr(r.message);
  };
  return (
    <Appear><View testID="toll-import">
      <Small style={{ marginBottom: 12 }}>To check each row beside the file before it is imported, use Read a notice: it takes a CSV, a PDF or a scan.</Small>
      <Button variant="outline" label="Read a notice" onPress={() => ctx.open('/admin/tolls/read')} />
      <Card style={{ marginBottom: 12 }}><H2>1. The statement</H2>
        <Field label="Operator" value={operator} onChangeText={setOperator} />
        <Pick label="Kind" value={kind} onChange={setKind} options={[['toll_invoice', 'Toll statement'], ['ticket', 'Tickets'], ['camera_offence', 'Camera offences'], ['parking', 'Parking']]} />
        <Field label="Statement number" value={statement} onChangeText={setStatement} />
        <Field label="Statement total ($, to check)" value={total} onChangeText={setTotal} keyboardType="decimal-pad" />
        <P>The statement itself (PDF), attached to every notice so the renter can be charged</P>
        <Button variant="outline" label={doc ? 'Choose another file' : 'Choose the statement (PDF, JPEG or PNG)'} disabled={busy} onPress={() => void attach()} />
        {doc ? <Small>Attached: {doc.name}</Small> : null}
        <Button variant="outline" label="CSV file" disabled={busy} onPress={async () => { const f = await pickDoc(['text/csv', 'text/comma-separated-values', 'text/plain']); if (typeof f === 'string') setErr(f); else if (f) await load(textOf(f.b64)); }} />
        <Field label="or paste the CSV text" value={csv} onChangeText={(t) => void load(t)} multiline autoCapitalize="none" autoCorrect={false} />
      </Card>
      {header.length > 0 ? (
        <Card style={{ marginBottom: 12 }}><H2>2. Columns</H2>
          {profile ? <Badge label="saved profile applied" tone="dark" /> : null}
          {header.map((h, i) => (
            <View key={i}>
              <Pick label={h || `Column ${i + 1}`} value={map[String(i)] ?? ''} onChange={(v) => setMap({ ...map, [String(i)]: v })} options={[['', 'Not used'], ...TARGETS]} />
              <Small>{rows[1]?.[i]}</Small>
            </View>))}
          <Button variant="outline" label={`Save this mapping for ${operator}`} disabled={busy} onPress={() => void saveProfile()} />
          <Button label={busy ? 'Importing' : `Import ${rows.length - 1} rows`} busy={busy} disabled={busy} onPress={() => void run()} testID="toll-import-run" />
        </Card>
      ) : null}
      {err ? <Status s={{ ok: false, text: err }} /> : null}
      <Status s={say} />
      {res ? (
        <Card testID="toll-import-result"><H2>3. Result</H2>
          <P>{res.imported} imported, {res.duplicates} duplicates, {res.invalid} not imported. Rows total {money(res.rows_total_cents, { cents: true })}{res.difference_cents ? `, ${money(res.difference_cents, { cents: true })} different from the statement total` : ''}.</P>
          {res.matched ? <Small>Matched: {Object.entries(res.matched).map(([k, v]) => `${k.replace(/_/g, ' ')} ${v}`).join(', ')}.</Small> : null}
          {res.results.filter((r) => r.result !== 'imported').map((r) => <Small key={r.row_no}>Row {r.row_no}: {r.result}{r.reason ? `, ${r.reason}` : ''}</Small>)}
          <Button label="Open the work queue" onPress={() => ctx.open('/admin/tolls')} />
        </Card>
      ) : null}
    </View></Appear>
  );
};
