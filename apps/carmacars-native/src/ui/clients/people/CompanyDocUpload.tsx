// Mirrors features/admin/company-documents/CompanyDocUpload.tsx: add a document, or its next version. The PDF is picked on
// the phone and sent with the form through portal.upload (it reaches companyDocumentSave as the form's file).
import { useState } from 'react';
import { View } from 'react-native';
import { Button, Check, Field, Row, Small } from '@/ui/kit';
import { space } from '@/theme';
import type { ClientComp } from '../types';
import { Choice, Label, MsgLine, pickPdf, useBusy, usePeopleFn, usePeopleUpload, type Msg, type Picked } from './bits';
import type { CompanyDocAdmin } from './rules';

type Signer = { user_id: string; role_label: string; name?: string };
export const CompanyDocUpload: ClientComp<{ kinds?: Array<{ key: string; label: string }>; admins: CompanyDocAdmin[]; document?: string; title?: string; signable?: boolean; pdfSign?: boolean; signers?: Array<{ user_id: string; role_label: string }>; testId: string }> = ({ p, ctx }) => {
  const fn = usePeopleFn();
  const up = usePeopleUpload();
  const { busy, run } = useBusy();
  const [file, setFile] = useState<Picked | null>(null);
  const initial = p.signers ?? [];
  const [open, setOpen] = useState(!p.document);
  const [mode, setMode] = useState<'pdf' | 'pdfsign' | 'text'>(p.pdfSign || !p.document ? 'pdfsign' : p.signable ? 'text' : 'pdf');
  const [signers, setSigners] = useState<Signer[]>(initial.length || p.document ? initial : p.admins.map((a) => ({ user_id: a.id, role_label: 'Signer' })));
  const [name, setName] = useState(p.title ?? '');
  const [kind, setKind] = useState(p.kinds?.[0]?.key ?? '');
  const [body, setBody] = useState('');
  const [notes, setNotes] = useState('');
  const [note, setNote] = useState('');
  const [msg, setMsg] = useState<Msg>(null);
  const id = p.testId;
  const toggle = (uid: string, on: boolean) => setSigners((x) => (on ? [...x, { user_id: uid, role_label: '' }] : x.filter((s) => s.user_id !== uid)));
  const send = () => void run(async () => {
    setMsg(null);
    const values = { document: p.document, mode, kind, title: name, notes, note, body_md: mode === 'text' ? body : undefined,
      signers: signers.map((s) => ({ user_id: s.user_id, role_label: s.role_label.trim() || 'Signer', ...(s.name?.trim() ? { name: s.name.trim() } : {}) })) };
    const r = mode !== 'text' && file ? await up<{ document: string; version: number; file_kind?: string }>('companyDocumentSave', values, file)
      : await fn<{ document: string; version: number; file_kind?: string }>('companyDocumentSave', values);
    if (!r.ok) { setMsg({ ok: false, text: r.message }); return; }
    if (r.data.file_kind === 'signable' || (!p.document && kind === 'partner_rental_agreement')) { ctx.open(`/admin/company-documents/${r.data.document}`); return; }
    setMsg({ ok: true, text: `Saved as version ${r.data.version}.` });
    if (p.document) setOpen(false);
    ctx.reload();
  });
  if (!open) return <Button label="New version" variant="outline" onPress={() => setOpen(true)} testID={id} />;
  return (
    <View testID={`${id}-form`}>
      {!p.document ? (
        <>
          <Choice label="Kind" value={kind} options={(p.kinds ?? []).map((k) => ({ v: k.key, l: k.label }))} onChange={setKind} testID={`${id}-kind`} />
          <Field label="Title" value={name} onChangeText={setName} maxLength={120} testID={`${id}-title`} />
        </>) : null}
      <Label>What it is</Label>
      <Check label="A PDF to keep" on={mode === 'pdf'} onChange={() => setMode('pdf')} testID={`${id}-mode-pdf`} />
      <Check label="A PDF to sign: the site finds where to sign" on={mode === 'pdfsign'} onChange={() => setMode('pdfsign')} testID={`${id}-mode-pdfsign`} />
      <Check label="A text to sign in Admin" on={mode === 'text'} onChange={() => setMode('text')} testID={`${id}-mode-text`} />
      {mode !== 'text' ? (
        <View style={{ marginBottom: space.md }}>
          <Label>The file (PDF, under 20 MB)</Label>
          {file ? <Small>{file.name}</Small> : null}
          <Button label={file ? 'Choose another PDF' : 'Choose the PDF'} variant="outline" testID={`${id}-file`} onPress={() => void (async () => {
            const f = await pickPdf(20 * 1024 * 1024, 'The PDF must be under 20 MB.');
            if (typeof f === 'string') { setMsg({ ok: false, text: f }); return; }
            if (!f) return;
            setFile(f); setMsg(null);
            if (!name.trim() && !p.document) setName(f.name.replace(/\.pdf$/i, '').replace(/[_-]+/g, ' ').trim().slice(0, 120));
          })()} />
        </View>) : null}
      {mode !== 'pdf' ? (
        <>
          {mode === 'text' ? <Field label="The text (Markdown; write fill-ins as {{name}}, for example {{holdco_a}})" value={body} onChangeText={setBody} multiline maxLength={200000} testID={`${id}-body`} /> : null}
          <View testID={`${id}-signers`}>
            <Label>Who signs it (Admins only)</Label>
            {p.admins.map((a) => {
              const mine = signers.map((x, i) => ({ x, i })).filter((e) => e.x.user_id === a.id);
              return (
                <View key={a.id}>
                  <Check label={a.name} on={mine.length > 0} onChange={(on) => toggle(a.id, on)} testID={`${id}-signer`} />
                  {mine.map(({ x, i }) => (
                    <View key={i} style={{ paddingLeft: space.lg }}>
                      {mine.length > 1 || x.name ? <Field label={`Name of the person signing from ${a.name}'s login`} placeholder="Name of the person signing" maxLength={120} value={x.name ?? ''} onChangeText={(t) => setSigners((all) => all.map((y, j) => (j === i ? { ...y, name: t } : y)))} testID={`${id}-name`} /> : null}
                      <Field label={`${a.name}'s role`} placeholder="Role, for example: Principal of Side A, and for Holdco A" maxLength={160} value={x.role_label} onChangeText={(t) => setSigners((all) => all.map((y, j) => (j === i ? { ...y, role_label: t } : y)))} testID={`${id}-role`} />
                      {mine.length > 1 ? <Button label="Remove" variant="outline" onPress={() => setSigners((all) => all.filter((_, j) => j !== i))} /> : null}
                    </View>))}
                  {mine.length > 0 && mine.length < 5 ? <Button label="Another person signs from this login" variant="outline" testID={`${id}-add-person`}
                    onPress={() => setSigners((all) => { const first = all.findIndex((y) => y.user_id === a.id); const next = all.map((y, j) => (j === first && !y.name ? { ...y, name: a.name } : y)); return [...next, { user_id: a.id, role_label: '', name: '' }]; })} /> : null}
                </View>
              );
            })}
          </View>
        </>) : null}
      {!p.document ? <Field label="Notes (optional)" value={notes} onChangeText={setNotes} maxLength={2000} /> : <Field label="What changed (optional)" value={note} onChangeText={setNote} maxLength={500} />}
      <Row style={{ flexWrap: 'wrap' }}>
        <Button label={busy ? 'Saving' : p.document ? 'Save the new version' : 'Add the document'} onPress={send} busy={busy} testID={`${id}-save`} />
        {p.document ? <Button label="Cancel" variant="outline" onPress={() => setOpen(false)} /> : null}
      </Row>
      <MsgLine m={msg} testID={`${id}-msg`} />
    </View>
  );
};
