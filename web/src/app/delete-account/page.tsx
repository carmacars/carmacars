import { LegalPage } from '@/features/legal/LegalPage';
import { LEGAL } from '@/features/site-pages/copy';
import { deleteAccountHtml } from '@/features/legal/delete-account';
import { seoMeta } from '@/features/seo/meta';
import { fill, getTokens } from '@/lib/site';

export const revalidate = 3600;
export async function generateMetadata() {
  const t = await getTokens();
  return seoMeta({ title: fill('Delete your {{brand}} account', t), path: '/delete-account', description: fill('How to delete your {{brand}} account, with the app or without it, what is deleted, and what we keep and for how long.', t) });
}
export default async function DeleteAccountPage() {
  return <LegalPage path="/delete-account" h1={LEGAL['delete-account'].h1} lead={LEGAL['delete-account'].lead} body={await deleteAccountHtml()} />;
}
