import { useCallback } from 'react';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { PortalScreen } from '@/ui/screen/portal-screen';

// REQ-844: any portal page of the website by its path (?path=/staff/tolls?bucket=x), drawn natively (src/ui/screen).
export default function PortalPage() {
  const { path: raw } = useLocalSearchParams<{ path: string }>();
  const router = useRouter();
  const path = typeof raw === 'string' && raw.startsWith('/') ? raw : '/staff';
  const onPath = useCallback((full: string) => router.setParams({ path: full }), [router]);
  return <PortalScreen path={path} onPath={onPath} />;
}
