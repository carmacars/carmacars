import { newestFirst } from '@/ui/clients/common/rules';
import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import * as WebBrowser from 'expo-web-browser';
import { color, font, radius, space, TOUCH, type } from '@/theme';
import { Check, Field, Notice } from '@/ui/kit';
import type { ClientComp, ClientCtx } from '../types';
import { CARD_ACK, changeText, fmt, label, OPCF_ACK, openToShow, planText, resultText, TITLE, totalText, whatHappens, when, type Opt, type ProtectionOptions, type ProtectionResult } from './pure';
import { B, Btn, Lines, More, Msg, Pick, refusal, Sheet, Small, Toggle, useMoneyAct, useRun, type MsgState } from './parts';

// REQ-842: web/src/features/protection/ProtectionChange.tsx#ProtectionChange (REQ-816, the one-step switch): the three options
// side by side with the price change and the new total; pick one, then only what it needs, the reason and one button.
// The renter's proof is a short-lived storage link (a photo or a PDF): it opens in the phone's document viewer.
interface Props { x: ProtectionOptions; cards: Array<{ id: string; label: string }>; proofUrl: string | null; admin: boolean }
export const ProtectionChange: ClientComp<Props> = ({ p, ctx }) => <Protection {...p} ctx={ctx} />;

function Protection({ x, cards, proofUrl, admin, ctx }: Props & { ctx: ClientCtx }) {
  const { offers } = useMoneyAct();
  const [show, setShow] = useState(false);
  const [to, setTo] = useState<Opt | null>(null);
  const [reason, setReason] = useState('');
  const [card, setCard] = useState(x.card?.id ?? '');
  const [cardAck, setCardAck] = useState(false);
  const [opcfAck, setOpcfAck] = useState(false);
  const [override, setOverride] = useState(false);
  const [notify, setNotify] = useState(true);
  const [note, setNote] = useState('');
  const [msg, setMsg] = useState<MsgState>(null);
  const [pending, run] = useRun();
  const req = x.request?.status === 'pending' ? x.request : null;
  const pick = x.options.find((o) => o.option === to) ?? null;
  const go = () => run(async () => {
    if (!to) return;
    setMsg(null);
    const r = await offers<ProtectionResult>('protection_change', { booking: x.booking_number, to, reason: reason.trim(), notify,
      ...(to === 2 && card ? { card } : {}), ...(to === 2 && cardAck ? { card_ack: true } : {}), ...(to === 1 && opcfAck ? { opcf27_ack: true } : {}), ...(override ? { override: true } : {}) });
    if (!r.ok) { setMsg({ ok: false, text: refusal(r) }); return; }
    setMsg({ ok: true, text: resultText(r.data) }); setShow(false); setTo(null); setReason(''); ctx.reload();
  });
  const review = (approve: boolean) => run(async () => {
    if (!req) return;
    const r = await offers<ProtectionResult>('protection_review', { request: req.id, approve, note: note.trim() || undefined });
    setMsg(r.ok ? { ok: true, text: approve ? resultText(r.data) : 'Declined: the renter sees the reason on their booking.' } : { ok: false, text: refusal(r) });
    if (r.ok) { setNote(''); ctx.reload(); }
  });
  const goWhy = !to ? 'Pick an option first' : reason.trim().length < 3 ? 'Write the reason first (3 characters or more)' : null;
  return (
    <View testID="protection">
      <Text style={[type.body, { marginBottom: space.sm }]}><Text style={type.small}>Damage to the car: </Text><B>{label(x.option_label)}</B>
        {openToShow(x.open_cents) > 0 ? <Text style={type.small}> · {fmt(x.open_cents)} open to collect</Text> : null}</Text>
      {x.may ? <Btn kind="ghost" label="Change protection" onPress={() => { setMsg(null); setShow(true); }} testID="protection-open" /> : null}
      {!x.may && x.why_not ? <Small muted>{x.why_not}</Small> : null}
      {req ? <View testID="protection-request"><Notice tone="warn" title={`The renter asks to change to ${req.to_label} (${when(req.created_at)})`}>
        <Text style={[type.body, { color: color.warn }]}>{req.reason ? `"${req.reason}". ` : ''}{req.to_option === 1 ? `Insurer ${req.insurer_name ?? ''}, policy ${req.policy_number ?? ''}, expires ${req.policy_expiry ?? ''}. ` : ''}{proofUrl ? '' : 'The proof is on file.'}</Text>
        {proofUrl ? <Btn kind="quiet" label="Open the proof" onPress={() => { void WebBrowser.openBrowserAsync(proofUrl); }} testID="protection-proof" /> : null}
        {x.may_review ? <>
          <Field label="Note (needed to decline; the renter reads it)" value={note} maxLength={500} onChangeText={setNote} testID="protection-review-note" />
          <Btn label="Approve" disabled={pending} busy={pending} onPress={() => review(true)} testID="protection-approve" />
          <Btn kind="quiet" label="Decline" disabled={pending || !note.trim()} why={!note.trim() ? 'Write the note first' : null} onPress={() => review(false)} testID="protection-decline" />
        </> : null}
      </Notice></View> : null}
      <View testID="protection-msg"><Msg msg={msg} /></View>

      <Sheet open={show} onClose={() => setShow(false)} title={`Change protection on ${x.booking_number}`} testID="protection-dialog">
        <Small muted>Now: <B>{label(x.option_label)}</B> · Total {fmt(x.total_cents)} · Deposit {fmt(x.deposit_cents)} (stays the same)</Small>
        <View accessibilityRole="radiogroup" accessibilityLabel="Choose the protection" style={{ gap: space.sm, marginBottom: space.md }}>
          {x.options.map((o) => {
            const off = o.current || !o.available;
            const on = to === o.option;
            const up = (o.change_cents ?? 0) > 0 && !o.current; const down = (o.change_cents ?? 0) < 0 && !o.current;
            return (
              <Pressable key={o.option} testID={`protection-opt-${o.option}`} accessibilityRole="radio" accessibilityState={{ checked: on, disabled: off }} accessibilityLabel={`${TITLE[o.option]}, ${changeText(o)}`}
                disabled={off} onPress={() => { setTo(o.option); setOverride(false); }} style={[s.opt, on && s.optOn, off && { opacity: 0.55 }]}>
                <Text style={[type.h3, { fontSize: 17 }]}>{TITLE[o.option]}</Text>
                <Text testID={`protection-price-${o.option}`} style={{ fontFamily: font.displayHeavy, fontSize: 18, fontVariant: ['tabular-nums'], color: up ? color.red : down ? color.ok : color.ink }}>{changeText(o)}</Text>
                {!o.current && o.change_cents !== null ? <Text style={type.small}>New total {fmt(o.new_total_cents)}</Text> : null}
                {o.option === 3 && x.plan_cents !== null ? <Text style={type.small}>{planText(x)}</Text> : null}
                <Text style={type.small}>Renter provides: {o.needs}.</Text>
                {o.problem && !o.current ? <Text style={[type.small, { color: color.red }]}>{o.problem}.</Text> : null}
              </Pressable>);
          })}
        </View>
        {pick ? <View testID="protection-preview"><Notice tone="info">{`${pick.option === 3 && x.plan_cents !== null ? `${planText(x)}. ` : ''}${whatHappens(pick, x)} ${totalText(x, pick)}`}</Notice></View> : null}
        {to === 2 ? <>
          <Pick label="The renter's card (from the coverage list)" value={card} onChange={setCard} placeholder="Choose the card" options={cards.map((c) => [c.id, c.label] as [string, string])} testID="protection-card" />
          <Check label={`The renter confirmed: ${CARD_ACK}`} on={cardAck} onChange={setCardAck} testID="protection-card-ack" />
        </> : null}
        {to === 1 ? <Check label={`The renter confirmed: ${OPCF_ACK}`} on={opcfAck} onChange={setOpcfAck} testID="protection-opcf-ack" /> : null}
        {to && to !== 3 && admin ? <Toggle label="Admin override: allow it without a covering card or the renter's confirmation (the reason is recorded)" on={override} onChange={setOverride} testID="protection-override" /> : null}
        {to ? <>
          <Field label="Reason (the renter reads it)" value={reason} maxLength={500} onChangeText={setReason} placeholder="The renter asked to switch" testID="protection-reason" />
          <Toggle label="Tell the renter (one email, or the revised offer)" on={notify} onChange={setNotify} />
        </> : null}
        {msg && !msg.ok ? <Msg msg={msg} /> : null}
        <Btn label={pending ? 'Changing' : pick ? `Switch to ${TITLE[pick.option]}` : 'Change protection'} disabled={pending || !!goWhy} why={goWhy} busy={pending} onPress={go} testID="protection-go" />
        <Btn kind="quiet" label="Cancel" onPress={() => setShow(false)} />
        {x.history.length > 0 ? <More label={`Earlier changes (${x.history.length})`}>
          <Lines items={newestFirst(x.history, 'at').map((h) => `${when(h.at)}: ${h.from_label} to ${h.to_label}, ${fmt(h.total_before_cents)} to ${fmt(h.total_after_cents)}${h.by ? `, by ${h.by}` : h.side === 'renter' ? ', by the renter' : ''}${h.note ? ` (${h.note})` : ''}`)} />
        </More> : null}
      </Sheet>
    </View>
  );
}

const s = StyleSheet.create({
  opt: { minHeight: TOUCH, borderRadius: radius.md, borderWidth: 1.5, borderColor: color.line, padding: space.md, gap: 2, backgroundColor: color.white },
  optOn: { borderColor: color.ink, backgroundColor: color.field }
});
