import { useLocalSearchParams } from 'expo-router';
import { RequestWizard, type WizardParams } from '@/ui/book/Wizard';

// /book: the request form with the car chosen on its first step (?car= opens it on that car, as the website's page).
export default function Book() {
  const p = useLocalSearchParams<WizardParams & { car?: string }>();
  return <RequestWizard params={{ ...p, slug: p.car && /^[a-z0-9-]{1,120}$/.test(p.car) ? p.car : undefined }} />;
}
