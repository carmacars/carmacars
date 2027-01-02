import { useState } from 'react';
import { Text, View } from 'react-native';
import type { ClientComp } from '../types';
import { color, font, radius, space, type } from '@/theme';
import { Badge, Button, Field, Notice, Small, Wrap } from '@/ui/kit';
import { small, useFn } from './parts';

// features/licence/LicenceChecks (release 31, D2; 0602): the licence reader's lines for staff, then the primary driver swap
// panel (PrimarySwapBox) on the document review and the field and counter verify pages.
type LicenceRead = { source?: 'barcode' | 'photo' | string; full_name?: string | null; date_of_birth?: string | null; licence_number?: string | null;
  licence_class?: string | null; expires_on?: string | null; issuer?: string | null };
type LicenceCheck = { key: string; label: string; ok: boolean | null; detail?: string | null };
type PrimarySwap = { state: 'needed' | 'resolved' | 'undone' | 'overridden'; from_name?: string | null; to_name?: string | null; issuer?: string | null; reason?: string | null };

export const LicenceChecks: ClientComp<{ read?: LicenceRead | null; checks?: LicenceCheck[] }> = ({ p }) => {
  const { read, checks } = p;
  if (!checks?.length || checks.every((c) => c.ok === null)) return read && Object.keys(read).length ? null : <Small>Not read yet.</Small>;
  return (
    <View testID="licence-checks">
      {read && (read.full_name || read.issuer) ? (
        <Text style={[type.small, { marginBottom: space.sm }]}>Read from the {read.source === 'barcode' ? 'back’s barcode' : 'photo'}: {[read.full_name, read.date_of_birth && `born ${read.date_of_birth}`, read.licence_number,
          read.licence_class && `class ${read.licence_class}`, read.expires_on && `expires ${read.expires_on}`, read.issuer].filter(Boolean).join(' · ')}</Text>) : null}
      <View style={{ gap: space.sm }}>
        {checks.filter((c) => c.ok !== null || c.key === 'province').map((c) => (
          <View key={c.key} testID={`licence-check-${c.key}`} style={{ flexDirection: 'row', alignItems: 'flex-start', gap: space.sm }}>
            <Badge label={c.ok === null ? 'Not checked' : c.ok ? 'Pass' : 'Flag'} tone={c.ok === false ? 'red' : 'muted'} />
            <Text style={[type.body, { flex: 1 }]}>{c.label}{c.detail ? `: ${c.detail}` : ''}</Text>
          </View>))}
      </View>
    </View>
  );
};

const STATE: Record<PrimarySwap['state'], string> = { needed: 'Primary driver: Ontario licence needed. Pickup is blocked until it is met.', resolved: 'Met: the main driver holds an Ontario licence.',
  undone: 'Undone by an Admin: the first main driver is back.', overridden: 'Let go for this booking (staff or an Admin)' };

export const PrimarySwapBox: ClientComp<{ booking: string; swap: PrimarySwap; canDecide?: boolean }> = ({ p, ctx }) => {
  const fn = useFn();
  const { booking, swap } = p;
  const canDecide = p.canDecide ?? true;
  const [reason, setReason] = useState('');
  const [openAdmin, setOpenAdmin] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const decide = async (action: 'undo' | 'override') => {
    setBusy(true);
    const r = await fn('primarySwap', { booking, action, reason: reason.trim() }).catch(() => null);
    setBusy(false);
    const m = r?.ok ? { ok: true, text: action === 'undo' ? 'Undone: the first main driver is back.' : 'Let go: pickup can go ahead.' } : { ok: false, text: r && !r.ok ? r.message : 'Something went wrong. Try again.' };
    setMsg(m); if (m.ok) ctx.reload();
  };
  const short = reason.trim().length < 5;
  return (<>
    <View testID="primary-swap" style={{ borderRadius: radius.md, padding: space.md, marginBottom: space.md, backgroundColor: swap.state === 'needed' ? color.warnSoft : color.field, gap: space.xs }}>
      <Text style={[type.body, { fontFamily: font.semi, color: color.ink }]}>Main driver{swap.state === 'needed' ? ': Ontario licence needed' : ''}</Text>
      <Text style={type.body}>{swap.from_name ?? 'The main driver'}’s licence is from {swap.issuer ?? 'outside Ontario'}: moved to additional driver.{swap.to_name ? ` New main driver: ${swap.to_name}.` : ' No new main driver yet.'}</Text>
      <Text style={type.body}>{STATE[swap.state]}{swap.state === 'overridden' && swap.reason ? `: ${swap.reason}` : ''}</Text>
      {swap.state === 'needed' && canDecide ? <>
        <Button label="Let it go (staff) or undo (Admin)" variant="ghost" style={small} onPress={() => setOpenAdmin((o) => !o)} testID="primary-swap-admin" hint={openAdmin ? 'Hides the choices' : 'Shows the choices'} />
        {openAdmin ? <View>
          <Field label="Reason (needed to let it go)" value={reason} onChangeText={setReason} testID="primary-swap-reason" />
          <Wrap>
            <Button label="Undo the swap" variant="outline" style={small} disabled={busy} onPress={() => void decide('undo')} testID="primary-swap-undo" />
            <Button label="Let it go" variant="outline" style={small} disabled={busy || short} onPress={() => void decide('override')} testID="primary-swap-override"
              hint={short ? 'Write the reason first (5 characters or more)' : undefined} />
          </Wrap>
          {short ? <Small>Write the reason first (5 characters or more)</Small> : null}
        </View> : null}
      </> : null}
    </View>
    {msg ? <Notice tone={msg.ok ? 'ok' : 'bad'}>{msg.text}</Notice> : null}
  </>);
};
