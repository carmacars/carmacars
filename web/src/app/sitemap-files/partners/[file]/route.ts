import { guarded, partnerSitemapFile } from '@/features/seo/sitemap';
// REQ-825: the partner place pages' sitemap files, /sitemap-partners-<n>.xml (next.config.ts rewrites them here): each file
// lists a range of places with every intent, read from the database on request.
export const dynamic = 'force-dynamic';
type P = { params: Promise<{ file: string }> };
export async function GET(_req: Request, { params }: P) {
  const name = (await params).file;
  const m = /^sitemap-partners-(\d{1,4})\.xml$/.exec(name);
  return guarded(() => partnerSitemapFile(m ? Number(m[1]) : 0), `/${name}`);
}
