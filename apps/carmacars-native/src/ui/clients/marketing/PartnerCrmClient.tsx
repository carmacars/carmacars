// Mirrors web/src/features/partner-crm/PartnerCrmClient.tsx
import { useState } from 'react';
import { Text, TextInput, View } from 'react-native';
import { useAct } from '../act';
import { color, radius, space, type } from '@/theme';
import type { ClientComp } from '../types';
import { Button, Field, Notice, Row, Small } from '@/ui/kit';
import { useCopy } from './_ui';

// Admin > Settings > Partners > a partner (migration 0147): the connect form and the Test connection and Run sync now
// buttons. The token field is a password field, cleared after sending; the page never shows the token again (only its
// last four characters).
type Msg = { tone: 'ok' | 'error'; text: string } | null;
const WHY = 'Connect the partner first: paste their token above';

export const ConnectForm: ClientComp<{ partnerId: string; connected: boolean; locationId: string | null; hint: string | null }> = ({ p, ctx }) => {
  const act = useAct();
  const [token, setToken] = useState('');
  const [loc, setLoc] = useState(p.locationId ?? '');
  const [errs, setErrs] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState<Msg>(null);
  const [pending, setPending] = useState(false);
  const submit = async () => {
    setMsg(null); setErrs({}); setPending(true);
    const r = await act<{ store: string; token_hint: string; test: { ok: boolean; error?: string | null }; sync?: { ok: boolean; error?: string | null } | null }>('fn', 'marketing.connectPartnerCrm', { partnerId: p.partnerId, token, locationId: loc });
    setPending(false);
    setToken('');
    if (!r.ok) { setErrs(r.fieldErrors ?? {}); setMsg({ tone: 'error', text: r.message }); return; }
    const d = r.data;
    const parts = [`Saved in the ${d.store === 'vault' ? 'vault' : 'database stand-in (local only)'}, ending ${d.token_hint}.`,
      d.test.ok ? 'Test connection passed.' : `Test connection failed: ${d.test.error ?? 'no answer'}.`,
      d.sync ? (d.sync.ok ? 'First sync done.' : `First sync: ${d.sync.error ?? 'failed'}.`) : null].filter(Boolean);
    setMsg({ tone: d.test.ok && (!d.sync || d.sync.ok) ? 'ok' : 'error', text: parts.join(' ') });
    ctx.reload();
  };
  return (
    <View testID="crm-connect-form">
      <Field label={p.connected ? `New Private Integration token (replaces the one ending ${p.hint ?? '????'})` : 'Their Private Integration token'} value={token} onChangeText={setToken} secureTextEntry autoCapitalize="none" autoCorrect={false}
        placeholder="pit-..." error={errs.token} help="Kept in the vault. Never shown again, never emailed, never in the code." testID="crm-token" />
      <Field label="Their location ID" value={loc} onChangeText={setLoc} autoCapitalize="none" autoCorrect={false} error={errs.location_id}
        help="In their GoHighLevel address: app.gohighlevel.com/v2/location/THIS-PART/..." testID="crm-location" />
      {msg ? <View testID="crm-connect-result"><Notice tone={msg.tone === 'ok' ? 'ok' : 'bad'}>{msg.text}</Notice></View> : null}
      <View style={{ alignItems: 'flex-start', marginTop: space.sm }}><Button label={pending ? 'Connecting' : p.connected ? 'Replace the token' : 'Connect'} busy={pending} onPress={() => void submit()} testID="crm-connect" /></View>
    </View>
  );
};

export const RunButtons: ClientComp<{ partnerId: string; connected: boolean }> = ({ p, ctx }) => {
  const act = useAct();
  const [msg, setMsg] = useState<Msg>(null);
  const [pending, setPending] = useState(false);
  const go = async (kind: 'test' | 'sync') => {
    setMsg(null); setPending(true);
    const r = await act<{ ok: boolean; error: string | null; busy?: boolean; counts?: Record<string, unknown> }>('fn', kind === 'test' ? 'marketing.testPartnerCrm' : 'marketing.syncPartnerCrmNow', { partnerId: p.partnerId });
    setPending(false);
    if (!r.ok) { setMsg({ tone: 'error', text: r.message }); return; }
    const d = r.data;
    const c = d.counts ?? {};
    const sum = kind === 'sync' && d.ok ? ` ${Number(c.cars ?? 0)} cars shared (${Number(c.created ?? 0)} added, ${Number(c.updated ?? 0)} changed, ${Number(c.unchanged ?? 0)} unchanged, ${Number(c.removed ?? 0)} removed).` : '';
    setMsg(d.ok ? { tone: 'ok', text: kind === 'test' ? 'Test connection passed.' : `Sync done.${sum}` } : { tone: 'error', text: d.busy ? 'A sync is already running. Try again in a minute.' : d.error ?? 'Failed.' });
    ctx.reload();
  };
  return (
    <View style={{ gap: space.sm }}>
      <Row>
        <Button label={pending ? 'Working' : 'Test connection'} variant="outline" disabled={pending || !p.connected} onPress={() => void go('test')} testID="crm-test" />
        <Button label={pending ? 'Working' : 'Run sync now'} disabled={pending || !p.connected} onPress={() => void go('sync')} testID="crm-sync-now" />
      </Row>
      {!p.connected ? <Small>{WHY}</Small> : null}
      {msg ? <View testID="crm-run-result"><Small style={msg.tone === 'error' ? { color: color.red } : undefined}>{msg.text}</Small></View> : null}
    </View>
  );
};

export const CopyField: ClientComp<{ label: string; value: string; testId?: string }> = ({ p }) => {
  const [copied, copy] = useCopy();
  return (
    <View style={{ marginBottom: space.md }}>
      <Text style={type.label}>{p.label}</Text>
      <Row style={{ marginTop: space.xs }}>
        <TextInput testID={p.testId} accessibilityLabel={p.label} editable={false} selectTextOnFocus value={p.value} style={[type.body, { flex: 1, borderWidth: 1, borderColor: color.line, borderRadius: radius.sm, padding: space.md, backgroundColor: color.field }]} />
        <Button label={copied ? 'Copied' : 'Copy'} variant="outline" onPress={() => void copy(p.value)} />
      </Row>
    </View>
  );
};
