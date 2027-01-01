import { PortalNotFound } from '@/features/access/PortalNotFound';

export const metadata = { title: 'Page not found', robots: { index: false } };
export default function NotFound() { return <PortalNotFound home="/account" label="Go to your trips" />; }
