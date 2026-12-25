import { NotificationsTab as Notices } from '@/app/account/profile/NotificationsTab';
import type { OwnerCtx } from '@/features/owner/ctx';
import { ACCOUNT } from '@/features/app-words/owner-account';

// Account > Notifications: messages about your vehicles, invoices and payouts, and your email preferences on the same
// tab (before r27 the owner was sent to the renter portal for them). Statement and billing emails are always sent.
export function OwnerNotificationsTab({ user }: OwnerCtx) {
  return (
    <>
      <p className="ph__purpose">{ACCOUNT.purposeNotifications}</p>
      <Notices user={user} portal="owner" />
    </>
  );
}
