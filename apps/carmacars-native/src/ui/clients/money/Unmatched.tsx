import { newestFirst } from '@/ui/clients/common/rules';
import { useState } from 'react';
import { Text, View } from 'react-native';
import { space, type } from '@/theme';
import { Button, Card, Chip, Field, H3, Notice, Row, Small, Wrap } from '@/ui/kit';
import type { ClientComp, ClientCtx as ScreenCtx } from '../types';
import { Select, useCall, useRun } from '../booking/parts';
import { More } from './parts';

// The monthly money sync and Unmatched payments of Finance (web features/finance/MoneySync.tsx, REQ-977, and Unmatched.tsx,
// REQ-976, REQ-1064; REQ-1131: every website feature in the app): the same actions through the same door (ops_do).
type Msg = { ok: boolean; text: string } | null;
const $ = (c: number) => `$${(c / 100).toLocaleString('en-CA', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const METHOD: Record<string, string> = { e_transfer: 'e-Transfer', cash: 'Cash', cheque: 'Cheque', bank_transfer: 'Bank transfer', other: 'Other' };
const Said = ({ m }: { m: Msg }) => (m ? <Notice tone={m.ok ? 'ok' : 'bad'}>{m.text}</Notice> : null);

interface MoneySyncState { sync_day: number; unmatched: number; latest: { month: string; label: string; raised_at: string; done_at: string | null; done_by: string | null } | null; missed: Array<{ month: string; label: string }> }

export const MoneySync: ClientComp<{ s: MoneySyncState; page: string }> = ({ p, ctx }) => {
  const { act } = useCall();
  const [pending, run] = useRun();
  const [msg, setMsg] = useState<string | null>(null);
  const s = p.s;
  const open = !!s.latest && !s.latest.done_at;
  const mark = (month: string) => run(async () => { const r = await act('ops', 'money_sync_done', { month }); setMsg(r.ok ? null : r.message); if (r.ok) ctx.reload(); });
  if (!open && s.missed.length === 0) return <Small testID="money-sync">Monthly money sync: {s.latest ? `${s.latest.label} synced${s.latest.done_by ? ` by ${s.latest.done_by}` : ''}` : 'not started yet'}. Next on day {s.sync_day} of the month.</Small>;
  const months = [...s.missed, ...(open ? [{ month: s.latest!.month, label: s.latest!.label }] : [])];
  return (
    <Notice tone={s.missed.length ? 'bad' : 'warn'} testID="money-sync">
      <View style={{ gap: space.sm }}>
        {s.missed.length ? <Text style={type.label}>Not synced: {s.missed.map((m) => m.label).join(', ')}. Sync these months too.</Text> : null}
        {open ? <Text style={type.body}>Sync {s.latest!.label}&apos;s company account transactions to the site. {s.unmatched} payments are not matched to a booking yet.</Text> : null}
        <Wrap>
          <Button label="Unmatched payments" variant="outline" size="sm" onPress={() => ctx.open(`${p.page}?tab=unmatched`)} />
          {months.map((m) => <Button key={m.month} label={`Mark ${m.label} synced`} size="sm" disabled={pending} onPress={() => mark(m.month)} testID={`money-sync-done-${m.month}`} />)}
        </Wrap>
        {msg ? <Text style={[type.small, { color: '#B00020' }]}>{msg}</Text> : null}
      </View>
    </Notice>
  );
};

type Manual = { id: string; received_on: string; amount_cents: number; left_cents: number; method: string; reference: string | null; payer_name: string | null; note: string | null;
  received_by: string | null; recorded_by: string | null; status: string; set_aside_reason: string | null; parts: Array<{ booking: string; amount_cents: number }>;
  suggest: Array<{ booking: string; renter: string | null; open_cents: number; status: string }> };
type SetAside = { receipt_number: string; sender_name: string | null; amount_cents: number; sent_at: string | null; bank_reference: string | null; reason: string | null };
type Aw = { task_id: string; title: string; detail: string | null; intent_id: string | null; created_at: string };
interface UnmatchedView { manual: Manual[]; bank: Array<{ id: string; posted_on: string; amount_cents: number; description: string }>; airwallex: Aw[]; etransfers_set_aside?: SetAside[];
  counts: { manual: number; manual_cents: number; bank: number; airwallex: number } }

function MatchOne({ r, ctx }: { r: Manual; ctx: ScreenCtx }) {
  const { act } = useCall();
  const [pending, run] = useRun();
  const [booking, setBooking] = useState(r.suggest[0]?.booking ?? '');
  const [covers, setCovers] = useState<'both' | 'deposit' | 'later'>('both');
  const [reason, setReason] = useState('');
  const [warn, setWarn] = useState<string[] | null>(null);
  const [msg, setMsg] = useState<Msg>(null);
  const match = (confirm: boolean) => run(async () => {
    const x = await act<Record<string, unknown>>('ops', 'money_in_match', { id: r.id, confirm, parts: [{ booking: booking.trim().toUpperCase(), covers, amount_cents: r.left_cents }] });
    if (!x.ok) { setMsg({ ok: false, text: x.message }); return; }
    if (x.data.needs_confirm) { setWarn((x.data.warnings as Array<{ text: string }>).map((w) => w.text)); return; }
    setWarn(null); setMsg({ ok: true, text: x.data.status === 'matched' ? `Matched to ${booking.toUpperCase()}.` : 'Waiting: the booking is closed and an Admin has a To do to revive it.' });
    ctx.reload();
  });
  const aside = (undo: boolean) => run(async () => {
    const x = await act('ops', 'money_in_set_aside', undo ? { id: r.id, undo: true } : { id: r.id, reason });
    setMsg(x.ok ? { ok: true, text: undo ? 'Back in the list.' : 'Set aside.' } : { ok: false, text: x.message });
    if (x.ok) ctx.reload();
  });
  if (r.status === 'set_aside') return <Button label="Put back" variant="ghost" size="sm" disabled={pending} onPress={() => aside(true)} />;
  return (
    <View style={{ gap: space.sm }} testID={`um-${r.id}`}>
      {r.suggest.length ? <Wrap>{r.suggest.map((s) => <Chip key={s.booking} on={booking === s.booking} onPress={() => setBooking(s.booking)}
        label={`${s.booking}${s.renter ? `, ${s.renter}` : ''} (${$(s.open_cents)} owed${s.status === 'expired' ? ', expired' : ''})`} />)}</Wrap> : null}
      <Field label="Booking number" value={booking} onChangeText={(t) => { setBooking(t); setWarn(null); }} placeholder="CC-10000" autoCapitalize="characters" testID="um-booking" />
      <Select label="What it is for" value={covers} onChange={setCovers} options={[['both', 'Rental and fees'], ['deposit', 'Deposit'], ['later', 'A later charge']]} />
      <Button label="Match" size="sm" disabled={pending || !booking.trim()} onPress={() => match(false)} testID="um-match" />
      {warn ? <Notice tone="warn"><View style={{ gap: space.xs }}>{warn.map((w, i) => <Text key={i} style={type.body}>{`• ${w}`}</Text>)}
        <Button label="Match anyway" size="sm" disabled={pending} onPress={() => match(true)} /></View></Notice> : null}
      <More label="Not a renter's payment" testID={`um-aside-${r.id}`}>
        <Field label="What it is" value={reason} onChangeText={setReason} />
        <Button label="Set aside" variant="outline" size="sm" disabled={pending || reason.trim().length < 3} onPress={() => aside(false)} />
      </More>
      <Said m={msg} />
    </View>
  );
}

function SetAsideNotice({ e, ctx }: { e: SetAside; ctx: ScreenCtx }) {
  const { act } = useCall();
  const [pending, run] = useRun();
  const [reason, setReason] = useState('');
  const [msg, setMsg] = useState<Msg>(null);
  const go = (decision: 'ignore' | 'reopen') => run(async () => {
    const x = await act('ops', 'etransfer_receipt_decide', { receipt: e.receipt_number, decision, reason });
    setMsg(x.ok ? { ok: true, text: decision === 'reopen' ? 'Back on the list.' : 'Reason changed.' } : { ok: false, text: x.message });
    if (x.ok) { setReason(''); ctx.reload(); }
  });
  const off = pending || reason.trim().length < 5;
  return (
    <View style={{ gap: space.sm }} testID={`um-et-${e.receipt_number}`}>
      <Field label="The right reason" value={reason} onChangeText={setReason} />
      <Row><Button label="Change the reason" variant="outline" size="sm" disabled={off} onPress={() => go('ignore')} /><Button label="Put back" variant="outline" size="sm" disabled={off} onPress={() => go('reopen')} /></Row>
      <Said m={msg} />
    </View>
  );
}

function LinkCard({ a, ctx }: { a: Aw; ctx: ScreenCtx }) {
  const { fn } = useCall();
  const [pending, run] = useRun();
  const [booking, setBooking] = useState('');
  const [as, setAs] = useState<'rental' | 'deposit'>('rental');
  const [msg, setMsg] = useState<Msg>(null);
  if (!a.intent_id) return null;
  const link = () => run(async () => {
    const r = (await fn('money.linkCardPayment', { booking: booking.trim().toUpperCase(), id: a.intent_id!, as, same_card: false, note: 'Linked from Unmatched payments' })) as { ok: boolean; message?: string };
    setMsg(r.ok ? { ok: true, text: `Linked to ${booking.toUpperCase()}.` } : { ok: false, text: r.message ?? 'Not linked.' });
    if (r.ok) ctx.reload();
  });
  return (
    <View style={{ gap: space.sm }} testID={`um-aw-${a.task_id}`}>
      <Field label="Booking number" value={booking} onChangeText={setBooking} placeholder="CC-10000" autoCapitalize="characters" />
      <Select label="As" value={as} onChange={setAs} options={[['rental', 'The rental'], ['deposit', 'The deposit']]} />
      <Button label="Link" size="sm" disabled={pending || !booking.trim()} onPress={link} />
      <Said m={msg} />
    </View>
  );
}

export const Unmatched: ClientComp<{ v: UnmatchedView; page: string; admin: boolean }> = ({ p, ctx }) => {
  const v = p.v;
  return (
    <View style={{ gap: space.md }} testID="unmatched">
      <Small>{v.counts.manual} recorded by hand ({$(v.counts.manual_cents)}) · {v.counts.bank} bank deposits · {v.counts.airwallex} Airwallex payments not on a booking.</Small>
      <Row><Button label="Record a payment" variant="outline" size="sm" onPress={() => ctx.open(`${p.page}?tab=record`)} /><Button label="Set aside" variant="outline" size="sm" onPress={() => ctx.open(`${p.page}?tab=unmatched&status=set_aside`)} /></Row>
      <Card><H3>Recorded by hand</H3>
        {v.manual.length === 0 ? <Small>Nothing waiting.</Small> : v.manual.map((r) => (
          <View key={r.id} style={{ gap: space.xs, paddingVertical: space.sm }}>
            <Text style={type.body}><Text style={type.label}>{$(r.left_cents)}</Text>{r.left_cents !== r.amount_cents ? ` left of ${$(r.amount_cents)}` : ''} · {METHOD[r.method] ?? r.method}{r.reference ? ` ${r.reference}` : ''} · {r.received_on}
              {r.payer_name ? ` · from ${r.payer_name}` : ''}{r.received_by ? ` · received by ${r.received_by}` : ''}{r.note ? ` · ${r.note}` : ''}{r.set_aside_reason ? ` · ${r.set_aside_reason}` : ''}</Text>
            {r.parts.length ? <Small>Already on {r.parts.map((x) => `${x.booking} (${$(x.amount_cents)})`).join(', ')}</Small> : null}
            <MatchOne r={r} ctx={ctx} />
          </View>))}
      </Card>
      {(v.etransfers_set_aside?.length ?? 0) > 0 ? <Card><H3>e-Transfer notices set aside</H3>
        {newestFirst(v.etransfers_set_aside!, 'sent_at').map((e) => (
          <View key={e.receipt_number} style={{ gap: space.xs, paddingVertical: space.sm }}>
            <Text style={type.body}><Text style={type.label}>{$(e.amount_cents)}</Text> · {e.receipt_number}{e.sender_name ? ` · from ${e.sender_name}` : ''}{e.sent_at ? ` · ${e.sent_at.slice(0, 10)}` : ''}{e.reason ? ` · ${e.reason}` : ''}</Text>
            <SetAsideNotice e={e} ctx={ctx} />
          </View>))}
      </Card> : null}
      <Card><H3>Bank deposits not matched</H3>
        {v.bank.length === 0 ? <Small>None.</Small> : <>
          {/* order: the longest waiting first */ v.bank.map((b) => <Text key={b.id} style={type.body}>{b.posted_on} · {$(b.amount_cents)} · {b.description}</Text>)}
          <Button label="Match them on Bank lines" variant="text" onPress={() => ctx.open(`${p.page}?tab=bank&status=unmatched`)} />
        </>}
      </Card>
      <Card><H3>Airwallex payments not on a booking</H3>
        {v.airwallex.length === 0 ? <Small>None.</Small> : v.airwallex.map((a) => (
          <View key={a.task_id} style={{ gap: space.xs, paddingVertical: space.sm }}>
            <Text style={type.body}>{a.title}</Text>{a.detail ? <Small>{a.detail}</Small> : null}
            {p.admin ? <LinkCard a={a} ctx={ctx} /> : <Small>An Admin links it to its booking.</Small>}
          </View>))}
      </Card>
    </View>
  );
};
