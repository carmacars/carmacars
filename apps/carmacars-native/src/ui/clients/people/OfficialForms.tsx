// Mirrors features/official-forms/OfficialForms.tsx: the official ServiceOntario PDFs and what goes in each field.
// Reading a PDF's fields, uploading one and the filled preview need a PDF file picker and pdf-lib, which the app does not
// have: the mapping, its history and the "use for owners" check work in full.
import { useMemo, useState } from 'react';
import { Text, View } from 'react-native';
import { Badge, Button, Card, Check, Field, H3, Row, Small } from '@/ui/kit';
import { space, type } from '@/theme';
import type { ClientComp } from '../types';
import { Choice, Disclosure, Label, MsgLine, useBusy, usePeopleFn, type Msg } from './bits';
import { whenToronto } from './rules';

type Spec = { source?: string; type?: 'text' | 'checkbox' | 'signature' | 'dropdown' | 'radio'; transform?: string; when?: string; required?: boolean; box?: unknown };
type PdfField = { name: string; type: string; options?: string[]; page?: number; rect?: [number, number, number, number]; label?: string };
type Tpl = { id: string; version: string; kind?: 'acroform' | 'overlay' | 'generated'; notes?: string | null; title: string | null; file_key: string | null; file_name: string | null; page_count: number | null; field_names: PdfField[]; field_map: Record<string, Spec | string>; verified: boolean; verified_at: string | null; verified_by_name: string | null };
type MapSave = { id: string; saved_at: string; verified: boolean; note: string | null; by: string | null; fields: number; field_map: Record<string, Spec | string> };
type FormsData = { forms: Array<{ form_code: string; current: Tpl | null; versions: number; fills: { pdf: number; data_sheet: number }; history?: MapSave[]; official?: boolean }>; sources: Array<{ path: string; label: string; section: string }>; transforms: string[]; vehicles: Array<{ id: string; name: string; owner: string }>; can_upload?: boolean };
const TRANSFORM: Record<string, string> = { upper: 'CAPITALS', lower: 'lower case', postal: 'Postal code (A1A 1A1)', phone: 'Phone ((416) 555-0100)', yesno: 'Yes or No', 'date:YYYY-MM-DD': 'Date 2026-10-14', 'date:DD/MM/YYYY': 'Date 14/10/2026', 'date:MM/DD/YYYY': 'Date 10/14/2026', 'date:YYYY': 'Year only', 'date:MM': 'Month only', 'date:DD': 'Day only' };
const spec = (s: Spec | string | undefined): Spec => (typeof s === 'string' ? { source: s } : s ?? {});

function Mapping({ code, t, d, history, path, reload }: { code: string; t: Tpl; d: FormsData; history: MapSave[]; path: string; reload: () => void }) {
  const fn = usePeopleFn();
  const { busy, run } = useBusy();
  const [map, setMap] = useState<Record<string, Spec>>(() => Object.fromEntries(t.field_names.map((f) => [f.name, t.kind === 'overlay' && f.rect && f.page ? { ...spec(t.field_map[f.name]), box: { page: f.page, rect: f.rect } } : spec(t.field_map[f.name])])));
  const [note, setNote] = useState('');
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
      <MsgLine m={msg} />
      {history.length > 0 ? (
        <Disclosure title={`Earlier mappings (${history.length} saved)`} testID={`form-history-${code}`}>
          {history.map((h) => (
            <View key={h.id} style={{ marginBottom: space.sm }}>
              <Small>{whenToronto(h.saved_at)}, {h.by ?? 'CarmaCars'}: {h.fields} field{h.fields === 1 ? '' : 's'}{h.verified ? ', in use for owners' : ''}{h.note ? `. ${h.note}` : ''}</Small>
              <Button label="Load" variant="ghost" onPress={() => { load(h); setMsg({ ok: true, text: 'Loaded on screen: save it to use it again.' }); }} />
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
          {d.can_upload !== false ? <View><Label>Upload the official fillable PDF</Label><Small>Choose the PDF on the website: the app cannot pick a PDF file yet.</Small></View> : null}
          {official && t!.field_names.length > 0 ? <Disclosure title="Fields and what goes in them" open={!t!.verified}><Mapping key={t!.id} code={f.form_code} t={t!} d={d} history={f.history ?? []} path={path} reload={ctx.reload} /></Disclosure> : null}
        </Card>);
    })}
  </View>
);
