// Mirrors web/src/features/manual/SignRequests.tsx (SendToSign, SignRequestList, SendGenerated).
import { newestFirst } from '@/ui/clients/common/rules';
import { useState } from 'react';
import { Text, View } from 'react-native';
import { Appear, Button, Field, Notice, P, Row, Small } from '@/ui/kit';
import { color, space, type } from '@/theme';
import type { ClientComp } from '../types';
import { AddressInput } from './AddressInput';
import { fmtWhen, Pick, Problem, FileField, Sheet, useAct, type PickedFile } from './lib';

interface GenField { key: string; label: string; value: string; hint?: string; required?: boolean; options?: Array<[string, string]>; hiddenWhen?: { key: string; value: string } }
const fieldShown = (f: GenField, v: Record<string, string>) => !f.hiddenWhen || (v[f.hiddenWhen.key] ?? '') !== f.hiddenWhen.value;
const EXEMPT: Array<[string, string]> = [['accredited_investor', 'Accredited investor'], ['offering_memorandum_eligible', 'Offering memorandum, eligible investor']];

// An Admin sends a PDF to an investor or a staff member to sign in their portal.
export const SendToSign: ClientComp<{ docType: 'investment_agreement' | 'staff_agreement'; who: string; defaultTitle: string; refresh: string[] }> = ({ p, ctx }) => {
  const a = useAct<{ id: string }>();
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState(p.defaultTitle);
  const [cat, setCat] = useState('accredited_investor');
  const [par, setPar] = useState('');
  const [file, setFile] = useState<PickedFile | null>(null);
  if (!open) return <Button variant="outline" label="Send a PDF to sign" onPress={() => setOpen(true)} testID="send-to-sign" />;
  const submit = () => {
    const fields: Record<string, string> = { doc_type: p.docType, [p.docType === 'investment_agreement' ? 'investor_id' : 'staff_user_id']: p.who, refresh: p.refresh.join(','), title };
    if (p.docType === 'investment_agreement') { fields.exemption_category = cat; fields.exemption_paragraph = par; }
    void a.fn('createSignRequest', { fields, files: { file } }, (r) => { if (r.ok) { setFile(null); setOpen(false); ctx.reload(); } });
  };
  return (
    <Appear><Sheet testID="send-to-sign-form">
      <Field label="Title" value={title} onChangeText={setTitle} />
      {p.docType === 'investment_agreement' ? <>
        <Pick label="Exemption" value={cat} onChange={setCat} options={EXEMPT} />
        <Field label="Paragraph (optional)" value={par} onChangeText={setPar} /></> : null}
      <FileField label="The PDF to sign" pdf hint="They read it and sign it in their portal. The signed copy is filed with their documents." value={file} onChange={setFile} error={a.err('file')} testID="send-to-sign-file" />
      <Problem res={a.res} />
      <Row><Button label={a.pending ? 'Sending' : 'Send to sign'} busy={a.pending} onPress={submit} /><Button variant="ghost" label="Cancel" onPress={() => setOpen(false)} /></Row>
    </Sheet></Appear>
  );
};

interface SignRequestRow { id: string; title: string; status: string; signer_name: string; sent_at: string; signed_at: string | null; method: string | null; document_id: string | null; signed_document_id: string | null; void_reason: string | null }

export const SignRequestList: ClientComp<{ rows: SignRequestRow[]; refresh: string[] }> = ({ p, ctx }) => {
  if (!p.rows?.length) return null;
  return (
    <View testID="sign-requests" style={{ gap: space.md }}>
      {newestFirst(p.rows, 'sent_at').map((r) => (
        <View key={r.id} style={{ gap: space.xs, opacity: r.status === 'voided' ? 0.6 : 1 }}>
          <Text style={type.body}><Text style={{ fontWeight: '700' }}>{r.title}</Text>: {r.status === 'signed' ? `signed ${r.method === 'paper' ? 'on paper' : 'in the portal'} ${fmtWhen(r.signed_at)}` : r.status === 'sent' ? `sent ${fmtWhen(r.sent_at)}, waiting for ${r.signer_name}` : `withdrawn${r.void_reason ? `: ${r.void_reason}` : ''}`}</Text>
          <Row>
            {(r.signed_document_id ?? r.document_id) ? <Button variant="outline" label={r.signed_document_id ? 'Signed copy' : 'Document'} onPress={() => ctx.open(`/admin/documents/${r.signed_document_id ?? r.document_id}`)} /> : null}
            {r.status === 'sent' ? <Withdraw id={r.id} refresh={p.refresh} reload={ctx.reload} /> : null}
          </Row>
        </View>
      ))}
    </View>
  );
};

function Withdraw({ id, refresh, reload }: { id: string; refresh: string[]; reload: () => void }) {
  const a = useAct<null>();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');
  if (!open) return <Button variant="outline" label="Withdraw" onPress={() => setOpen(true)} />;
  return (
    <View style={{ flex: 1, gap: space.sm }}>
      <Field label="Why is it withdrawn?" value={reason} onChangeText={setReason} placeholder="Why? For example: sent the wrong version" error={a.res && !a.res.ok ? a.res.fieldErrors?.reason ?? a.res.message : null} />
      <Button variant="outline" label="Withdraw" busy={a.pending} onPress={() => void a.fn('voidSignRequest', { id, reason, paths: refresh }, (r) => { if (r.ok) reload(); })} />
    </View>
  );
}

// An agreement generated from the record: the values shown for the Admin to confirm, then rendered and sent to sign.
export const SendGenerated: ClientComp<{ docType: 'investment_agreement' | 'staff_agreement'; who: string; refresh: string[]; reissue?: boolean }> = ({ p, ctx }) => {
  const reissue = p.reissue ?? false;
  const [fields, setFields] = useState<GenField[] | null>(null);
  const [title, setTitle] = useState('');
  const [vals, setVals] = useState<Record<string, string>>({});
  const [category, setCategory] = useState('accredited_investor');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [sent, setSent] = useState<string | null>(null);
  const a = useAct<unknown>();
  const open = async () => {
    setBusy(true); setErr(null);
    const r = await a.fn('prepareGeneratedAgreement', { docType: p.docType, who: p.who }) as { ok: boolean; message?: string; data?: { fields: GenField[]; title: string } };
    setBusy(false);
    if (!r.ok || !r.data) { setErr(r.message ?? 'Something went wrong.'); return; }
    setFields(r.data.fields); setTitle(r.data.title); setVals(Object.fromEntries(r.data.fields.map((f) => [f.key, f.value])));
  };
  const send = async () => {
    setBusy(true); setErr(null);
    const r = await a.fn('sendGeneratedAgreement', { docType: p.docType, who: p.who, values: vals, exemption: { category, paragraph: vals.exemption_paragraph ?? '' }, paths: p.refresh, reissue });
    setBusy(false);
    if (!r.ok) { setErr(r.fieldErrors ? Object.values(r.fieldErrors).join(' ') : r.message); return; }
    setSent(`Sent. ${title} is waiting for their signature in their portal.`); setFields(null); ctx.reload();
  };
  if (sent) return <View testID="send-generated-done"><Small>{sent}</Small></View>;
  if (!fields) return (
    <View style={{ gap: space.xs }}>
      <Button label={busy ? 'Preparing' : reissue ? 'Send a new agreement' : 'Send the agreement to sign'} busy={busy} onPress={() => void open()} testID={reissue ? 'send-generated-new' : 'send-generated'} />
      {err ? <Small style={{ color: color.red }}>{err}</Small> : null}
    </View>
  );
  return (
    <Appear><Sheet testID="send-generated-form">
      <P><Text style={{ fontWeight: '700' }}>{title}</Text>, filled in from the record. Check these values; everything else is the standard text.{reissue ? ' Sending it replaces the agreement waiting for their signature; a signed one stays on file, marked superseded.' : ''}</P>
      {fields.filter((f) => fieldShown(f, vals)).map((f) => f.options
        ? <Pick key={f.key} label={`${f.label}${f.required ? '' : ' (optional)'}`} value={vals[f.key] ?? ''} onChange={(v) => setVals((x) => ({ ...x, [f.key]: v }))} options={f.options} help={f.hint} testID={`gen-${f.key}`} />
        : /(^|_)address$/.test(f.key) ? <AddressInput key={f.key} label={`${f.label}${f.required ? '' : ' (optional)'}`} help={f.hint} value={vals[f.key] ?? ''} onChange={(v) => setVals((x) => ({ ...x, [f.key]: v }))} testID={`gen-${f.key}`} anywhere />
        : <Field key={f.key} label={`${f.label}${f.required ? '' : ' (optional)'}`} help={f.hint} value={vals[f.key] ?? ''} onChangeText={(v) => setVals((x) => ({ ...x, [f.key]: v }))} testID={`gen-${f.key}`} />)}
      {p.docType === 'investment_agreement' ? <Pick label="Exemption" value={category} onChange={setCategory} options={EXEMPT} /> : null}
      {err ? <Notice tone="bad">{err}</Notice> : null}
      <Row><Button label={busy ? 'Sending' : 'Send to sign'} busy={busy} onPress={() => void send()} testID="send-generated-submit" /><Button variant="ghost" label="Cancel" onPress={() => setFields(null)} /></Row>
    </Sheet></Appear>
  );
};
