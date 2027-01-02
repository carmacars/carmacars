// Mirrors web/src/features/channel/ChannelPartners.tsx
import { newestFirst } from '@/ui/clients/common/rules';
import { useState } from 'react';
import { Text, View } from 'react-native';
import { useAct } from '../act';
import { color, font, space, type } from '@/theme';
import type { ClientComp } from '../types';
import { Appear, Badge, Button, Card, Check, Field, H3, Notice, P, Row, Small } from '@/ui/kit';
import { Muted, MsgNotice, confirmThen, when, type Msg } from './_ui';

// Admin > Settings > Channel partners (release 37, migration 2304): rental distribution partners, their markup and limits,
// their keys (shown once, revoked at once) and every call. Admins only.
interface ChannelState {
  enabled: boolean;
  partners: Array<{ id: string; name: string; status: string; markup_bps: number; commission_bps: number; allowed_classes: string[]; calls_per_minute: number; calls_today: number; partner_id: string | null;
    keys: Array<{ id: string; prefix: string; scopes: string[]; created_at: string; last_used_at: string | null; revoked_at: string | null }> }>;
  calls: Array<{ at: string; partner: string | null; key: string | null; call: string; ok: boolean; code: string | null }>;
}
const SCOPES: Array<[string, string, boolean]> = [['availability:read', 'Locations and cars', true], ['rates:read', 'Availability and prices', true],
  ['bookings:create', 'Send booking requests', false], ['bookings:cancel', 'Cancel their own requests', false]];
// A partner company's key (7394, REQ-1278) carries these two scopes only, never a listing scope.
const PARTNER_SCOPES: Array<[string, string, boolean]> = [['partner:availability', 'Available and busy days', true], ['partner:leads', 'Requests on their cars', true]];
const scopesOf = (pt: { partner_id: string | null }) => (pt.partner_id ? PARTNER_SCOPES : SCOPES);
const pct = (bps: number) => `${(bps / 100).toFixed(2).replace(/\.?0+$/, '')}%`;

export const ChannelPartners: ClientComp<{ s: ChannelState }> = ({ p, ctx }) => {
  const s = p.s;
  const act = useAct();
  const [pending, setPending] = useState(false);
  const [msg, setMsg] = useState<Msg>(null);
  const [key, setKey] = useState<{ partner: string; key: string } | null>(null);
  const [f, setF] = useState({ name: '', markup: '0', commission: '0', rpm: '60', classes: '' });
  const [scopes, setScopes] = useState<Record<string, Record<string, boolean>>>({});
  const run = async (action: string, args: Record<string, unknown>, ok: string, after?: (d: Record<string, unknown>) => void) => {
    setMsg(null); setPending(true);
    const r = await act<Record<string, unknown>>('admin', action, args);
    setPending(false);
    if (r.ok) { setMsg({ ok: true, text: ok }); after?.(r.data); ctx.reload(); } else setMsg({ ok: false, text: r.message });
  };
  const on = (pid: string, x: string, d: boolean) => scopes[pid]?.[x] ?? d;
  return (
    <View testID="channel-partners" style={{ gap: space.lg }}>
      {!s.enabled ? <Notice tone="warn">The channel API is off (Settings &gt; Program, channel_api_enabled): every partner key is refused.</Notice> : null}
      <Muted>Partners see only public car details and public prices with their markup: never a renter, an owner, a plate, a VIN, a cost or another partner.</Muted>
      <MsgNotice m={msg} />
      {key ? <View testID="channel-new-key"><Notice tone="info" title={`The key for ${key.partner}: copy it now, it is shown once`}><Text selectable style={[type.small, { color: color.ink }]}>{key.key}</Text></Notice></View> : null}

      <Appear><Card>
        <H3 style={{ marginBottom: space.md }}>Add a partner</H3>
        <Field label="Name" value={f.name} onChangeText={(x) => setF({ ...f, name: x })} maxLength={80} placeholder="VIPCars" />
        <Field label="Markup on our price (%)" value={f.markup} onChangeText={(x) => setF({ ...f, markup: x })} keyboardType="decimal-pad" />
        <Field label="Their commission (%)" value={f.commission} onChangeText={(x) => setF({ ...f, commission: x })} keyboardType="decimal-pad" />
        <Field label="Calls a minute" value={f.rpm} onChangeText={(x) => setF({ ...f, rpm: x })} keyboardType="number-pad" />
        <Field label="Classes they may sell (comma separated; empty: all)" value={f.classes} onChangeText={(x) => setF({ ...f, classes: x })} placeholder="economy, suv" autoCapitalize="none" />
        <Button label="Save the partner" disabled={pending} testID="channel-partner-save" onPress={() => void run('channel_partner_save', { name: f.name, markup_bps: Math.round(Number(f.markup || 0) * 100), commission_bps: Math.round(Number(f.commission || 0) * 100),
          calls_per_minute: Number(f.rpm || 60), allowed_classes: f.classes.split(',').map((x) => x.trim()).filter(Boolean) }, 'Partner saved.')} />
      </Card></Appear>

      {s.partners.map((pt) => (
        <Appear key={pt.id}><Card testID="channel-partner">
          <Row style={{ justifyContent: 'space-between', alignItems: 'flex-start' }}>
            <View style={{ flex: 1, gap: space.xs }}><H3>{pt.name}</H3><Badge label={pt.status === 'active' ? 'Active' : 'Paused'} tone={pt.status === 'active' ? 'ok' : 'muted'} /></View>
            <Button label={pt.status === 'active' ? 'Pause' : 'Resume'} variant="outline" disabled={pending} onPress={() => void run('channel_partner_save', { ...pt, status: pt.status === 'active' ? 'paused' : 'active' }, pt.status === 'active' ? 'Paused: its keys are refused.' : 'Active again.')} />
          </Row>
          <P style={{ marginTop: space.sm }}>Markup {pct(pt.markup_bps)} · commission {pct(pt.commission_bps)} · {pt.calls_per_minute} calls a minute · classes: {pt.allowed_classes.length ? pt.allowed_classes.join(', ') : 'all'} · {pt.calls_today} calls in the last day</P>
          {scopesOf(pt).map(([x, label, d]) => <Check key={x} label={label} on={on(pt.id, x, d)} onChange={(v) => setScopes({ ...scopes, [pt.id]: { ...scopes[pt.id], [x]: v } })} />)}
          <Button label="Make a key" style={{ marginTop: space.sm }} disabled={pending} testID="channel-key-create" onPress={() => void run('channel_key_create', { partner: pt.id, scopes: scopesOf(pt).filter(([x, , d]) => on(pt.id, x, d)).map(([x]) => x) }, 'Key made.', (d) => setKey({ partner: pt.name, key: String(d.new_key ?? '') }))} />
          <Muted>A listing partner gets the two ticked boxes only: its key reads prices and availability and cannot send or cancel anything.</Muted>
          {newestFirst(pt.keys, 'created_at').map((k) => (
            <View key={k.id} style={{ marginTop: space.sm }}>
              <Text style={[type.body, { fontFamily: font.mono }]}>{k.prefix}…</Text>
              <Small>{k.scopes.join(', ')} · made {when(k.created_at)} · used {when(k.last_used_at)}{k.revoked_at ? ` · revoked ${when(k.revoked_at)}` : ''}</Small>
              {!k.revoked_at ? <View style={{ alignItems: 'flex-start', marginTop: space.xs }}><Button label="Revoke" variant="danger" disabled={pending} testID="channel-key-revoke"
                onPress={() => confirmThen('Revoke this key? The partner is refused at once.', () => void run('channel_key_revoke', { id: k.id }, 'Key revoked.'))} /></View> : null}
            </View>))}
        </Card></Appear>))}

      <Card>
        <H3>Call log (last 100)</H3>
        {s.calls.length ? <View testID="channel-calls">{newestFirst(s.calls, 'at').map((c, i) => (
          <View key={i} style={{ marginTop: space.sm }}>
            <Text style={[type.label]}>{c.partner ?? 'unknown key'} {c.key ? `· ${c.key}` : ''}</Text>
            <Small>{when(c.at)} · {c.call} · {c.ok ? 'Answered' : `Refused (${c.code})`}</Small>
          </View>))}</View> : <Small>No calls yet.</Small>}
      </Card>
    </View>
  );
};
