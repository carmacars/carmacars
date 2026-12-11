import { notFound } from 'next/navigation';
import { modelPage, toGeneration, yearPage, type YearPlacePage } from '@/features/vehicles/data';
import { ModelView, YearView, modelMeta, yearMeta } from '@/features/vehicles/views';
import { matrixMeta, matrixPage, MatrixView } from '@/features/vehicles/year-place';

// The vehicle pages below a make (migration 0097; REQ-678, migration 5992), one route for every depth (one route file keeps
// the Worker small):
//   /cars/<make>/<model>                       a model: its years, similar models, our cars (replaces /rent/<hub>)
//   /cars/<make>/<model>/<year>                a model year (2005 and newer): every section of the owner's list
//   /cars/<make>/<model>/<year>/<place>        the model year in an Ontario place: every section, with the place's
// REQ-678 deleted the trim pages: /cars/<make>/<model>/<year>/<trim> answers 301 with the year page, and the old addresses
// below a trim (<trim>/<place>[/<colour>], <trim>/colour/<colour>) 301 with the year in that place, else the year page.
// Rendered on demand with no ISR entry (no KV write per page: millions of pages); the Worker's edge copy keeps it
// (src/lib/edge/page-cache.ts, PROGRAMMATIC) for 6 hours.
export const dynamic = 'force-dynamic';
type Params = { params: Promise<{ slug: string; rest: string[] }> };

type Page =
  | { kind: 'model'; p: Awaited<ReturnType<typeof modelPage>> }
  | { kind: 'year'; p: Awaited<ReturnType<typeof yearPage>> }
  | { kind: 'place'; p: YearPlacePage };

async function load(slug: string, rest: string[]): Promise<Page> {
  const [model, year, ...below] = rest;
  // REQ-848: an older year of a generation answers 301 with the generation's page (its newest year)
  if (model && year) await toGeneration('/cars', slug, model, year, below);
  switch (rest.length) {
    case 1: return { kind: 'model', p: await modelPage(slug, model!) };
    case 2: return { kind: 'year', p: await yearPage(slug, model!, year!) };
    case 3: case 4: case 5: return { kind: 'place', p: await matrixPage({ base: '/cars', term: null }, slug, model!, year!, below) };
    default: notFound();
  }
}

export async function generateMetadata({ params }: Params) {
  const { slug, rest } = await params;
  const x = await load(slug, rest);
  switch (x.kind) {
    case 'model': return modelMeta(x.p);
    case 'year': return yearMeta(x.p);
    case 'place': return matrixMeta(x.p);
  }
}
export default async function Page({ params }: Params) {
  const { slug, rest } = await params;
  const x = await load(slug, rest);
  switch (x.kind) {
    case 'model': return <ModelView p={x.p} />;
    case 'year': return <YearView p={x.p} />;
    case 'place': return <MatrixView p={x.p} />;
  }
}
