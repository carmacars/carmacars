import { rpc } from '@/lib/db/repo';
import { realUser } from '@/server/portal/data';
import { BookingFiles } from './BookingFiles';
import type { BookingFileRow } from './types';

// REQ-987 (co-owner edit 17): the files card of a booking page. The person's part on this booking (renter, staff, Admin, field, owner) is
// decided in the database; a person with no part sees nothing.
export async function BookingFilesCard({ bookingId, staff }: { bookingId: string; staff: boolean }) {
  const user = await realUser();
  if (!user) return null;
  const files = (await rpc('booking_files_list', { p_by: user.id, p_booking: bookingId }, { role: 'service_role' }).catch(() => null)) as unknown as BookingFileRow[] | null;
  if (!files) return null;
  return <BookingFiles booking={bookingId} files={files} staff={staff} />;
}
