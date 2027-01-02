import Link from '@/components/Link';
import { pageMeta } from '@/features/seo/meta';
import { page } from '@/server/admin/api';
import { door } from '@/server/door';
import { PageHead } from '@/features/admin/ui';
import { FixLibrary, SelfHealView } from '@/features/self-heal/SelfHealView';
import { DriveCard } from '@/features/self-heal/DriveCard';
import type { DriveState } from '@/features/self-heal/drive';
import type { HealStatus } from '@/features/self-heal/model';

export const dynamic = 'force-dynamic';
export const metadata = pageMeta({ title: 'Self-healing', path: '/admin/self-healing', noindex: true, description: 'What the site fixed by itself, what needs you, and the fix library.' });

// Release 50 (4800): Site health > Self-healing. The database's engine (app.job_heal, every minute) matches each problem to the
// fix library, runs the fix, checks it worked and escalates once when it did not. Staff resolve what was escalated and can
// save what fixed it as a new fix.
export default async function SelfHealing({ searchParams }: { searchParams: Promise<{ drive?: string; fix?: string }> }) {
  const { user } = await page('/admin/self-healing');
  const [s, drive, sp] = await Promise.all([door<HealStatus>(user.id, 'admin_read', 'heal_status', { limit: 80 }),
    door<DriveState>(user.id, 'admin_read', 'drive_backup_state').catch(() => null), searchParams]);
  // REQ-1529: the fix an alert opened, on its own
  const fix = sp.fix ? s.playbooks.find((p) => p.id === sp.fix) : undefined;
  return (<>
    <PageHead title={fix ? 'One fix' : 'Self-healing'} kicker="Site health"
      purpose={fix ? undefined : 'Problems the site found and fixed, and what it could not.'}>{fix && <Link prefetch={false} className="btn btn--ghost btn--sm" href="/admin/self-healing">All of self-healing</Link>}</PageHead>
    {fix ? <FixLibrary playbooks={[fix]} title={fix.title} /> : <SelfHealView s={s} />}
    {drive && !fix && <DriveCard s={drive} flash={sp.drive} />}
  </>);
}
