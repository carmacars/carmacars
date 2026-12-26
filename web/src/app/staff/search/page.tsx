import { redirect } from 'next/navigation';
import Link from '@/components/Link';
import { pageMeta } from '@/features/seo/meta';
import { PageHead, Search } from '@/features/admin/ui';
import { rpc } from '@/lib/db/repo';
import { requireStaff, rolesOf } from '@/server/door';
import { currentUser } from '@/server/portal/data';

export const dynamic = 'force-dynamic';
export const metadata = pageMeta({ title: 'Search', path: '/staff/search', noindex: true, description: 'Find a booking, renter, car or lead by booking number, name or plate.' });

type Group = { key: string; label: string; rows: Array<{ title: string; sub: string; href: string }> };

// REQ-984 (co-owner doc 2 edit 36: "global search (booking number, name, plate) always at top"): the staff portal's search
// box (the rail, on every page) lands here. The database gives each role only what it may open (server_staff_search).
export default async function StaffSearch({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const me = await currentUser();
  if (!me) redirect('/sign-in?next=%2Fstaff%2Fsearch');
  const roles = await rolesOf(me.id);
  if (!roles.va && !roles.field) redirect('/staff/no-access');
  const [{ user }, sp] = await Promise.all([requireStaff(roles.va ? 'va' : 'field', '/staff/search'), searchParams]);
  const q = (sp.q ?? '').trim().slice(0, 80);
  const r = q.length >= 2 ? ((await rpc('server_staff_search' as never, { p_user: user.id, p_q: q } as never, { role: 'service_role' })) as unknown as { groups: Group[] }) : { groups: [] as Group[] };
  const found = r.groups.filter((g) => g.rows.length);
  return (
    <>
      <PageHead title="Search" kicker={q ? `${found.reduce((n, g) => n + g.rows.length, 0)} found for "${q}"` : 'Bookings, renters, cars and leads'}>
        <Search action="/staff/search" value={q} placeholder="Booking number, name or plate" />
      </PageHead>
      {!q ? <p className="adm-empty">Type a booking number (CC-1042), a name or the last digits of a plate, then press Search.</p>
        : q.length < 2 ? <p className="adm-empty">Type at least two letters or digits.</p>
        : !found.length ? <p className="adm-empty" data-testid="search-empty">Nothing matches &quot;{q}&quot;. Check the spelling, or search for part of it.</p>
        : <div className="adm-results" data-testid="search-results">{found.map((g) => (
          <section key={g.key} className="pt-card adm-card" aria-labelledby={`sr-${g.key}`} data-testid={`search-${g.key}`}>
            <div className="pt-card__head"><h2 className="d4" id={`sr-${g.key}`}>{g.label} ({g.rows.length})</h2></div>
            <ul className="adm-list">{g.rows.map((x) => <li key={x.href + x.title}><span><Link prefetch={false} className="link" href={x.href}>{x.title}</Link></span><span className="adm-sub">{x.sub}</span></li>)}</ul>
          </section>))}</div>}
      {q.length >= 2 ? <p className="small"><Link prefetch={false} className="link" href={`/staff/messages?q=${encodeURIComponent(q)}`} data-testid="search-messages">Search messages for &quot;{q}&quot;</Link></p> : null}
    </>
  );
}
