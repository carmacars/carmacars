import { currentUser } from '@/server/portal/data';
import { ownerCarEarnings } from '@/server/owner/data';
import { monthOf, ownerBlocks, ownerCsv } from '@/features/car-earnings/model';
import { csvFile, pdfFile } from '@/features/car-earnings/files';
import { torontoToday } from '@/lib/nav/range';

// The owner's earnings by car as CSV or PDF (REQ-974, 6576): GET ?month=YYYY-MM&format=csv|pdf[&car=]. Only the signed-in owner's own
// cars; the database redacts what a regular owner may not see.
export const dynamic = 'force-dynamic';
export async function GET(req: Request) {
  const user = await currentUser();
  if (!user) return new Response('Not found', { status: 404 });
  const u = new URL(req.url);
  const month = monthOf(u.searchParams.get('month') ?? undefined, torontoToday());
  try {
    const x = await ownerCarEarnings(user, month, u.searchParams.get('car'));
    const name = `carmacars-earnings-${month}`;
    return u.searchParams.get('format') === 'pdf'
      ? pdfFile(ownerBlocks(x), `Your earnings ${month}`, name, 'CarmaCars. Your earnings by car: before HST; your statement is the record of what is paid.')
      : csvFile(ownerCsv(x), name);
  } catch { return new Response('Not found', { status: 404 }); }
}
