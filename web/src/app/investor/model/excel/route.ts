import { localRedirect } from '@/lib/http/local-redirect';
import { currentUser } from '@/server/portal/data';
import { rolesOf } from '@/server/door';
import { modelExcel } from '@/server/investor-files';

// "Download as Excel" on the investor's sheets (migration 0420): a fresh .xlsx built for this investor on each download
// (server/investor-files.ts), with the investor-safe tabs only and working formulas.
export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  const user = await currentUser();
  if (!user) return localRedirect('/sign-in?next=/investor/model', 302);
  if (!(await rolesOf(user.id)).investor) return new Response('Not found', { status: 404 });
  return modelExcel(user.id, new URL(req.url).searchParams.get('reinvest'));
}
