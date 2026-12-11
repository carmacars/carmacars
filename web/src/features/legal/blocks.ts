// The legal pages' HTML (render.ts: renderLegal, and the cancellation page's worked examples) as the app's page blocks
// (REQ-844). The HTML comes from our own renderer, so it holds only h2, p, ul/li and data tables. Pure: no imports.
type Block = { t: 'anchor'; id: string } | { t: 'h'; text: string } | { t: 'p'; text: string } | { t: 'list'; items: string[]; dots: true } | { t: 'table'; head: string[]; rows: string[][] };

const text = (h: string) => h.replace(/<[^>]+>/g, '').replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&#39;/g, "'").replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
const cells = (row: string) => [...row.matchAll(/<t[hd][^>]*>([\s\S]*?)<\/t[hd]>/g)].map((m) => text(m[1]!));

export function htmlBlocks(html: string): Block[] {
  const out: Block[] = [];
  const re = /<h2([^>]*)>([\s\S]*?)<\/h2>|<p[^>]*>([\s\S]*?)<\/p>|<ul>([\s\S]*?)<\/ul>|<table[^>]*>([\s\S]*?)<\/table>/g;
  for (const m of html.matchAll(re)) {
    if (m[2] !== undefined) {
      // an h2's id is where the page's section links go (LegalPage.tsx)
      const id = /\bid="([^"]+)"/.exec(m[1] ?? '')?.[1];
      if (id) out.push({ t: 'anchor', id });
      out.push({ t: 'h', text: text(m[2]) });
    } else if (m[3] !== undefined) { const t = text(m[3]); if (t) out.push({ t: 'p', text: t }); }
    else if (m[4] !== undefined) out.push({ t: 'list', dots: true, items: [...m[4].matchAll(/<li>([\s\S]*?)<\/li>/g)].map((x) => text(x[1]!)) });
    else if (m[5] !== undefined) {
      const head = /<thead>([\s\S]*?)<\/thead>/.exec(m[5]);
      const body = /<tbody>([\s\S]*?)<\/tbody>/.exec(m[5]);
      out.push({ t: 'table', head: head ? cells(head[1]!) : [], rows: [...(body?.[1] ?? '').matchAll(/<tr>([\s\S]*?)<\/tr>/g)].map((r) => cells(r[1]!)) });
    }
  }
  return out;
}
