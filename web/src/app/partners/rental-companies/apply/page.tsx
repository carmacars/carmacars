import { SitePageHead } from '@/components/Blocks';
import { PARTNER_HUB_WORDS } from '@/features/site-pages/pages-b';
import { PartnerPagesApplyForm } from '@/features/partner-pages/ApplyForm';
import { PARTNER_HUB } from '@/features/partner-pages/content';
import { pageMeta } from '@/features/seo/meta';

export const dynamic = 'force-dynamic';
export const metadata = pageMeta({ title: 'Apply to be a rental partner', path: `${PARTNER_HUB}/apply`, noindex: true, description: 'Car rental companies in the US and Canada: apply to list your cars and receive rental requests.' });

// REQ-825 (6190): the partner application. ?from= is the page the company came from.
export default async function Apply({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const from = /^\/[a-z0-9/-]{1,180}$/.test(sp.from ?? '') ? sp.from! : '';
  return (<>
    <SitePageHead trail={[['Home', '/'], ['Partner program', PARTNER_HUB], ['Apply']]} h1={PARTNER_HUB_WORDS.applyH1} lead={PARTNER_HUB_WORDS.applyLead} />
    <section className="section--tight"><div className="wrap measure"><PartnerPagesApplyForm from={from} /></div></section>
  </>);
}
