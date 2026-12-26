// Mirrors web/src/features/api-access/ApiAccessAdmin.tsx
import { useState } from 'react';
import { Alert, Text, View } from 'react-native';
import { Button, Check, Field, H3, Notice, Small } from '@/ui/kit';
import { Pick, useCall, useCopy } from './_ui';
import { color, font, type } from '@/theme';
import type { ClientComp } from '../types';

const SCOPES = ['bookings:read', 'bookings:write', 'owners:read', 'owners:write', 'requests:read', 'requests:write', 'admin:read', 'admin:write'] as const;
const SCOPE_LABEL: Record<string, string> = {
  'bookings:read': 'Read bookings', 'bookings:write': 'Change booking details', 'owners:read': 'Read owners', 'owners:write': 'Change owner details',
  'requests:read': 'Read requests', 'requests:write': 'Change requests',
  'admin:read': 'Read settings, cars, staff and hiring', 'admin:write': 'Act as the Admin (each change previewed, then confirmed)'
};

export const NewKey: ClientComp<{ admins: Array<{ user_id: string; email: string }> }> = ({ p, ctx }) => {
  const { busy, fn } = useCall();
  const [user, setUser] = useState(p.admins[0]?.user_id ?? '');
  const [name, setName] = useState('');
  const [scopes, setScopes] = useState<string[]>(SCOPES.filter((s) => s.endsWith(':read')));
  const [made, setMade] = useState<{ secret: string; name: string } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [copied, copy] = useCopy();
  return (
    <View testID="api-new-key">
      <Pick label="For" value={user} options={p.admins.map((a) => [a.user_id, a.email] as [string, string])} onChange={setUser} />
      <Field label="Name" value={name} onChangeText={setName} maxLength={80} placeholder="Claude Code on my laptop" />
      <H3>Scopes</H3>
      <Check sw label="Everything" on={scopes.length === SCOPES.length} onChange={(on) => setScopes(on ? [...SCOPES] : SCOPES.filter((s) => s.endsWith(':read')))} />
      {SCOPES.map((s) => <Check sw key={s} label={SCOPE_LABEL[s] ?? s} on={scopes.includes(s)} onChange={(on) => setScopes(on ? [...scopes, s] : scopes.filter((x) => x !== s))} />)}
      <Button label={busy ? 'Creating' : 'Create the key'} busy={busy} testID="api-key-create" onPress={async () => {
        setErr(null); setMade(null);
        const r = await fn<{ secret: string; name: string }>('settings.createApiKey', { user_id: user, name, scopes });
        if (r.ok) { setMade(r.data); ctx.reload(); } else setErr(r.message);
      }} />
      {err ? <Notice tone="bad">{err}</Notice> : null}
      {made ? (
        <View testID="api-key-secret">
          <Notice tone="ok">{`${made.name}: copy the key now. It is shown only this once; CarmaCars keeps only a fingerprint of it.`}</Notice>
          <Text selectable style={[type.body, { color: color.ink, fontFamily: font.mono }]}>{made.secret}</Text>
          <Button label={copied ? 'Copied' : 'Copy the key'} variant="outline" onPress={() => copy(made.secret)} />
        </View>
      ) : null}
    </View>
  );
};

export const KeyPayouts: ClientComp<{ id: string; label: string; on: boolean }> = ({ p, ctx }) => {
  const { busy, fn } = useCall();
  const [err, setErr] = useState<string | null>(null);
  const go = async () => { setErr(null); const r = await fn('settings.setKeyPayouts', { id: p.id, on: !p.on }); if (r.ok) ctx.reload(); else setErr(r.message); };
  return (
    <View>
      <Button label={busy ? 'Saving' : p.on ? 'Stop payouts' : 'Allow payouts'} variant="outline" busy={busy} testID="api-key-payouts"
        onPress={() => (p.on ? void go() : Alert.alert(`Let ${p.label} send payouts?`, 'Whoever holds it can send money, up to the daily limit.', [{ text: 'Cancel', style: 'cancel' }, { text: 'Allow payouts', onPress: () => void go() }]))} />
      {err ? <Small>{err}</Small> : null}
    </View>
  );
};

export const RevokeKey: ClientComp<{ id: string; label: string }> = ({ p, ctx }) => {
  const { busy, fn } = useCall();
  const [err, setErr] = useState<string | null>(null);
  const go = async () => { const r = await fn('settings.revokeApiKey', { id: p.id }); if (r.ok) ctx.reload(); else setErr(r.message); };
  return (
    <View>
      <Button label={busy ? 'Revoking' : 'Revoke'} variant="danger" busy={busy} testID="api-key-revoke"
        onPress={() => Alert.alert(`Revoke ${p.label}?`, 'It stops working at once.', [{ text: 'Cancel', style: 'cancel' }, { text: 'Revoke', style: 'destructive', onPress: () => void go() }])} />
      {err ? <Small>{err}</Small> : null}
    </View>
  );
};
