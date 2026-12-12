import { redirect } from 'next/navigation';

export const dynamic = 'force-dynamic';

// REQ-1120: Upload many photos (6415) and Add old photos (5185) are one catch-up screen now: this address opens it.
export default function BulkPhotosMoved() {
  redirect('/staff/field/old-photos?mode=bulk');
}
