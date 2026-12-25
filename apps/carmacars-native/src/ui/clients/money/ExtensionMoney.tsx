import { newestFirst } from '@/ui/clients/common/rules';
import { useState } from 'react';
import { Text, View } from 'react-native';
import { color, space, type } from '@/theme';
import type { ClientComp, ClientCtx } from '../types';
import { Act } from '../common/act';
import { money, when } from './pure';
import { B, Btn, Panel, refusal, Tone, useMoneyAct, useRun } from './parts';

// REQ-842: web/src/features/money/ExtensionMoney.tsx#ExtensionMoney: the money of each approved extension.
export interface ExtensionRow {
  id: string; seq: number; status: string; new_return_at: string; previous_return_at: string;
  money?: { amount_cents: number; state: string; paid: boolean; paid_at: string | null; method: string | null; method_label: string | null; card: string | null;
    reference: string | null; recorded_by: string | null; handler: string | null; handled_by: string | null; may_charge: boolean;
    link: { status: string; sent_at: string | null } | null };
}
const METHODS: Array<[string, string]> = [['e_transfer', 'e-Transfer'], ['cash', 'Cash'], ['cheque', 'Cheque'], ['bank_transfer', 'Bank transfer'], ['other', 'Another way']];
function how(m: NonNullable<ExtensionRow['money']>): string {
  if (!m.paid) return m.link ? `Pay link ${m.link.status}${m.link.sent_at ? `, sent ${when(m.link.sent_at)}` : ''}` : 'Not charged yet';
  const way = m.card ? `${m.card}` : (m.method_label ?? m.method ?? '');
  return [way, m.reference ? `ref. ${m.reference}` : '', m.paid_at ? when(m.paid_at) : '', m.recorded_by ? `by ${m.recorded_by}` : ''].filter(Boolean).join(', ');
}

interface Props { rows: ExtensionRow[]; booking: string; refresh: string[]; salespeople: Array<[string, string]> }
export const ExtensionMoney: ClientComp<Props> = ({ p, ctx }) => <Ext {...p} ctx={ctx} />;

function Ext({ rows, booking, refresh, salespeople, ctx }: Props & { ctx: ClientCtx }) {
  const { fn } = useMoneyAct();
  const [pending, run] = useRun();
  const [msg, setMsg] = useState<{ id: string; ok: boolean; text: string } | null>(null);
  const shown = rows.filter((r) => ['approved', 'confirmed'].includes(r.status) && r.money);
  if (!shown.length) return null;
  const charge = (r: ExtensionRow) => run(async () => {
    const x = await fn<{ ok: boolean; message?: string }>('money.chargeExtensionCard', { booking, extension: r.id });
    setMsg({ id: r.id, ok: x.ok && x.data.ok, text: x.ok ? (x.data.ok ? 'Charged to the card on file: the extension is confirmed.' : x.data.message ?? 'Not charged.') : refusal(x) });
    ctx.reload();
  });
  const to: Array<[string, string]> = [['', 'Choose who'], ...salespeople, ['admin', 'Admin']];
  return (
    <Panel title="Extensions" testID="extension-money">
      {newestFirst(shown, 'new_return_at').map((r) => {
        const m = r.money!;
        return (
          <View key={r.id} testID={`extension-money-${r.seq}`} style={{ gap: space.xs, marginBottom: space.md }}>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.sm }}>
              <Text style={[type.body, { color: color.ink, flexShrink: 1 }]}>Extension {r.seq}: to {when(r.new_return_at)}, <B>{money(m.amount_cents)}</B></Text>
              <Tone label={m.paid ? 'Paid' : 'Waiting for payment'} tone={m.paid ? 'dark' : 'light'} testID={`extension-state-${r.seq}`} />
            </View>
            <Text style={type.small}>{how(m)}. Handled by {m.handler ?? 'nobody'}.</Text>
            {!m.paid && m.may_charge ? <Btn label="Charge the card on file" disabled={pending} busy={pending} onPress={() => charge(r)} testID={`extension-charge-${r.seq}`} /> : null}
            {!m.paid ? <Act ctx={ctx} ops action="extension_record_payment" payload={{ extension: r.id }} label="Record a payment" testId={`extension-record-${r.seq}`} refresh={refresh} done="Recorded: the extension is confirmed."
              fields={[{ name: 'method', label: 'How it was received', type: 'select', options: METHODS, required: true },
                { name: 'reference', label: 'Reference (an e-Transfer needs it)', type: 'text' }, { name: 'received_on', label: 'Received on', type: 'date' },
                { name: 'note', label: 'Note', type: 'text' }]} /> : null}
            <Act ctx={ctx} ops action="extension_assign" payload={{ extension: r.id }} label="Give to" testId={`extension-assign-${r.seq}`} refresh={refresh} done="Given."
              fields={[{ name: 'to', label: 'Who handles it (the commission is theirs)', type: 'select', options: to, required: true }, { name: 'reason', label: 'Reason', type: 'text', required: true }]} />
            {msg?.id === r.id ? <Text accessibilityLiveRegion="polite" style={[type.small, !msg.ok && { color: color.red }]}>{msg.text}</Text> : null}
          </View>
        );
      })}
    </Panel>
  );
}
