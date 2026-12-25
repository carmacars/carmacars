import { newestFirst } from '@/ui/clients/common/rules';
import { useState } from 'react';
import { Text, View } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { color, space, type } from '@/theme';
import { Field, Notice } from '@/ui/kit';
import type { ClientComp, ClientCtx } from '../types';
import { COVERS, coversWords, money, planWords, reportProblem, statusWords, waitingLine, when, type EtransferView } from './pure';
import { B, Btn, Kv, More, Msg, Panel, Radios, refusal, Small, Tone, useMoneyAct, useRun, type MsgState } from './parts';

// REQ-842: web/src/features/money/EtransferReports.tsx#EtransferReports: the e-Transfer a renter sent. Sales report it with the
// screenshot; Finance and the Admins Confirm received or Not received. The proof is a photo from the phone (the camera or
// the library): the phone build has no document picker, so a PDF proof is sent from the website.
const fmt = (c: number) => money(Number(c ?? 0), { cents: true });
type Proof = { base64: string; name: string; type: string; size: number };
const TONE: Record<string, 'amber' | 'dark' | 'light'> = { open: 'amber', confirmed: 'dark', declined: 'light' };

export const EtransferReports: ClientComp<{ v: EtransferView; docBase: string }> = ({ p, ctx }) => <Et v={p.v} docBase={p.docBase} ctx={ctx} />;

function Et({ v, docBase, ctx }: { v: EtransferView; docBase: string; ctx: ClientCtx }) {
  const { fn } = useMoneyAct();
  const [pending, run] = useRun();
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({ amount: '', covers: 'rental', sender: '' });
  const [file, setFile] = useState<Proof | null>(null);
  const [decline, setDecline] = useState(false);
  const [reason, setReason] = useState('');
  const [reference, setReference] = useState('');
  const [msg, setMsg] = useState<MsgState>(null);
  const [busyWord, setBusyWord] = useState('');
  const openReport = v.reports.find((r) => r.status === 'open') ?? null;
  const past = v.reports.filter((r) => r.status !== 'open');
  if (!openReport && !v.may_report && past.length === 0) return null;
  const why = reportProblem({ amount: f.amount, covers: f.covers, file: file ? { size: file.size, type: file.type } : null, hasDeposit: v.has_deposit });

  const pick = async (camera: boolean) => {
    const o: ImagePicker.ImagePickerOptions = { mediaTypes: ['images'], base64: true, quality: 0.8 };
    if (camera) { const perm = await ImagePicker.requestCameraPermissionsAsync(); if (!perm.granted) return; }
    const r = camera ? await ImagePicker.launchCameraAsync(o) : await ImagePicker.launchImageLibraryAsync(o);
    const a = r.canceled ? null : r.assets[0];
    if (!a?.base64) return;
    const t = a.mimeType === 'image/png' ? 'image/png' : 'image/jpeg';
    setFile({ base64: a.base64, name: a.fileName ?? (t === 'image/png' ? 'proof.png' : 'proof.jpg'), type: t, size: a.fileSize ?? Math.floor(a.base64.length * 0.75) });
  };
  const send = () => run(async () => {
    setMsg(null); setBusyWord('report');
    const r = await fn<{ report_number: string }>('money.reportEtransfer', { booking: v.booking_id, booking_number: v.booking_number, amount: f.amount, covers: f.covers, sender_name: f.sender,
      ...(file ? { proof: { name: file.name, type: file.type, b64: file.base64 } } : {}) });
    if (!r.ok) { setMsg({ ok: false, text: r.fieldErrors ? Object.values(r.fieldErrors).join(' ') : refusal(r) }); return; }
    setMsg({ ok: true, text: `Sent to Finance (${r.data.report_number}). Nothing is recorded until they confirm it is in the bank; you will be told.` });
    setOpen(false); setF({ amount: '', covers: 'rental', sender: '' }); setFile(null);
    ctx.reload();
  });
  const decide = (decision: 'confirm' | 'decline') => run(async () => {
    if (!openReport) return;
    setMsg(null); setBusyWord(decision);
    const r = await fn<{ status: string; booking_status?: string }>('money.decideEtransfer', { id: openReport.id, booking_number: v.booking_number, decision, reason: decision === 'decline' ? reason : undefined, reference: decision === 'confirm' ? reference : undefined });
    if (!r.ok) { setMsg({ ok: false, text: r.fieldErrors ? Object.values(r.fieldErrors).join(' ') : refusal(r) }); return; }
    setMsg({ ok: true, text: decision === 'confirm'
      ? `Recorded as an e-Transfer${r.data.booking_status === 'confirmed' ? ': the booking is confirmed' : ''}. ${openReport.reported_by_name ?? 'The rep'} is told.`
      : `Sent back to ${openReport.reported_by_name ?? 'the rep'} with your reason. Nothing was recorded.` });
    setDecline(false); setReason(''); setReference('');
    ctx.reload();
  });
  const declineWhy = reason.trim().length < 5 ? 'Say why it was not received first (5 characters or more).' : 'Nothing is recorded; the rep is told with your reason.';

  return (
    <Panel title="e-Transfer from the renter" aside={openReport ? <Tone label="Waiting for Finance" tone="amber" testID="etransfer-waiting-chip" /> : undefined} testID="etransfer-card">
      {openReport ? <View testID="etransfer-open">
        <Notice tone="warn">{waitingLine(openReport, fmt)}</Notice>
        <Kv k="Amount" v={fmt(openReport.amount_cents)} strong />
        <Kv k="Covers" v={coversWords(openReport.covers)} />
        <Kv k="Sender" v={openReport.sender_name ?? 'Not given'} />
        <Kv k="Reported" v={`${when(openReport.reported_at)}${openReport.reported_by_name ? `, ${openReport.reported_by_name}` : ''} (${openReport.report_number})`} />
        {openReport.proof_document_id ? <Btn kind="quiet" label="Open the screenshot" onPress={() => ctx.open(`${docBase}/${openReport.proof_document_id}`)} testID="etransfer-proof" /> : null}
        {v.may_decide && v.plan ? <View testID="etransfer-plan"><Text style={[type.small, { marginVertical: space.sm }, !!v.plan.problem && { color: color.red }]}>{planWords(v.plan, fmt)}</Text></View> : null}
        {v.may_decide ? <View>
          <Field label="Bank reference (optional)" value={reference} onChangeText={setReference} placeholder={openReport.report_number} autoCorrect={false} help="Empty: the report number is the reference." testID="etransfer-reference" />
          <Btn label={pending && busyWord === 'confirm' ? 'Recording' : 'Confirm received'} disabled={pending || !!v.plan?.problem} busy={pending && busyWord === 'confirm'} onPress={() => decide('confirm')} testID="etransfer-confirm" />
          <Btn kind="ghost" label="Not received" disabled={pending} onPress={() => setDecline(!decline)} testID="etransfer-decline-open" />
          {decline ? <View testID="etransfer-decline-form">
            <Field label="Why (the rep sees it)" multiline value={reason} onChangeText={setReason} placeholder="Nothing from this sender in the bank yet" testID="etransfer-decline-reason" />
            <Btn kind="danger" label={pending && busyWord === 'decline' ? 'Sending back' : 'Send back to the rep'} disabled={pending || reason.trim().length < 5} busy={pending && busyWord === 'decline'} onPress={() => { if (reason.trim().length >= 5) decide('decline'); }} testID="etransfer-decline-go" />
            <Small>{declineWhy}</Small>
          </View> : null}
        </View> : null}
        {!v.may_decide && v.own_report ? <Small muted>Finance checks the bank and confirms it. You will be told either way.</Small> : null}
        {!v.may_decide && !v.own_report && !v.may_report && v.plan === null ? <Small muted>Finance or an Admin confirms it once it is in the bank.</Small> : null}
      </View> : null}

      {v.may_report && !openReport ? <View>
        <Small muted>The renter says they sent the e-Transfer? Tell Finance here with a screenshot. Nothing is marked paid until Finance confirms it is in the bank.</Small>
        <Btn kind="ghost" label="Renter sent an e-Transfer" onPress={() => { setOpen(!open); setMsg(null); }} testID="etransfer-report-open" />
        {open ? <View testID="etransfer-report-form">
          <Field label="Amount sent ($)" keyboardType="decimal-pad" autoComplete="off" value={f.amount} onChangeText={(x) => setF({ ...f, amount: x })} testID="etransfer-amount" />
          <Field label="Sender's name (optional)" autoComplete="off" maxLength={120} value={f.sender} onChangeText={(x) => setF({ ...f, sender: x })} testID="etransfer-sender" />
          <Radios label="It covers" value={f.covers} onChange={(c) => setF({ ...f, covers: c })} testID="etransfer-covers" disabled={v.has_deposit ? [] : ['deposit', 'both']}
            options={COVERS.map(([c, l]) => [c, `${l}${c !== 'rental' && !v.has_deposit ? ' (no deposit on this booking)' : ''}`] as [string, string])} />
          <Text style={[type.label, { marginBottom: space.xs }]}>Screenshot or proof</Text>
          {file ? <Small><B>{file.name}</B></Small> : null}
          <Btn kind="ghost" label="Take a photo" onPress={() => { void pick(true); }} testID="etransfer-proof-camera" />
          <Btn kind="ghost" label="Choose a screenshot" onPress={() => { void pick(false); }} testID="etransfer-proof-file" />
          <Small>The renter&apos;s e-Transfer confirmation: a photo or a PDF, up to 10 MB.</Small>
          <Btn label={pending ? 'Sending' : 'Send to Finance'} disabled={pending || !!why} busy={pending} onPress={() => { if (!why) send(); }} testID="etransfer-report-go" />
          {why ? <View testID="etransfer-report-why"><Small>{why}</Small></View> : null}
        </View> : null}
      </View> : null}

      {past.length > 0 ? <More label={`Earlier e-Transfer reports (${past.length})`} testID="etransfer-history">
        {newestFirst(past, 'reported_at').map((r) => (
          <View key={r.id} style={{ gap: 2, marginBottom: space.sm }}>
            <Tone label={statusWords(r.status)} tone={TONE[r.status] ?? 'light'} />
            <Text style={type.small}><B>{fmt(r.amount_cents)}</B> for {coversWords(r.covers)}, {r.report_number}, reported {when(r.reported_at)}{r.reported_by_name ? ` by ${r.reported_by_name}` : ''}
              {r.decided_by_name ? `; ${r.status === 'confirmed' ? 'confirmed' : 'sent back'} by ${r.decided_by_name}` : ''}{r.decline_reason ? `: ${r.decline_reason}` : ''}</Text>
            {r.proof_document_id ? <Btn kind="quiet" label="Proof" onPress={() => ctx.open(`${docBase}/${r.proof_document_id}`)} /> : null}
          </View>))}
      </More> : null}
      <View testID="etransfer-msg"><Msg msg={msg} /></View>
    </Panel>
  );
}
