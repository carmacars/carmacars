import Link from '@/components/Link';
import { pageMeta } from '@/features/seo/meta';
import { page } from '@/server/admin/api';
import { Card, PageHead } from '@/features/admin/ui';
import { SECTIONS } from './sections';
import { walletReady } from '@/server/wallet';
import { googleWalletReady } from '@/server/google-wallet';
import { SettingsIndex } from '@/features/admin/settings-index/SettingsIndex';
import { settingsSections } from '@/features/admin/settings-index/groups';

export const dynamic = 'force-dynamic';
export const metadata = pageMeta({ title: 'Settings', path: '/admin/settings', noindex: true, description: 'Everything the owner changes without a developer.' });

export default async function Settings() {
  const { read } = await page('/admin/settings');
  const s = await read<{ problems: Array<{ message: string; href?: string | null }> }>('settings');
  // setup that needs a key only the owner's accounts can give (Release 22): listed until it is done
  if (!walletReady()) s.problems.push({ message: 'Add to Apple Wallet is hidden until CarmaCars has an Apple Pass Type ID certificate. In the Apple Developer account (Certificates, Identifiers & Profiles), create a Pass Type ID (pass.ca.carmacars.booking) and its certificate, then add both to the saved keys of the site; after the next deploy the button then shows on every confirmed booking.', href: null });
  if (!googleWalletReady()) s.problems.push({ message: 'Add to Google Wallet (the stamp card and the booking pass) is hidden until Google Wallet is set up. It is free: a Google Wallet issuer account and its key are still to be added.' });
  return (
    <>
      <PageHead title="Settings" kicker="Changes reach the public site at once" purpose="Everything you can change without a developer. Type to find one." />
      {s.problems.length > 0 && <Card title="Setup checklist" tone="warn"><ul className="small">{s.problems.map((p) => <li key={p.message}>{p.message}{p.href && <> <Link prefetch={false} className="link" href={p.href}>Open</Link></>}</li>)}</ul><Link prefetch={false} className="link small" href="/admin/settings/site">Open site settings</Link></Card>}
      {/* r27: the settings pages in six sections with anchors and a search (the menu now has one Settings link) */}
      <SettingsIndex sections={settingsSections(SECTIONS)} />
    </>
  );
}
