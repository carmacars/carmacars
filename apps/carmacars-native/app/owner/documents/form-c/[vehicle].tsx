import { useLocalSearchParams } from 'expo-router';
import { WitnessFormScreen } from '@/ui/owner-docs';

// Form C of the Title Agreement for one financed or leased car, signed on screen with a witness (the site's
// /owner/documents/form-c/[vehicle]).
export default function FormC() {
  const { vehicle } = useLocalSearchParams<{ vehicle: string }>();
  return <WitnessFormScreen form="C" vehicle={String(vehicle)} />;
}
