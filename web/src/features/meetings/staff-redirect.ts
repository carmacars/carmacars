import 'server-only';
import { redirect } from 'next/navigation';
import { adminGate } from '@/server/admin/data';
import { realUser as currentUser } from '@/server/portal/data';

// co-owner doc 2 edit 8: a staff member (not an Admin) who opens an Admin meeting link (an old alert, a forwarded email)
// lands on the same meeting in the staff portal instead of "no access". Admins and signed-out people go on as before.
export async function staffToStaffPage(adminPath: string, staffPath: string): Promise<void> {
  const user = await currentUser();
  if (!user) redirect(`/sign-in?next=${encodeURIComponent(adminPath)}`);
  const gate = await adminGate(user);
  if (!gate.admin && gate.staff) redirect(staffPath);
}
