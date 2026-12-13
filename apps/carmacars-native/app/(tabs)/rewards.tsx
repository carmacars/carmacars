import { useApp } from '@/app-state';
import RenterRewards from '../account/rewards';
import OwnerRewards from '../owner/rewards';

// REQ-1130: Rewards as a bottom tab. Owners see the owner Rewards (app/owner/rewards.tsx), everyone else the renter
// Rewards (app/account/rewards.tsx); the same screens the site's links open.
export default function RewardsTab() {
  const { me } = useApp();
  return me?.roles.owner ? <OwnerRewards /> : <RenterRewards />;
}
