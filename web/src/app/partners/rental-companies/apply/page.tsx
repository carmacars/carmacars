import { PageHead } from '@/components/Blocks';
import { ApplyForm } from '@/features/partner-pages/ApplyForm';
import { PARTNER_HUB } from '@/features/partner-pages/content';
import { pageMeta } from '@/features/seo/meta';

export const dynamic = 'force-dynamic';
export const metadata = pageMeta({ title: 'Apply to be a rental partner', path: `${PARTNER_HUB}/apply`, noindex: true, description: 'Car rental companies in the US and Canada: apply to list your cars and receive rental requests.' });

// REQ-825 (6190): the partner application. ?from= is the page the company came from.
export default async function Apply({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const from = /^\/[a-z0-9/-]{1,180}$/.test(sp.from ?? '') ? sp.from! : '';
  return (<>
    <PageHead trail={[['Home', '/'], ['Partner program', PARTNER_HUB], ['Apply']]} h1="Apply to be a rental partner" lead="Tell us about your company and your cars. A person reads every application and replies by email. Applying costs nothing and commits you to nothing." />
    <section className="section--tight"><div className="wrap measure"><ApplyForm from={from} /></div></section>
  </>);
}
