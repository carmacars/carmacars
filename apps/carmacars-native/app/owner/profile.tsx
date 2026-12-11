import { OwnerAccountScreen } from './account';

// /owner/profile: the site redirects it to Account > Profile; the app opens that tab.
export default function OwnerProfile() {
  return <OwnerAccountScreen initial="profile" />;
}
