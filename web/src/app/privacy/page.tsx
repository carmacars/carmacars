import { LegalPage } from '@/features/legal/LegalPage';
import { LEGAL } from '@/features/site-pages/copy';
import { legalHtml } from '@/features/legal/render';
import { seoMeta } from '@/features/seo/meta';
import { fill, getTokens } from '@/lib/site';

export const revalidate = 3600;
export async function generateMetadata() {
  const t = await getTokens();
  return seoMeta({ title: fill('Privacy policy | {{brand}}', t), path: '/privacy', description: fill('What personal information {{brand}} collects, why, who it is shared with, how long it is kept, and how GPS tracking works during a rental.', t) });
}
export default async function Privacy() {
  return <LegalPage path="/privacy" h1={LEGAL['privacy'].h1} lead={LEGAL['privacy'].lead} body={await legalHtml('legal.privacy')} />;
}
