import { LegalPage } from '@/features/legal/LegalPage';
import { LEGAL } from '@/features/site-pages/copy';
import { cancellationHtml } from '@/features/legal/cancellation';
import { seoMeta } from '@/features/seo/meta';
import { fill, getTokens } from '@/lib/site';

export const revalidate = 3600;
export async function generateMetadata() {
  const t = await getTokens();
  return seoMeta({ title: fill('Cancellation and refund policy | {{brand}}', t), path: '/cancellation-policy',
    description: fill('Refunds at {{brand}}: {{c1}} within {{cGrace}} hours of booking if pickup is {{cEarly}}+ hours away, {{c2}} at {{cEarly}}+ hours before pickup, {{c3}} at {{cLate}} to {{cEarly}} hours, none inside {{cLate}} hours.', t) });
}

export default async function Cancellation() {
  const body = await cancellationHtml();
  return <LegalPage path="/cancellation-policy" h1={LEGAL['cancellation-policy'].h1} lead={LEGAL['cancellation-policy'].lead} body={body} />;
}
