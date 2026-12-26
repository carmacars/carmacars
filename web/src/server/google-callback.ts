import 'server-only';
import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { assertAdmin } from '@/server/admin/data';
import { door } from '@/server/door';
import { readToken } from '@/server/links';
import { siteUrl } from '@/lib/site';

// REQ-791: Google's answer to every "Connect Google" button (Calendar 2303, Reviews 0146, Search Console 2640, Drive 7780), built once:
// the same Admin, the same browser, a fresh state; the code becomes the refresh token, which the database puts in the
// vault (the door op). Errors come back to the page the button is on as a word.
export interface GoogleConnect {
  /** the state cookie, set on the cookie path /api/google/<path> */ cookie: string; path: string;
  /** the signed state's purpose */ purpose: string;
  /** the Admin page and its query name, e.g. /admin/hiring and calendar */ page: string; param: string;
  /** the door op that stores the token */ op: string;
  exchange: (code: string) => Promise<{ refreshToken?: string | null; email?: string | null; scopeOk?: boolean; accountOk?: boolean }>;
  /** runs after the token is stored (Search Console's first sync) */ connected?: () => void;
}

export async function googleCallback(req: Request, g: GoogleConnect) {
  const u = new URL(req.url);
  const back = (q: string) => NextResponse.redirect(`${siteUrl()}${g.page}?${g.param}=${q}`, 303);
  let admin;
  try { admin = await assertAdmin(); } catch { return NextResponse.redirect(`${siteUrl()}/sign-in?next=${g.page}`, 303); }
  const jar = await cookies();
  const nonce = jar.get(g.cookie)?.value;
  jar.delete({ name: g.cookie, path: `/api/google/${g.path}` });
  const st = await readToken<{ u: string; n: string }>(g.purpose, u.searchParams.get('state'));
  if (!st || !nonce || st.n !== nonce || st.u !== admin.id) return back('state');
  const code = u.searchParams.get('code');
  if (u.searchParams.get('error') || !code) return back('declined');
  try {
    const t = await g.exchange(code);
    if (t.accountOk === false) return back('wrong-account');
    if (t.scopeOk === false) return back('no-scope');
    if (!t.refreshToken) return back('no-refresh');
    await door(admin.id, 'admin_do', g.op, { refresh_token: t.refreshToken, email: t.email });
    g.connected?.();
    return back('connected');
  } catch (e) {
    return back(/vault/i.test(e instanceof Error ? e.message : '') ? 'no-vault' : 'failed');
  }
}
