import { rpc } from '@/lib/db/repo';
import { realUser } from '@/server/portal/data';
import { Card } from '@/features/admin/ui';
import { CoverPolicyForm } from './CoverPolicyForm';

// REQ-1451: the RentalCover policy behind a booking's Protection Plan, for an Admin. Shown only for tracked bookings.
export async function CoverPolicyCard({ bookingId, path }: { bookingId: string; path: string }) {
  const user = await realUser();
  if (!user) return null;
  const c = (await rpc('cover_policy_get' as never, { p_by: user.id, p_booking: bookingId } as never, { role: 'service_role' }).catch(() => null)) as unknown as
    { status: 'none' | 'buying' | 'pending' | 'bought' | 'manual' | 'cancel'; reason: string | null; policy_number: string | null; reference: string | null; wording_url: string | null } | null;
  if (!c) return null;
  const words = { none: 'No policy recorded.', cancel: 'The plan came off this booking. Cancel the policy at RentalCover.', buying: 'Being bought now.', pending: 'Bought. Waiting for the insurer to confirm it.', bought: 'Bought.', manual: 'No policy yet. Buy it, then record its number here.' }[c.status];
  return (
    <Card title="Protection Plan policy" testId="cover-policy-card">
      <div className="stack">
        <p>{words}</p>
        {c.status === 'manual' && c.reason && <p className="small muted">{c.reason}</p>}
        {(c.policy_number || c.reference) && <p>Policy number: <strong>{c.policy_number ?? c.reference}</strong></p>}
        {c.wording_url && <p><a className="link" href={c.wording_url} target="_blank" rel="noreferrer">Policy wording</a></p>}
        <CoverPolicyForm bookingId={bookingId} path={path} />
        <p className="small muted">Add the policy document under Photos and files.</p>
      </div>
    </Card>
  );
}
