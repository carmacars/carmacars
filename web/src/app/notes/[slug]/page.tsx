import { notFound } from 'next/navigation';
import { Crumbs } from '@/components/Crumbs';
import { JsonLd } from '@/components/JsonLd';
import { render } from '@/features/guides/markdown';
import { breadcrumbLd, type Trail, seoMeta } from '@/features/seo/meta';
import { bylineOf } from '@/features/notes/byline';
import { NOTES_PATH } from '@/features/notes/config';
import { publishedNote } from '@/server/notes';
import { siteUrl } from '@/lib/site';
import '@/styles/seo.css';

// REQ-824: one post of the quiet blog. No sidebar, no related-links block, no call-to-action band: the only links to other
// businesses are the ones inside the post's own sentences (the kit's link rules).
export const revalidate = 3600;
export const dynamicParams = true;
type Params = { params: Promise<{ slug: string }> };
export async function generateStaticParams() { return []; }
async function load(slug: string) { const p = await publishedNote(slug); if (!p) notFound(); return p; }
const day = (iso: string) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Toronto', year: 'numeric', month: 'long', day: 'numeric' }).format(new Date(iso));

export async function generateMetadata({ params }: Params) {
  const p = await load((await params).slug);
  return seoMeta({ title: p.title, description: p.description, path: `${NOTES_PATH}/${p.slug}`, type: 'article', published: p.publishedAt, modified: p.updatedAt });
}

export default async function NotePage({ params }: Params) {
  const p = await load((await params).slug);
  const html = render(p.bodyMd, { idPrefix: 'n' });
  const path = `${NOTES_PATH}/${p.slug}`;
  const trail: Trail = [['Home', '/'], ['Notes', NOTES_PATH], [p.title]];
  const url = siteUrl() + path;
  const by = bylineOf(p.personaId);
  return (
    <div className="p-article" data-page="note">
      <JsonLd graph={[breadcrumbLd(trail, path), { '@type': 'Article', '@id': `${url}#article`, headline: p.title.slice(0, 110), description: p.description, url, mainEntityOfPage: url, inLanguage: 'en-CA',
        datePublished: p.publishedAt, dateModified: p.updatedAt, image: [`${siteUrl()}/og/default.png`], author: { '@type': 'Organization', name: by }, publisher: { '@id': `${siteUrl()}/#business` } }]} />
      <section className="page-head on-dark"><div className="wrap">
        <Crumbs trail={trail} />
        <h1 className="d1 landing__h1">{p.title}</h1>
        <p className="art__meta">{by}. <time dateTime={p.publishedAt ?? ''}>{p.publishedAt ? day(p.publishedAt) : ''}</time>.</p>
      </div></section>
      <div className="wrap art"><article className="art__body" dangerouslySetInnerHTML={{ __html: html.html }} /></div>
    </div>
  );
}
