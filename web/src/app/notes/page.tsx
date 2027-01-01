import Link from '@/components/Link';
import { NOTES_WORDS } from '@/features/site-pages/pages-b';
import { Crumbs } from '@/components/Crumbs';
import { JsonLd } from '@/components/JsonLd';
import { breadcrumbLd, type Trail, seoMeta } from '@/features/seo/meta';
import { bylineOf } from '@/features/notes/byline';
import { publishedNotes } from '@/server/notes';
import { NOTES_PATH } from '@/features/notes/config';
import '@/styles/seo.css';

// REQ-824: the quiet blog's list. Not in the menu; one small link in the footer; in its own sitemap file.
export const revalidate = 3600;
const trail: Trail = [['Home', '/'], ['Notes']];
const day = (iso: string) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Toronto', year: 'numeric', month: 'long', day: 'numeric' }).format(new Date(iso));

export async function generateMetadata() {
  return seoMeta({ title: 'Notes from CarmaCars', path: NOTES_PATH, description: 'How CarmaCars works, in plain words: requests, checks, handovers and returns, written by the people who run them.' });
}

export default async function NotesPage() {
  const posts = await publishedNotes();
  return (
    <div className="p-article" data-page="notes">
      <JsonLd graph={[breadcrumbLd(trail, NOTES_PATH)]} />
      <section className="page-head on-dark"><div className="wrap">
        <Crumbs trail={trail} />
        <h1 className="d1 landing__h1">{NOTES_WORDS.h1}</h1>
        <p className="lead muted">{NOTES_WORDS.lead}</p>
      </div></section>
      <div className="wrap art">{posts.length === 0 && <p className="muted">{NOTES_WORDS.none} <Link prefetch={false} className="link" href="/guides">Guides to renting</Link></p>}<ul className="linklist">
        {posts.map((p) => (
          <li key={p.slug}>
            <Link prefetch={false} className="link" href={`${NOTES_PATH}/${p.slug}`}>{p.title}</Link>
            <p className="small muted">{bylineOf(p.personaId)}, <time dateTime={p.publishedAt ?? ''}>{p.publishedAt ? day(p.publishedAt) : ''}</time>. {p.description}</p>
          </li>
        ))}
      </ul></div>
    </div>
  );
}
