import { Stack, useRouter } from 'expo-router';
import { Card, H1, H2, Screen, Small } from '@/ui/kit';
import { CarAdd, CsvImport, P } from '@/ui/partner';

// Add cars (web app/owner/partner/add/page.tsx, REQ-989): one car, or a spreadsheet of cars.
export default function PartnerAdd() {
  const router = useRouter();
  return (
    <Screen testID="partner-add">
      <Stack.Screen options={{ title: P.addCar }} />
      <H1>{P.addCar}</H1>
      <Small style={{ marginBottom: 12 }}>{P.addLead}</Small>
      <Card><H2 style={{ marginTop: 0 }}>One car</H2><CarAdd onDone={() => router.replace('/owner/partner')} /></Card>
      <Card><H2 style={{ marginTop: 0 }}>A spreadsheet of cars</H2><CsvImport /></Card>
    </Screen>
  );
}
