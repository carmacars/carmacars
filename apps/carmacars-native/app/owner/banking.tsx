import { Stack } from 'expo-router';
import { Busy, Failed, H1, Screen } from '@/ui/kit';
import { BankingTab, Purpose, useOwnerMoney } from '@/ui/owner-money';
import { BANKING } from '../../../../web/src/features/app-words/owner-money.ts';

// Banking (web /owner/banking, the Banking tab of Account: app/owner/account/BankingTab.tsx): where we pay you, the automatic
// debit of the fees and the saved payment methods. A saved form reads the account again, as the site refreshes the page.
export default function BankingScreen() {
  const m = useOwnerMoney();
  if (m.loading) return <Busy label="Loading your banking" />;
  if (!m.data) return <Failed message={m.error ?? 'This page could not be loaded.'} onRetry={m.reload} />;
  return (
    <Screen onRefresh={m.reload} refreshing={m.refreshing} testID="owner-banking">
      <Stack.Screen options={{ title: BANKING.title }} />
      <H1>{BANKING.title}</H1>
      <Purpose>{BANKING.purpose}</Purpose>
      <BankingTab d={m.data} onSaved={m.reload} />
    </Screen>
  );
}
