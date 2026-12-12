import { localRedirect } from '@/lib/http/local-redirect';
import { currentUser } from '@/server/portal/data';
import { rolesOf } from '@/server/door';
import { statementsYear } from '@/server/investor-files';

// "Download all [year] statements" (07-investor.md section 2): server/investor-files.ts makes the ZIP (or with
// ?format=csv the CSV alone) of the signed-in investor's own statements.
export const dynamic = 'force-dynamic';

export async function GET(req: Request, { params }: { params: Promise<{ year: string }> }) {
  const { year } = await params;
  if (!/^20\d\d$/.test(year)) return new Response('Not found', { status: 404 });
  const user = await currentUser();
  if (!user) return localRedirect(`/sign-in?next=/investor/documents`, 302);
  if (!(await rolesOf(user.id)).investor) return new Response('Not found', { status: 404 });
  return statementsYear(user.id, year, new URL(req.url).searchParams.get('format') === 'csv');
}
