import { localRedirect } from '@/lib/http/local-redirect';
import { currentUser } from '@/server/portal/data';
import { rolesOf } from '@/server/door';
import { modelPdf } from '@/server/investor-files';

// "Download as PDF" on the investor's sheets (migration 0420): their investment, the schedule and how it works
// (server/investor-files.ts).
export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  const user = await currentUser();
  if (!user) return localRedirect('/sign-in?next=/investor/model', 302);
  if (!(await rolesOf(user.id)).investor) return new Response('Not found', { status: 404 });
  return modelPdf(user.id, new URL(req.url).searchParams.get('reinvest'));
}
