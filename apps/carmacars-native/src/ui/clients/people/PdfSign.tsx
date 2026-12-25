// Mirrors features/pdf-sign (REQ-1339, Send to sign): upload a PDF with its signers, change a draft's signers, remind and void.
// Where the signers sign is PdfLayoutEditor.tsx, the same editor as company documents.
import { useState } from 'react';
import { View } from 'react-native';
import { Button, Field, Row, Small } from '@/ui/kit';
import { space } from '@/theme';
import type { ClientComp } from '../types';
import { Label, MsgLine, pickPdf, useBusy, usePeopleFn, usePeopleUpload, type Msg, type Picked } from './bits';
import { MAX_SIGNERS, PDF_SIGN_MAX_BYTES, signBase, signersProblem, titleOfFile, type SignerInput, type SignPortal } from '../../../../../../web/src/features/pdf-sign/model.ts';

function Signers({ list, onChange }: { list: SignerInput[]; onChange: (l: SignerInput[]) => void }) {
  const set = (i: number, x: Partial<SignerInput>) => onChange(list.map((s, n) => (n === i ? { ...s, ...x } : s)));
  return (
    <View testID="pdf-sign-signers">
      <Label>Who signs it</Label>
      {list.map((s, i) => (
        <View key={i} style={{ marginBottom: space.sm }}>
          <Field label="Full name" value={s.name} maxLength={80} onChangeText={(t) => set(i, { name: t })} testID="pdf-sign-name" />
          <Field label="Email" value={s.email} maxLength={200} keyboardType="email-address" autoCapitalize="none" autoCorrect={false} onChangeText={(t) => set(i, { email: t })} testID="pdf-sign-email" />
          <Field label="Role" value={s.role_label} maxLength={60} placeholder="For example: Director" onChangeText={(t) => set(i, { role_label: t })} testID="pdf-sign-role" />
          {list.length > 1 ? <Button label="Remove this signer" variant="outline" onPress={() => onChange(list.filter((_, n) => n !== i))} /> : null}
        </View>))}
      {list.length < MAX_SIGNERS ? <Button label="Add a signer" variant="outline" onPress={() => onChange([...list, { name: '', email: '', role_label: '', from: null }])} testID="pdf-sign-add-signer" /> : null}
    </View>
  );
}

export const PdfSignNew: ClientComp<{ portal: SignPortal }> = ({ p, ctx }) => {
  const up = usePeopleUpload();
  const { busy, run } = useBusy();
  const [file, setFile] = useState<Picked | null>(null);
  const [title, setTitle] = useState('');
  const [list, setList] = useState<SignerInput[]>([{ name: '', email: '', role_label: '', from: null }]);
  const [msg, setMsg] = useState<Msg>(null);
  const save = () => void run(async () => {
    const problem = !file ? 'Choose the PDF.' : title.trim().length < 3 ? 'Give the document a title.' : signersProblem(list);
    setMsg(problem ? { ok: false, text: problem } : null);
    if (problem) return;
    const r = await up<{ id: string }>('pdfSignUpload', { portal: p.portal, title, signers: list }, file!);
    if (!r.ok) { setMsg({ ok: false, text: r.message }); return; }
    ctx.open(`${signBase(p.portal)}/${r.data.id}`);
  });
  return (
    <View testID="pdf-sign-new">
      <Label>The PDF (under 10 MB)</Label>
      {file ? <Small>{file.name}</Small> : null}
      <Button label={file ? 'Choose another PDF' : 'Choose the PDF'} variant="outline" testID="pdf-sign-file" onPress={() => void (async () => {
        const f = await pickPdf(PDF_SIGN_MAX_BYTES, 'The PDF must be under 10 MB.');
        if (typeof f === 'string') { setMsg({ ok: false, text: f }); return; }
        if (!f) return;
        setFile(f); setMsg(null);
        if (!title.trim()) setTitle(titleOfFile(f.name));
      })()} />
      <View style={{ height: space.md }} />
      <Field label="Title" value={title} onChangeText={setTitle} maxLength={120} testID="pdf-sign-title" />
      <Signers list={list} onChange={setList} />
      <View style={{ height: space.md }} />
      <MsgLine m={msg} testID="pdf-sign-error" />
      <Button label={busy ? 'Uploading' : 'Upload and place the fields'} onPress={save} busy={busy} testID="pdf-sign-upload" />
    </View>
  );
};

export const PdfSignSigners: ClientComp<{ portal: SignPortal; id: string; signers: SignerInput[] }> = ({ p, ctx }) => {
  const fn = usePeopleFn();
  const { busy, run } = useBusy();
  const [list, setList] = useState(p.signers);
  const [msg, setMsg] = useState<Msg>(null);
  const save = () => void run(async () => {
    const problem = signersProblem(list);
    if (problem) { setMsg({ ok: false, text: problem }); return; }
    const r = await fn('pdfSignSigners', { portal: p.portal, id: p.id, signers: list });
    setMsg(r.ok ? { ok: true, text: 'Signers saved.' } : { ok: false, text: r.message });
    if (r.ok) { setList((l) => l.map((s, i) => ({ ...s, from: i }))); ctx.reload(); }
  });
  return (
    <View>
      <Signers list={list} onChange={setList} />
      <View style={{ height: space.sm }} />
      <Button label={busy ? 'Saving' : 'Save the signers'} variant="outline" onPress={save} busy={busy} testID="pdf-sign-save-signers" />
      <MsgLine m={msg} testID="pdf-sign-msg" />
    </View>
  );
};

export const PdfSignSteps: ClientComp<{ portal: SignPortal; id: string; canRemind: boolean; draft: boolean }> = ({ p, ctx }) => {
  const fn = usePeopleFn();
  const { busy, run } = useBusy();
  const [ask, setAsk] = useState(false);
  const [msg, setMsg] = useState<Msg>(null);
  const go = (step: 'remind' | 'void') => void run(async () => {
    const r = await fn('pdfSignStep', { portal: p.portal, id: p.id, step });
    setAsk(false);
    setMsg(r.ok ? { ok: true, text: step === 'remind' ? 'Reminder sent, with a new link.' : p.draft ? 'Draft removed.' : 'Voided: the links no longer work.' } : { ok: false, text: r.message });
    if (r.ok) ctx.reload();
  });
  return (
    <View>
      <Row style={{ flexWrap: 'wrap' }}>
        {p.canRemind ? <Button label="Remind who is waiting" busy={busy} onPress={() => go('remind')} testID="pdf-sign-remind" /> : null}
        {!ask ? <Button label={p.draft ? 'Discard this draft' : 'Void it'} variant="outline" disabled={busy} onPress={() => setAsk(true)} testID="pdf-sign-void" />
          : <><Button label={p.draft ? 'Yes, discard it' : 'Yes, void it for everyone'} variant="danger" disabled={busy} onPress={() => go('void')} testID="pdf-sign-void-yes" />
            <Button label="Keep it" variant="outline" disabled={busy} onPress={() => setAsk(false)} /></>}
      </Row>
      <MsgLine m={msg} testID="pdf-sign-msg" />
    </View>
  );
};
