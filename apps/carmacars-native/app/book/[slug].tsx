import { useLocalSearchParams } from 'expo-router';
import { RequestWizard, type WizardParams } from '@/ui/book/Wizard';

// /book/[slug]: the request form opened on a car (the car page's dates, times, delivery and add-ons come along).
export default function BookCar() {
  const p = useLocalSearchParams<WizardParams & { slug: string }>();
  return <RequestWizard params={p} />;
}
