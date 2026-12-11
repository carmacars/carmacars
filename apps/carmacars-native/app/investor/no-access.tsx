import { Stack } from 'expo-router';
import { NO_ACCESS } from '@/logic/investor';
import { NoAccess } from '@/ui/investor';

// /investor/no-access: an account with no investments (features/access/Access.tsx NoAccess).
export default function InvestorNoAccess() {
  return <><Stack.Screen options={{ title: NO_ACCESS.title }} /><NoAccess /></>;
}
