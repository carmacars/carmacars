import { useState } from 'react';
import { View } from 'react-native';
import { space } from '@/theme';
import { newestFirst } from '../common/rules';
import type { ClientCtx } from '../types';
import { fmt, when } from './pure';
import { Btn, Msg, refusal, Small, Tone, useMoneyAct, useRun, type MsgState } from './parts';

// REQ-978: web/src/features/money/PayLinks.tsx, every card pay link of the booking with where it stands, and Resend: the same
// amount and purpose by text or email (an open link is cancelled first, so only one link can be paid).
export interface PayLinkRow { id: string; kind: string; covers: string; amount_cents: number; channel: string; status: string; created_at: string; expires_at: string; last_error: string | null;
  opened_at?: string | null; completed_at?: string | null; expired?: boolean }
const PURPOSE: Record<string, string> = { rental: 'rental', fees: 'fees', both: 'rental and fees', later: 'extra charge', deposit: 'deposit', balance: 'balance' };

function state(q: PayLinkRow): { word: string; tone: 'amber' | 'light' | 'dark' } {
  if (q.status === 'paid') return { word: 'Paid', tone: 'dark' };
  if (q.status === 'failed') return { word: 'Failed', tone: 'amber' };
  if (q.status === 'cancelled') return { word: 'Cancelled', tone: 'light' };
  if (q.status === 'expired' || q.expired) return { word: 'Expired', tone: 'light' };
  return { word: q.opened_at ? 'Opened' : 'Sent', tone: 'amber' };
}

export function PayLinks({ booking, requests, mayCollect, hasMobile, ctx }: { booking: string; requests: PayLinkRow[]; mayCollect: boolean; hasMobile: boolean; ctx: ClientCtx }) {
  const { fn, offers } = useMoneyAct();
  const [msg, setMsg] = useState<MsgState>(null);
  const [pending, run] = useRun();
  const links = newestFirst(requests.filter((q) => q.channel !== 'device'), 'created_at');
  if (!links.length) return null;
  const resend = (q: PayLinkRow, channel: 'text' | 'email') => run(async () => {
    if (q.status === 'open' && !q.expired) { const c = await offers('payreq_cancel', { id: q.id }); if (!c.ok) { setMsg({ ok: false, text: refusal(c) }); return; } }
    const r = await fn<{ sent?: { ok: boolean; reason?: string } | null }>('money.startCardRequest', { booking, kind: q.kind, covers: q.covers, amount_cents: q.kind === 'charge' ? q.amount_cents : null,
      reason: q.kind === 'hold' ? 'Security deposit' : `Pay link sent again (${PURPOSE[q.covers] ?? q.covers})`, channel });
    setMsg(!r.ok ? { ok: false, text: refusal(r) } : r.data.sent?.ok === false ? { ok: false, text: `A new link was made but not sent: ${r.data.sent.reason ?? 'no contact'}.` } : { ok: true, text: `Sent again by ${channel}.` });
    ctx.reload();
  });
  return (
    <View testID="bm-pay-links" style={{ marginTop: space.sm }}>
      <Small strong>Pay links</Small>
      {links.map((q) => { const s = state(q); return (
        <View key={q.id} testID="bm-pay-link" style={{ marginTop: space.sm }}>
          <Tone label={s.word} tone={s.tone} />
          <Small>{`${q.kind === 'hold' ? 'Deposit hold' : q.kind === 'setup' ? 'Save a card' : fmt(q.amount_cents)}${PURPOSE[q.covers] ? ` for the ${PURPOSE[q.covers]}` : ''}, sent by ${q.channel} ${when(q.created_at)}${q.opened_at ? `, opened ${when(q.opened_at)}` : ''}${q.status === 'paid' && q.completed_at ? `, paid ${when(q.completed_at)}` : ''}${q.status === 'open' && !q.expired ? `, open until ${when(q.expires_at)}` : ''}${q.last_error ? `: ${q.last_error}` : ''}`}</Small>
          {mayCollect && q.status !== 'paid' ? <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
            {hasMobile ? <Btn kind="quiet" label="Resend by text" disabled={pending} onPress={() => resend(q, 'text')} /> : null}
            <Btn kind="quiet" label="Resend by email" disabled={pending} onPress={() => resend(q, 'email')} />
          </View> : null}
        </View>); })}
      <Msg msg={msg} />
    </View>
  );
}
