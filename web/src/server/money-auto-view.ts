import 'server-only';
import { rpc } from '@/lib/db/repo';
import type { MoneyAutoView } from '@/features/money-auto/model';

// REQ-1446: the Admin's page. The database checks the Admin, two-step sign-in and that no agent presses these.
const SR = { role: 'service_role' as const };

export async function moneyAutoView(userId: string): Promise<MoneyAutoView> {
  return (await rpc('server_money_auto_view' as never, { p_by: userId } as never, SR)) as unknown as MoneyAutoView;
}
export async function moneyAutoSet(userId: string, aal: string, mode: string): Promise<void> {
  await rpc('server_money_auto_set' as never, { p_by: userId, p_aal: aal, p_mode: mode } as never, SR);
}
export async function moneyAutoAllow(userId: string, aal: string, kind: string, item: string, reason: string): Promise<void> {
  await rpc('server_money_auto_allow' as never, { p_by: userId, p_aal: aal, p_kind: kind, p_item: item, p_reason: reason } as never, SR);
}

export async function moneyAutoUnconfirmed(by: string, owner: string): Promise<{ id: string; last4: string | null; holder: string | null } | null> {
  return (await rpc('server_money_auto_unconfirmed' as never, { p_by: by, p_owner: owner } as never, { role: 'service_role' })) as never;
}
