import { seoMeta } from '@/features/seo/meta';
import { inSearch } from '@/features/seo/scope';
import { permanentRedirect } from 'next/navigation';
import { TermIndex, TwinView, termRedirect, termTree, twinMeta, twinPage } from '@/features/vehicles/twin';
import { fill, getTokens } from '@/lib/site';
import { matrixMeta, matrixPage, MatrixView } from '@/features/vehicles/year-place';
import type { PageTree } from '@/features/vehicles/full-depth';

// A search term's twin of every vehicle page (migration 0097): /t/<term>/<make>[/<model>[/<year>[/<trim>[/<place>[/<colour>]]]]]
// ("car hire", "financing", "ceramic coating", "bumper repair": the active search terms), and /t/<term> listing the
// makes. Rendered on demand with no ISR entry; the Worker's edge copy keeps it for 6 hours. A synonym of a service group
// (2402: car hire, auto detailing) answers 301 with its group's tree, /cars for the car rental group. REQ-678: below a model
// year, /t/<term>/<make>/<model>/<year>/<place> is the year in an Ontario place; a trim address answers 301 (year-place.tsx).
export const dynamic = 'force-dynamic';
type Params = { params: Promise<{ seg: string[] }> };

export async function generateMetadata({ params }: Params) {
  const seg = (await params).seg;
  const to = await termRedirect(seg);
  if (to) permanentRedirect(to);
  const [term, ...rest] = seg;
  const tree = await termTree(term ?? '', rest);
  if (rest.length >= 4) return matrixMeta(...await matrix(tree, rest));
  if (!rest.length) {
    const t = await getTokens();
    return seoMeta({ title: [`${tree.term!.name} by make and model | {{brand}}`, `${tree.term!.name} | {{brand}}`].map((x) => fill(x, t)).find((x) => x.length <= 70) ?? tree.term!.name.slice(0, 70), path: tree.base, noindex: !(await inSearch(tree.base, (strong) => !strong)),
      description: fill(`${tree.term!.name} for every car, by make, model, year and Ontario place, with its EPA and NHTSA figures, in every place {{brand}} serves.`, t) });
  }
  return twinMeta(await twinPage(tree, rest));
}
export default async function Page({ params }: Params) {
  const seg = (await params).seg;
  const to = await termRedirect(seg);
  if (to) permanentRedirect(to);
  const [term, ...rest] = seg;
  const tree = await termTree(term ?? '', rest);
  if (rest.length >= 4) { const [p, t] = await matrix(tree, rest); return <MatrixView p={p} tree={t} />; }
  if (!rest.length) return <TermIndex tree={tree} />;
  return <TwinView {...await twinPage(tree, rest)} />;
}
async function matrix(tree: Awaited<ReturnType<typeof termTree>>, rest: string[]) {
  const t: PageTree = { base: tree.base, term: tree.term ? { slug: tree.term.slug, name: tree.term.name, kind: tree.term.kind, also: tree.term.also } : null };
  const [make, model, year, ...below] = rest;
  return [await matrixPage(t, make!, model!, year!, below), t] as const;
}
