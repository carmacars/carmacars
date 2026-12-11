import { notFound } from 'next/navigation';
import { TuroPageView } from '@/features/turo-pages/TuroPage';
import { TURO_HUB, TURO_HUB_TITLE, TURO_PAGES, findTuroPage, turoPath } from '@/features/turo-pages/content';
import { seoMeta, type Trail } from '@/features/seo/meta';

export const revalidate = 3600;
// dynamicParams stays on: with it off, a page the server cache dropped could not be rebuilt and answered 404 (Dec 5, CI link check); an unknown address still answers notFound()
export function generateStaticParams() { return TURO_PAGES.map((p) => ({ slug: p.slug })); }

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }) {
  const p = findTuroPage((await params).slug);
  if (!p) return {};
  return seoMeta({ title: `${p.title} | CarmaCars`, path: turoPath(p.slug), description: p.description });
}

export default async function Page({ params }: { params: Promise<{ slug: string }> }) {
  const p = findTuroPage((await params).slug);
  if (!p) notFound();
  const trail: Trail = [['Home', '/'], [TURO_HUB_TITLE, TURO_HUB], [p.title]];
  return <TuroPageView page={p} path={turoPath(p.slug)} trail={trail} />;
}
