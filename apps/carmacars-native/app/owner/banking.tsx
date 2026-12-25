import { Stack, useRouter } from 'expo-router';
import { useApp, useLoad } from '@/app-state';
import { AccountTabs } from '@/ui/owner-account';
import { Busy, Failed, Screen } from '@/ui/kit';
import { BankingTab, Purpose, useOwnerMoney } from '@/ui/owner-money';
import { BANKING } from '../../../../web/src/features/app-words/owner-money.ts';

// Banking (web /owner/banking, the Banking tab of Account: app/owner/account/BankingTab.tsx): where we pay you, the automatic
// debit of the fees and the saved payment methods. A saved form reads the account again, as the site refreshes the page.
export default function BankingScreen() {
  const m = useOwnerMoney();
  const { api } = useApp();
  const router = useRouter();
  const acc = useLoad<{ unread: number; banking: number }>('owner.account', () => api.call('owner.account') as Promise<{ ok: true; data: { unread: number; banking: number } } | { ok: false; code: string; message: string }>);
  if (m.loading) return <Screen grouped><Busy label="Loading your banking" /></Screen>;
  if (!m.data) return <Failed message={m.error ?? 'This page could not be loaded.'} onRetry={m.reload} />;
  return (
    <Screen grouped onRefresh={m.reload} refreshing={m.refreshing} testID="owner-banking">
      <Stack.Screen options={{ title: BANKING.title }} />
      <Purpose>{BANKING.purpose}</Purpose>
      <AccountTabs current="banking" counts={{ notifications: acc.data?.unread ?? 0, banking: acc.data?.banking ?? 0 }} onPick={(k) => { if (k !== 'banking') router.replace(`/owner/account?tab=${k}` as never); }} />
      <BankingTab d={m.data} onSaved={m.reload} />
    </Screen>
  );
}
