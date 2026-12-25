import Link from '@/components/Link';
import { pageMeta } from '@/features/seo/meta';
import { page } from '@/server/admin/api';
import { Act } from '@/features/admin/Act';
import { Badge, PageHead, Table, t } from '@/features/admin/ui';
import { sentence } from '@/features/admin/words';
import { InviteRecordButton, PasswordLinkButton } from '@/features/admin/AccountTools';
import { ViewAsButton } from '@/features/admin/ViewAs';
import { AddInvestor } from '@/features/admin/AddInvestor';
import { listOrder } from '@/server/list-sorts';

export const dynamic = 'force-dynamic';
export const metadata = pageMeta({ title: 'Investors', path: '/admin/investors', noindex: true, description: 'Investor records and returns.' });
type R = Record<string, unknown>;
export default async function Investors({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const [{ list, read }, sp] = await Promise.all([page('/admin/investors'), searchParams]);
  const deck = await read<{ settings: { show_to_investors: boolean; deck_return_bps?: number } }>('investor_deck').then((d) => d.settings).catch(() => null);
  const { rows } = await list('investors', { ...(await listOrder(sp.sort, 'investors')), limit: 300 });
  const last = new Date(); last.setUTCDate(1); last.setUTCMonth(last.getUTCMonth() - 1);
  return (<>
    <PageHead title="Investors"><Link className="btn btn--ghost btn--sm" href="/investor/updates" prefetch={false} data-testid="admin-updates-link">Updates (as investors see it)</Link><Link className="btn btn--ghost btn--sm" href="/admin/investors/documents" prefetch={false} data-testid="admin-library-link">Documents</Link><Link className="btn btn--ghost btn--sm" href="/admin/investors/deck" prefetch={false} data-testid="admin-deck-link">Investor deck{deck ? (deck.show_to_investors ? ' (shown to investors)' : ' (hidden)') : ''}</Link>
      {deck && <Act action="deck_settings_save" payload={{ show_to_investors: !deck.show_to_investors }} label={deck.show_to_investors ? 'Hide the deck from investors' : 'Show the deck to investors'}
        confirm={deck.show_to_investors ? 'Investors will no longer see the deck.' : 'Signed-in investors will see the deck in their portal.'} refresh={['/admin/investors', '/admin/investors/deck']} testId="deck-toggle" />}<Act action="investor_returns_accrue" label="Accrue returns for a month" fields={[{ name: 'month', label: 'Month (first day)', type: 'date', required: true, value: last.toISOString().slice(0, 10) }]} refresh={['/admin/investors']} /></PageHead>
    <AddInvestor defaultBps={deck?.deck_return_bps ?? 3000} />
    <Table<R> list="investors" testId="investors" rows={rows} empty="No investors on file. Add one to send the investment agreement to sign." cols={[{ key: 'legal_name', label: 'Investor', render: (r) => <Link prefetch={false} className="link" href={`/admin/investors/${String(r.id)}`}>{String(r.legal_name)}</Link> }, { key: 'investor_type', label: 'Type', render: (r) => sentence(r.investor_type) }, { key: 'email', label: 'Email' }, { key: 'status', label: 'Status', render: (r) => <Badge s={String(r.status)} /> }, { key: 'identification_verified_at', label: 'Identity verified', render: (r) => t(r.identification_verified_at) },
      { key: 'signin', label: 'Sign-in', render: (r) => r.user_id
        ? (['active', 'exited'].includes(String(r.status)) ? <span className="row" style={{ flexWrap: 'wrap', gap: 'var(--s-2)' }}><ViewAsButton user={String(r.user_id)} portal="investor" testId={`view-as-investor-${String(r.id)}`} /><PasswordLinkButton userId={String(r.user_id)} /></span> : <PasswordLinkButton userId={String(r.user_id)} />)
        : String(r.status) === 'refused' ? '' : <InviteRecordButton role="investor" recordId={String(r.id)} email={(r.email as string | null) ?? null} name={String(r.legal_name)} testId={`invite-investor-${String(r.id)}`} /> }]} />
  </>);
}
