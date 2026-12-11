// Mirrors web/src/features/tolls/TollReader.tsx: read a notice or a statement (migration 0042). A photo goes to the vision model; a CSV is pasted.
import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { Appear, Button, Card, Field, H2, P, Small } from '@/ui/kit';
import type { ClientComp } from '../types';
import { Pick, Status, Why, askVision, pickDoc, pickPics, textOf, useCall, type Pic } from './_ui';
import { CSV_TARGETS, autoMap, csvLines, headerRow, normalizeTollVision, parseCsv, pickProfile, readText, type Kind, type Profile, type ReadLine, type Rules } from './web';
import type { TextLine } from '../../../../../../web/src/features/tolls/parse.ts';

type Ctx = { profiles: Profile[]; plates: string[]; transponders: string[]; settings: { min_confidence: number; auto_charge: boolean; max_pages: number; vision: boolean };
  vision: { allowed?: boolean; used: number; limit: number } };
type Save = { method: 'csv' | 'pdf_text' | 'vision' | 'manual'; profile_id?: string | null; authority?: string | null; kind: Kind; statement_number?: string | null; account_number?: string | null;
  statement_date?: string | null; due_on?: string | null; total_cents?: number | null; page_count?: number | null; model?: string | null; neurons?: number; problems: string[]; hold?: string[]; lines: ReadLine[] };
type Csv = { rows: string[][]; header: number; map: Record<string, string>; profile: Profile | null; operator: string; kind: Kind; order: Rules['date_order'] };

export const TollReader: ClientComp<{ base: '/admin' | '/staff' }> = ({ p, ctx: screen }) => {
  const { call, fn } = useCall();
  const [ctx, setCtx] = useState<Ctx | null>(null);
  const [pic, setPic] = useState<Pic | null>(null);
  const [profileId, setProfileId] = useState('auto');
  const [steps, setSteps] = useState<string[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [csv, setCsv] = useState<Csv | null>(null);
  useEffect(() => { void fn<Ctx>('claims.tollReadContext').then((r) => (r.ok ? setCtx(r.data) : setErr(r.message))); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const say = (s: string) => setSteps((x) => [...x, s]);
  const textProfiles = (ctx?.profiles ?? []).filter((x) => x.source === 'pdf_text');
  const hasFile = !!pic;
  const isCsv = !!pic && (/\.csv$/i.test(pic.name) || pic.type === 'text/csv');
  const isPdf = !!pic && (pic.type === 'application/pdf' || /\.pdf$/i.test(pic.name));
  const fileName = pic?.name ?? null;
  const choose = (f: Pic, first?: string) => { setPic(f); setCsv(null); setSteps(first ? [first] : []); setErr(null); };

  async function save(docId: string | null, s: Save) {
    say('Saving what was read');
    const r = await fn<{ id: string }>('claims.tollReadSave', { p: { ...s, document_id: docId, file_name: fileName, mime_type: pic?.type || null } });
    if (!r.ok) throw new Error(r.message);
    screen.open(`${p.base}/tolls/read/${r.data.id}`);
  }
  async function vision(pages: Array<() => string>, fallbackKind: Kind, mime = 'image/jpeg'): Promise<Save> {
    const lines: ReadLine[] = []; const problems: string[] = [];
    let head: Partial<Save> = {}; let model: string | null = null; let neurons = 0;
    if (!ctx!.settings.vision) return { method: 'manual', kind: fallbackKind, problems: ['Reading with the vision model is off in Program settings: type the lines beside the notice'], lines: [] };
    for (let i = 0; i < pages.length; i++) {
      say(`Reading page ${i + 1} of ${pages.length} with the vision model`);
      const img = pages[i]!();
      const r = img ? await askVision(fn, 'toll_read', img, mime) : { ok: false as const, message: 'this page is a scan the phone could not take apart: take a photo of it' };
      if (!r.ok) { problems.push(`Page ${i + 1} was not read: ${r.message}`); if (r.reason === 'off' || r.reason === 'quota') break; continue; }
      model = r.model; neurons += r.neurons;
      const v = normalizeTollVision(r.data, { page: i + 1, plates: ctx!.plates, fallbackKind });
      problems.push(...v.problems.map((x) => `Page ${i + 1}: ${x}`));
      lines.push(...v.lines);
      head = { authority: head.authority ?? v.authority, kind: head.kind ?? v.kind, statement_number: head.statement_number ?? v.statement_number,
        account_number: head.account_number ?? v.account_number, due_on: head.due_on ?? v.due_on, total_cents: head.total_cents ?? v.total_cents };
    }
    if (!lines.length && !model) return { method: 'manual', kind: fallbackKind, problems: [...problems, 'Type the lines beside the notice'], lines: [] };
    return { method: 'vision', kind: head.kind ?? fallbackKind, authority: head.authority ?? null, statement_number: head.statement_number ?? null, account_number: head.account_number ?? null,
      due_on: head.due_on ?? null, total_cents: head.total_cents ?? null, page_count: pages.length, model, neurons, problems, lines };
  }
  async function read() {
    if (!hasFile || !ctx) return;
    setBusy(true); setErr(null); setSteps([]);
    try {
      if (isCsv) {
        const rows = parseCsv(textOf(pic!.b64));
        // 5140: the header is the row that names the columns (a 407 ETR download has the account's details above it)
        const found = headerRow(rows);
        const header = found < 0 ? 0 : found;
        if (rows.length - header < 2) throw new Error('The CSV file has no rows under its header.');
        const sig = rows[header]!.map((h) => h.trim().toLowerCase()).join('|');
        const saved = ctx.profiles.find((x) => x.source === 'csv' && x.header_signature === sig) ?? null;
        const map: Record<string, string> = saved?.mapping ? { ...saved.mapping } : autoMap(rows[header]!);
        setCsv({ rows, header, map, profile: saved, operator: saved?.operator ?? '407 ETR', kind: 'toll_invoice', order: (saved?.date_format as Rules['date_order']) ?? 'auto' });
        say(saved ? `The saved column mapping for ${saved.operator} was applied: check it, then read the rows` : 'Match each column, then read the rows');
        setBusy(false);
        return;
      }
      say('Storing the file');
      const doc = await fn<{ id: string }>('claims.uploadNotice', { file: pic, title: pic!.name });
      if (!doc.ok) throw new Error(doc.message);
      const chosen = profileId === 'auto' ? null : textProfiles.find((x) => x.id === profileId) ?? null;
      if (isPdf) {
        say('Opening the PDF');
        // the text of the PDF is read on the server with pdf.js, the library the website runs in the browser
        const rd = await fn<{ lines: TextLine[]; chars: number; pages: number; scans: Array<string | null> }>('claims.pdfRead', { file: pic, maxPages: 40 });
        if (!rd.ok) throw new Error(rd.message);
        const t = rd.data;
        const pages = Array.from({ length: Math.min(t.pages, ctx.settings.max_pages) }, (_, i) => () => t.scans[i] ?? '');
        if (t.chars >= 80) {
          const profile = chosen ?? pickProfile(t.lines.map((l) => l.text).join('\n'), textProfiles);
          say(`The PDF has text: reading it with the profile "${profile?.name ?? 'none'}"`);
          const r = readText(t.lines, profile, { plates: ctx.plates, transponders: ctx.transponders });
          if (r.lines.length) {
            await save(doc.data.id, { method: 'pdf_text', profile_id: profile?.id ?? null, authority: r.authority, kind: r.kind, statement_number: r.statement_number, account_number: r.account_number,
              statement_date: r.statement_date, due_on: r.due_on, total_cents: r.total_cents, page_count: t.pages,
              problems: [...r.problems, ...r.statement_fees.map((f) => `Not a trip, left out: ${f.text}`)], hold: r.hold, lines: r.lines });
            return;
          }
          say('No lines were found in the text: trying the vision model');
        } else say('This PDF has no text layer (a scan)');
        await save(doc.data.id, await vision(pages, chosen?.notice_kind ?? 'fine'));
        return;
      }
      await save(doc.data.id, await vision([() => pic!.b64], chosen?.notice_kind ?? 'fine', pic!.type));
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'The file could not be read.');
      setBusy(false);
    }
  }
  async function readCsv() {
    if (!csv || !ctx || !pic) return;
    setBusy(true); setErr(null);
    try {
      say('Storing the file');
      const doc = await fn<{ id: string }>('claims.uploadNotice', { file: pic, title: pic!.name });
      if (!doc.ok) throw new Error(doc.message);
      const r = csvLines(csv.rows, csv.map, { kind: csv.kind, authority: csv.operator, dateOrder: csv.order, plates: ctx.plates, amountUnit: csv.profile?.amount_unit, header: csv.header });
      if (!r.lines.length) throw new Error('No row with a date and a charge was found: check the columns.');
      await save(doc.data.id, { method: 'csv', profile_id: csv.profile?.id ?? null, authority: csv.operator, kind: csv.kind, problems: r.problems, hold: r.hold, lines: r.lines });
    } catch (e) { setErr(e instanceof Error ? e.message : 'The file could not be read.'); setBusy(false); }
  }
  return (
    <Appear><View testID="toll-reader">
      <Card style={{ marginBottom: 12 }}><H2>The notice or statement</H2>
        <P>A PDF with text is read from its text with the issuer&apos;s reading profile. A scan or a photo is read by the vision model{ctx ? ` (${ctx.vision.used.toLocaleString('en-CA')} of ${ctx.vision.limit.toLocaleString('en-CA')} neurons used today)` : ''}. A CSV uses its column mapping. You check every line beside the file before anything is imported.</P>
        <Button variant="outline" label="File (PDF, JPEG, PNG or CSV, under 15 MB)" disabled={busy} testID="toll-read-file" onPress={async () => {
          const f = await pickDoc(['application/pdf', 'image/jpeg', 'image/png', 'text/csv', 'text/comma-separated-values']);
          if (typeof f === 'string') setErr(f); else if (f) choose(f);
        }} />
        <Button variant="ghost" label="Take a screenshot" disabled={busy} testID="toll-read-shot" onPress={async () => {
          const f = (await pickPics({ quality: 0.85 }))[0];
          if (f) { const name = `screenshot-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.${f.type === 'image/png' ? 'png' : 'jpg'}`; choose({ ...f, name }, `Screenshot ready: ${name}`); }
        }} />
        <Button variant="ghost" label="Take a photo" disabled={busy} testID="toll-read-photo" onPress={async () => { const f = (await pickPics({ camera: true, quality: 0.85 }))[0]; if (f) choose(f, `Photo ready: ${f.name}`); }} />
        <Small>{pic ? `File: ${pic.name}` : 'or choose a screenshot from your photos'}</Small>
        <Pick label="Reading profile" value={profileId} onChange={setProfileId} disabled={busy} options={[['auto', 'Find it from the text'], ...textProfiles.map((x) => [x.id, x.name] as [string, string])]} />
        <Button label={busy ? 'Reading' : 'Read it'} busy={busy} disabled={!hasFile || !ctx || busy} onPress={() => void read()} testID="toll-read-run" />
        <Why why={(!hasFile || !ctx) ? (!hasFile ? 'Choose the file first' : 'Wait for the page to finish loading') : null} />
      </Card>
      {csv ? (
        <Card style={{ marginBottom: 12 }}><H2>Columns</H2>
          <Field label="Issuer" value={csv.operator} onChangeText={(v) => setCsv({ ...csv, operator: v })} />
          <Pick label="Kind" value={csv.kind} onChange={(v) => setCsv({ ...csv, kind: v as Kind })} options={[['toll_invoice', 'Tolls'], ['ticket', 'Tickets'], ['camera_offence', 'Camera offences'], ['parking', 'Parking']]} />
          <Pick label="Dates are written" value={(csv.order ?? 'auto') as string} onChange={(v) => setCsv({ ...csv, order: v as Rules['date_order'] })} options={[['auto', 'Find out from the dates'], ['ymd', 'Year, month, day'], ['mdy', 'Month, day, year'], ['dmy', 'Day, month, year']]} />
          {csv.rows[csv.header]!.map((h, i) => (
            <View key={i}>
              <Pick label={h || `Column ${i + 1}`} value={csv.map[String(i)] ?? ''} onChange={(v) => setCsv({ ...csv, map: { ...csv.map, [String(i)]: v } })} options={[['', 'Not used'], ...CSV_TARGETS]} />
              <Small>{csv.rows[csv.header + 1]?.[i]}</Small>
            </View>))}
          <Button variant="ghost" label="Save this mapping" disabled={busy} onPress={async () => {
            const sig = csv.rows[csv.header]!.map((h) => h.trim().toLowerCase()).join('|');
            const r = await call<{ id: string }>('admin', 'toll_profile_save', { profile: { operator: csv.operator, name: csv.operator, header_signature: sig, mapping: csv.map, date_format: csv.order } });
            say(r.ok ? `Mapping saved for ${csv.operator}` : r.message);
          }} />
          <Button label={`Read ${csv.rows.length - csv.header - 1} rows`} disabled={busy} onPress={() => void readCsv()} testID="toll-read-csv" />
        </Card>
      ) : null}
      {steps.length > 0 ? <View testID="toll-read-steps">{steps.map((s, i) => <Small key={i}>{i + 1}. {s}</Small>)}</View> : null}
      {err ? <Status s={{ ok: false, text: err }} /> : null}
    </View></Appear>
  );
};
