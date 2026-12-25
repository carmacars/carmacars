import { useState } from 'react';
import { Platform } from 'react-native';
import { useApp } from '@/app-state';
import { openSite } from '@/native';
import { ListGroup, ListRow } from '@/ui/list';
import { Notice } from '@/ui/kit';
import type { IconName } from '@/ui/icons';

// REQ-1179 / REQ-1180: "Add to Apple Wallet" for every pass the signed-in account may hold, in one place (profile).
// The server decides: me.pass answers 404 for a pass this account has no use for, and the row says so instead of failing.
// iPhone only, and only once the server has its Pass Type ID certificate (config.wallet).
type Kind = 'sales' | 'admin' | 'incident' | 'tracker';
const ICON: Record<Kind, IconName> = { incident: 'shield', sales: 'money', admin: 'chart', tracker: 'pin' };
interface Row { kind: Kind; label: string; hint: string }

export function WalletPasses() {
  const { api, me, config } = useApp();
  const [busy, setBusy] = useState<Kind | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  if (Platform.OS !== 'ios' || !config?.wallet || !me) return null;
  const r = me.roles;
  const sales = r.admin || r.va === 'sales' || !!r.va_functions?.includes('sales');
  const rows: Row[] = [
    ...(r.renter ? [{ kind: 'incident' as const, label: 'Incident card', hint: 'What to do in an accident or breakdown, and our number' }] : []),
    ...(sales ? [{ kind: 'sales' as const, label: 'My commissions', hint: 'Days booked, your tier and what you earned this month' }] : []),
    ...(r.admin ? [{ kind: 'admin' as const, label: 'Admin pulse', hint: 'Cars out and visitors now, updated every 15 minutes' }] : []),
    ...(r.tracker_client ? [{ kind: 'tracker' as const, label: 'My trackers', hint: 'Your trackers and their last status' }] : [])
  ];
  const add = async (kind: Kind) => {
    setBusy(kind); setMsg(null);
    const res = await api.call('me.pass', { body: { kind } });
    setBusy(null);
    if (res.ok) await openSite(res.data.url); else setMsg(res.code === 'not_found' ? 'There is nothing to put on this pass yet.' : res.message);
  };
  if (!rows.length) return null;
  return (
    <>
      {msg ? <Notice tone="warn">{msg}</Notice> : null}
      <ListGroup title="Apple Wallet">
        {rows.map((x) => <ListRow key={x.kind} icon={ICON[x.kind]} label={`Add ${x.label}`} hint={x.hint} onPress={() => void add(x.kind)} busy={busy === x.kind} testID={`wallet-${x.kind}`} />)}
      </ListGroup>
    </>
  );
}
