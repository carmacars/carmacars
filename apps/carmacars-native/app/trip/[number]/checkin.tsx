import { useLocalSearchParams } from 'expo-router';
import { SelfPickup } from '@/ui/renter/pickup';

export default function SelfCheckin() {
  const { number } = useLocalSearchParams<{ number: string }>();
  return <SelfPickup number={number} />;
}
