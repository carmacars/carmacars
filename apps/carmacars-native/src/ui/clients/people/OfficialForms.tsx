// Mirrors features/official-forms/OfficialForms.tsx (and FormReview.tsx inside it): the official ServiceOntario PDFs and
// what goes in each field. The PDF is picked on the phone; its fields are read and the form is filled by the website's own
// fill.ts (people.uploadFormTemplate, people.formTemplatePreview), and the filled form is drawn here (react-native-pdf).
import { useMemo, useState } from 'react';
import { Modal, ScrollView, Text, View } from 'react-native';
import Pdf from 'react-native-pdf';
import { cacheFile, shareFile } from '../claims/_ui';
import { Badge, Button, Card, Check, Field, H3, Row, Small } from '@/ui/kit';
import { color, space, type } from '@/theme';
import type { ClientComp } from '../types';
import { Choice, Disclosure, Label, MsgLine, pickPdf, useBusy, usePeopleFn, usePeopleUpload, type Msg } from './bits';
import { whenToronto } from './rules';

type Spec = { source?: string; type?: 'text' | 'checkbox' | 'signature' | 'dropdown' | 'radio'; transform?: string; when?: string; required?: boolean; box?: unknown };
type PdfField = { name: string; type: string; options?: string[]; page?: number; rect?: [number, number, number, number]; label?: string };
type Tpl = { id: string; version: string; kind?: 'acroform' | 'overlay' | 'generated'; notes?: string | null; title: string | null; file_key: string | null; file_name: string | null; page_count: number | null; field_names: PdfField[]; field_map: Record<string, Spec | string>; verified: boolean; verified_at: string | null; verified_by_name: string | null };
type MapSave = { id: string; saved_at: string; verified: boolean; note: string | null; by: string | null; fields: number; field_map: Record<string, Spec | string> };
type FormsData = { forms: Array<{ form_code: string; current: Tpl | null; versions: number; fills: { pdf: number; data_sheet: number }; history?: MapSave[]; official?: boolean }>; sources: Array<{ path: string; label: string; section: string }>; transforms: string[]; vehicles: Array<{ id: string; name: string; owner: string }>; can_upload?: boolean };
const TRANSFORM: Record<string, string> = { upper: 'CAPITALS', lower: 'lower case', postal: 'Postal code (A1A 1A1)', phone: 'Phone ((416) 555-0100)', yesno: 'Yes or No', 'date:YYYY-MM-DD': 'Date 2026-10-14', 'date:DD/MM/YYYY': 'Date 14/10/2026', 'date:MM/DD/YYYY': 'Date 10/14/2026', 'date:YYYY': 'Year only', 'date:MM': 'Month only', 'date:DD': 'Day only' };
const spec = (s: Spec | string | undefined): Spec => (typeof s === 'string' ? { source: s } : s ?? {});

type Filled = { b64: string; filled: string[]; missing: string[]; byHand: string[]; xfaOnly: boolean; values: Record<string, string | null>; field_map: Record<string, Spec> };

function Upload({ code, reload }: { code: string; reload: () => void }) {
  const up = usePeopleUpload();
  const { busy, run } = useBusy();
  const [msg, setMsg] = useState<Msg>(null);
  const choose = () => void run(async () => {
    setMsg(null);
    const f = await pickPdf(30_000_000, 'That file is too large to send.');
    if (!f) return;
    if (typeof f === 'string') { setMsg({ ok: false, text: f }); return; }
    const r = await up<{ fields: number; pages: number }>('uploadFormTemplate', { form_code: code }, f);
    if (!r.ok) { setMsg({ ok: false, text: r.message || 'The PDF could not be read.' }); return; }
    setMsg({ ok: true, text: `Read ${r.data.fields} fields on ${r.data.pages} page${r.data.pages === 1 ? '' : 's'}. Choose what goes in each one below.` });
    reload();
  });
  return (
    <View style={{ marginBottom: space.md }}>
      <Label>Upload the official fillable PDF</Label>
      <Button label={busy ? 'Reading the PDF' : 'Choose the PDF'} variant="outline" busy={busy} onPress={choose} testID={`form-upload-${code}`} />
      {msg ? <Small style={{ color: msg.ok ? color.ink : color.red }}>{msg.text}</Small> : null}
    </View>
  );
}

/** The filled form, page by page (the website's FormReview pop-up and its preview pages). */
function FilledPages({ uri, label }: { uri: string; label: string }) {
  const [w, setW] = useState(0);
  const [n, setN] = useState(1);
  return (
    <View onLayout={(e) => setW(e.nativeEvent.layout.width)}>
      {w > 0 ? Array.from({ length: Math.min(n, 6) }, (_, i) => (
        <View key={i} accessibilityLabel={`${label}, page ${i + 1}, filled`} style={{ width: w, height: w * 1.294, marginBottom: space.sm }}>
          <Pdf source={{ uri }} page={i + 1} singlePage fitPolicy={0} style={{ width: w, height: w * 1.294 }} onLoadComplete={(c) => { if (i === 0) setN(c); }} />
        </View>)) : null}
    </View>
  );
}

function FormReview({ code, templateId, fieldMap, vehicles, reload }: { code: string; templateId: string; fieldMap: Record<string, Spec | string>; vehicles: Array<{ id: string; name: string; owner: string }>; reload: () => void }) {
  const fn = usePeopleFn();
  const [open, setOpen] = useState(false);
  const [vehicle, setVehicle] = useState(vehicles[0]?.id ?? '');
  const [shown, setShown] = useState<{ uri: string; filled: number; missing: string[]; empty: string[]; byHand: number; xfaOnly: boolean } | null>(null);
  const [msg, setMsg] = useState<Msg>(null);
  const [loading, setLoading] = useState(false);
  const { busy, run } = useBusy();
  const tid = `form-review-${code}`;
  const load = async (v: string) => {
    setLoading(true); setShown(null); setMsg(null);
    try {
      if (!v) throw new Error('Add a car first: the sample is the form filled for one of the cars.');
      const r = await fn<Filled>('formTemplatePreview', { template: templateId, vehicle: v });
      if (!r.ok) throw new Error(r.code === 'not_found' ? 'The official PDF could not be opened.' : r.message);
      const d = r.data;
      const empty = Object.entries(d.values).filter(([k, x]) => (x === null || x === '') && d.field_map[k]?.type !== 'signature').map(([k]) => k);
      setShown({ uri: await cacheFile({ name: `${code}-review.pdf`, b64: d.b64 }), filled: d.filled.length, missing: d.missing, empty, byHand: d.byHand.length, xfaOnly: d.xfaOnly });
    } catch (e) { setMsg({ ok: false, text: e instanceof Error ? e.message : 'The sample could not be made.' }); } finally { setLoading(false); }
  };
  const verify = () => void run(async () => {
    const r = await fn<{ refilled: number }>('formTemplateMap', { template: templateId, field_map: fieldMap, verify: true, refresh: ['/admin/settings/forms', '/admin'] });
    if (!r.ok) { setMsg({ ok: false, text: r.message }); return; }
    setMsg({ ok: true, text: `Checked and in use: ${r.data.refilled} owner form(s) filled again from the official PDF.` });
    reload();
  });
  return (
    <>
      <Button label="Review and check" onPress={() => { setOpen(true); void load(vehicle); }} testID={tid} />
      <Modal visible={open} animationType="slide" onRequestClose={() => setOpen(false)}>
        <ScrollView testID={`${tid}-dialog`} contentContainerStyle={{ padding: space.lg, paddingTop: space.xl }}>
          <H3>Check {code}, filled for a car</H3>
          <Small style={{ marginVertical: space.sm }}>Read each value against the form. Only the empty text boxes are filled; the form is otherwise exactly as ServiceOntario publishes it, and it is ticked and signed by hand, in ink. If the values are right, press "Checked: use for owners": owners then get the official form instead of the data sheet.</Small>
          {vehicles.length > 1 ? <Choice label="Car" value={vehicle} onChange={(v) => { setVehicle(v); void load(v); }} options={vehicles.map((v) => ({ v: v.id, l: `${v.name} (${v.owner})` }))} /> : null}
          {loading ? <Small>Filling the form</Small> : null}
          {shown ? (
            <View testID={`${tid}-sample`}>
              <Small>{shown.filled} text box(es) filled.{shown.byHand ? ` ${shown.byHand} box(es) to tick or sign by hand at the counter.` : ''}{shown.empty.length ? ` Empty for this car: ${shown.empty.join(', ')}.` : ''}{shown.missing.length ? ` Not in the PDF: ${shown.missing.join(', ')}.` : ''}</Small>
              {shown.xfaOnly ? <Small>This is an Adobe form: download the preview and open it in Adobe Acrobat Reader to read the values in place.</Small> : <FilledPages uri={shown.uri} label={code} />}
            </View>) : null}
          <MsgLine m={msg} />
          <Row style={{ flexWrap: 'wrap' }}>
            {!msg?.ok ? <Button label="Checked: use for owners" busy={busy} disabled={loading || !shown} hint={!shown ? 'Wait for the filled form to show, then check it first' : undefined} onPress={verify} testID={`${tid}-verify`} /> : null}
            <Button label={msg?.ok ? 'Close' : 'Not yet'} variant="ghost" onPress={() => setOpen(false)} />
          </Row>
        </ScrollView>
      </Modal>
    </>
  );
}

function Mapping({ code, t, d, history, path, reload }: { code: string; t: Tpl; d: FormsData; history: MapSave[]; path: string; reload: () => void }) {
  const fn = usePeopleFn();
  const { busy, run } = useBusy();
  const [map, setMap] = useState<Record<string, Spec>>(() => Object.fromEntries(t.field_names.map((f) => [f.name, t.kind === 'overlay' && f.rect && f.page ? { ...spec(t.field_map[f.name]), box: { page: f.page, rect: f.rect } } : spec(t.field_map[f.name])])));
  const [note, setNote] = useState('');
  const [vehicle, setVehicle] = useState(d.vehicles[0]?.id ?? '');
  const [msg, setMsg] = useState<Msg>(null);
  const sections = useMemo(() => [...new Set(d.sources.map((s) => s.section))], [d.sources]);
  const yesNo = d.sources.filter((s) => /\(yes or no\)/.test(s.label));
  const cleaned = () => Object.fromEntries(Object.entries(map).filter(([, s]) => s.type === 'signature' || s.source).map(([k, s]) => [k, Object.fromEntries(Object.entries(s).filter(([, v]) => v !== undefined && v !== '' && v !== false))]));
  const mapped = Object.keys(cleaned()).length;
  const load = (h: MapSave) => setMap(Object.fromEntries(t.field_names.map((f) => [f.name, spec(h.field_map[f.name])])));
  const save = (verify: boolean) => void run(async () => {
    const r = await fn<{ refilled: number }>('formTemplateMap', { template: t.id, field_map: cleaned(), verify, note: note.trim() || undefined, refresh: [path] });
    if (r.ok) setNote('');
    setMsg(r.ok ? { ok: true, text: verify ? `Checked and in use: ${r.data.refilled} owner form(s) filled again from it.` : 'Mapping saved. Owners keep the data sheet until you use it for owners.' } : { ok: false, text: r.message });
    if (r.ok) reload();
  });
  // r35: the mapping on screen, saved or not, for a real car or the sample car (made-up values)
  const preview = () => void run(async () => {
    setMsg(null);
    const r = await fn<Filled>('formTemplatePreview', { template: t.id, vehicle, field_map: cleaned() });
    if (!r.ok) { setMsg({ ok: false, text: r.code === 'not_found' ? 'The PDF could not be opened.' : r.message }); return; }
    const out = r.data;
    await shareFile(await cacheFile({ name: `${code}-preview.pdf`, b64: out.b64 }), 'application/pdf');
    setMsg({ ok: true, text: `Preview downloaded: ${out.filled.length} text box(es) filled${out.byHand.length ? `, ${out.byHand.length} to tick or sign by hand` : ''}${out.missing.length ? `; not found in the PDF: ${out.missing.join(', ')}` : ''}.${out.xfaOnly ? ' An Adobe form: open it in Adobe Acrobat Reader.' : ''}` });
  });
  return (
    <View testID={`form-map-${code}`}>
      {t.field_names.map((f) => {
        const s = map[f.name] ?? {};
        const set = (x: Partial<Spec>) => setMap({ ...map, [f.name]: { ...s, ...x } });
        const sig = s.type === 'signature';
        return (
          <View key={f.name} style={{ marginBottom: space.md }}>
            <Text style={[type.label]}>{f.name}</Text><Small>{f.type}{f.page ? `, page ${f.page}` : ''}</Small>
            <Disclosure title={sig ? 'Signed here by hand, in ink' : s.source ? d.sources.find((x) => x.path === s.source)?.label ?? s.source : 'What goes in it: leave empty'} testID={`map-${f.name}`}>
              <Choice value={sig ? '@signature' : s.source ?? ''} onChange={(v) => set(v === '@signature' ? { type: 'signature', source: undefined } : { source: v || undefined, type: f.type === 'checkbox' ? 'checkbox' : f.type === 'dropdown' ? 'dropdown' : f.type === 'radio' ? 'radio' : 'text' })}
                options={[{ v: '', l: 'Leave empty' }, ...((f.type === 'signature' || f.type === 'text') ? [{ v: '@signature', l: 'Signed here by hand, in ink' }] : [])]} />
              {sections.map((sec) => (
                <Disclosure key={sec} title={sec}>
                  <Choice value={s.source ?? ''} onChange={(v) => set({ source: v, type: f.type === 'checkbox' ? 'checkbox' : f.type === 'dropdown' ? 'dropdown' : f.type === 'radio' ? 'radio' : 'text' })} options={d.sources.filter((x) => x.section === sec).map((x) => ({ v: x.path, l: x.label }))} />
                </Disclosure>))}
            </Disclosure>
            {!sig && f.type !== 'checkbox' ? <Choice label={`Format of ${f.name}`} value={s.transform ?? ''} onChange={(v) => set({ transform: v || undefined })} options={[{ v: '', l: 'As it is' }, ...d.transforms.map((x) => ({ v: x, l: TRANSFORM[x] ?? x }))]} /> : null}
            {!sig ? <Choice label={`Condition for ${f.name}`} value={s.when ?? ''} onChange={(v) => set({ when: v || undefined })} options={[{ v: '', l: 'Always' }, ...yesNo.map((x) => ({ v: x.path, l: x.label.replace(/ \(yes or no\)/, '') }))]} /> : null}
            {!sig ? <Check label={`${f.name} is needed`} on={!!s.required} onChange={(on) => set({ required: on || undefined })} /> : null}
          </View>);
      })}
      <Small>{mapped} of {t.field_names.length} fields filled from the records. A needed field left empty keeps the owner's form waiting, with the reason.</Small>
      <Field label="What you changed (kept with this mapping)" value={note} onChangeText={setNote} maxLength={300} testID={`form-note-${code}`} />
      <Row style={{ flexWrap: 'wrap' }}>
        <Button label="Save the mapping" variant="outline" onPress={() => save(false)} disabled={busy} testID={`form-save-${code}`} />
        <Button label={t.verified ? 'Save and keep in use' : 'Checked: use for owners'} onPress={() => save(true)} busy={busy} disabled={!mapped} hint={!mapped ? 'Match the columns first' : undefined} testID={`form-verify-${code}`} />
      </Row>
      {d.vehicles.length > 0 ? (
        <View>
          <Choice label="Preview with" value={vehicle} onChange={setVehicle} options={d.vehicles.map((v) => ({ v: v.id, l: `${v.name} (${v.owner})` }))} />
          <Button label="Download a filled preview" variant="outline" disabled={busy || !vehicle} hint={!vehicle ? 'Choose the car first' : undefined} onPress={preview} testID={`form-preview-${code}`} />
        </View>) : null}
      <MsgLine m={msg} />
      {history.length > 0 ? (
        <Disclosure title={`Earlier mappings (${history.length} saved)`} testID={`form-history-${code}`}>
          {history.map((h) => (
            <View key={h.id} style={{ marginBottom: space.sm }}>
              <Small>{whenToronto(h.saved_at)}, {h.by ?? 'CarmaCars'}: {h.fields} field{h.fields === 1 ? '' : 's'}{h.verified ? ', in use for owners' : ''}{h.note ? `. ${h.note}` : ''}</Small>
              <Button label="Load" variant="outline" onPress={() => { load(h); setMsg({ ok: true, text: 'Loaded on screen: preview it, then save it to use it again.' }); }} />
            </View>))}
        </Disclosure>) : null}
    </View>
  );
}

export const OfficialForms: ClientComp<{ d: FormsData; path?: string }> = ({ p: { d, path = '/admin/settings/forms' }, ctx }) => (
  <View testID="official-forms">
    <Small style={{ marginBottom: space.md }}>Until a form's official PDF is uploaded, mapped and checked, owners get a data sheet with every value to copy onto the form. Upload the fillable PDF from ServiceOntario, choose what goes in each field, download a preview for one car, then use it for owners. Only the form's empty text boxes are filled; the PDF is otherwise kept exactly as published, and its checkboxes and signatures are done by hand, in ink.</Small>
    {d.forms.map((f) => {
      const t = f.current; const official = !!t?.file_key;
      const inUse = !!t?.verified && official && f.official !== false;
      return (
        <Card key={f.form_code} testID={`form-${f.form_code}`}>
          <Row style={{ justifyContent: 'space-between', flexWrap: 'wrap' }}>
            <H3>{f.form_code}{t?.title && !t.title.startsWith(f.form_code) ? `: ${t.title}` : t?.title ? `: ${t.title.slice(f.form_code.length).trim()}` : ''}</H3>
            <Badge tone={inUse ? 'dark' : official ? 'red' : 'muted'} label={inUse ? 'Official PDF in use' : t?.verified && official ? 'Not the publisher\'s PDF: data sheet in use' : official ? 'Mapping to check' : 'Data sheet in use'} />
          </Row>
          <Small style={{ marginVertical: space.sm }}>{official ? `${t!.file_name ?? 'PDF'}, ${t!.field_names.length} fields${t!.page_count ? ` on ${t!.page_count} page(s)` : ''}, version ${t!.version}` : 'No official PDF yet.'}{t?.verified_at ? ` Checked by ${t.verified_by_name ?? 'an Admin'}.` : ''} Owners now: {f.fills.pdf} with the official PDF, {f.fills.data_sheet} with the data sheet.</Small>
          {official && t!.kind === 'overlay' ? <View testID={`form-overlay-${f.form_code}`}><Small>A laid-out copy of an Adobe form, no longer used: owners get the data sheet until the publisher's PDF is stored (the forms-fetch workflow).</Small></View> : null}
          {official && t!.notes ? <Small>{t!.notes}</Small> : null}
          {official && !t!.verified && t!.kind !== 'overlay' && t!.field_names.length > 0 ? <FormReview code={f.form_code} templateId={t!.id} fieldMap={t!.field_map} vehicles={d.vehicles} reload={ctx.reload} /> : null}
          {d.can_upload !== false ? <Upload code={f.form_code} reload={ctx.reload} /> : null}
          {official && t!.field_names.length > 0 ? <Disclosure title="Fields and what goes in them" open={!t!.verified}><Mapping key={t!.id} code={f.form_code} t={t!} d={d} history={f.history ?? []} path={path} reload={ctx.reload} /></Disclosure> : null}
        </Card>);
    })}
  </View>
);
