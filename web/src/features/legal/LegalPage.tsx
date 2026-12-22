import Link from '@/components/Link';
import { SitePageHead } from '@/components/Blocks';
import { JsonLd } from '@/components/JsonLd';
import { breadcrumbLd, type Trail } from '@/features/seo/meta';
import { block } from '@/lib/site';
import { LEGAL_SIDE } from '@/features/site-pages/copy';

export async function LegalPage({ path, h1, lead, body }: { path: string; h1: string; lead: string; body: string }) {
  const trail: Trail = [['Home', '/'], [h1]];
  const meta = (await block('legal.meta'))?.data as { last_updated?: string } | undefined;
  const heads = [...body.matchAll(/<h2 class="d4" id="([^"]+)">(.*?)<\/h2>/g)].map((m) => [m[1]!, m[2]!.replace(/<[^>]+>/g, '')] as const);
  return (
    <div className="p-legal">
      <JsonLd graph={[breadcrumbLd(trail, path)]} />
      <SitePageHead trail={trail} h1={h1} lead={lead} />
      <section className="section">
        <div className="wrap grid">
          <aside className="c-4"><div className="how__sticky stack-lg">
            {meta?.last_updated && <p className="small muted">{LEGAL_SIDE.updated(meta.last_updated)}</p>}
            {heads.length > 0 && <nav aria-label="Sections"><ul className="toc">{heads.map(([id, t]) => <li key={id}><a href={`#${id}`}>{t}</a></li>)}</ul></nav>}
            <ul className="toc toc--plain">{LEGAL_SIDE.links.map(([l, h]) => <li key={h}><Link href={h}>{l}</Link></li>)}</ul>
          </div></aside>
          <article className="c-8 prose" dangerouslySetInnerHTML={{ __html: body }} />
        </div>
      </section>
    </div>
  );
}
