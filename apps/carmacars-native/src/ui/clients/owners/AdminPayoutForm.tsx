import type { ClientComp } from '../types';
import { usePortalAct } from '@/api/portal';
import { PayoutForm } from '@/ui/owner-money';

// features/owner/OwnerForms.tsx PayoutForm on Admin > the owner: the owner's own form, saved through the Admin's step.
export const AdminPayoutForm: ClientComp<{ ownerId?: string }> = ({ p, ctx }) => {
  const act = usePortalAct();
  return <PayoutForm onSaved={ctx.reload} save={p.ownerId ? (v) => act<null>('fn', 'owners.savePayoutAccount', { ownerId: p.ownerId, p: v }) : undefined} />;
};
