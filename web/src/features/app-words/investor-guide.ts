// A published guide section's HTML (features/guides/markdown.ts renders it from Markdown) as plain blocks the app draws
// natively (REQ-844: no web view). Only the tags that renderer writes are read; any other markup is dropped as text.
// No imports.

export type GuideBlock =
  | { t: 'h2' | 'h3' | 'p'; text: string }
  | { t: 'ul'; items: string[] }
  | { t: 'ol'; start: number; items: string[] }
  | { t: 'img'; src: string; alt: string; caption: string | null; phone: boolean }
  | { t: 'box'; label: string | null; text: string; warn: boolean }
  | { t: 'table'; head: string[]; rows: string[][] };

const ENT: Record<string, string> = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': '\'' };
/** The text of an HTML fragment: tags dropped, entities read, spaces collapsed. */
export const plain = (html: string) => html.replace(/<[^>]+>/g, '').replace(/&(amp|lt|gt|quot|#39);/g, (m) => ENT[m] ?? m).replace(/\s+/g, ' ').trim();
const cells = (row: string, tag: 'td' | 'th') => [...row.matchAll(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)</${tag}>`, 'g'))].map((m) => plain(m[1]!));

export function guideBlocks(html: string): GuideBlock[] {
  const out: GuideBlock[] = [];
  // the top-level pieces the renderer writes, in order (figures inside a step block come after its list)
  const re = /<h2[^>]*>([\s\S]*?)<\/h2>|<h3[^>]*>([\s\S]*?)<\/h3>|<p class="gd-p">([\s\S]*?)<\/p>|<ul class="gd-ul">([\s\S]*?)<\/ul>|<ol class="gd-ol"(?: start="(\d+)")?>([\s\S]*?)<\/ol>|<ol class="gd-flow">([\s\S]*?)<\/ol>|<figure[^>]*>([\s\S]*?)<\/figure>|<aside class="gd-box( gd-box--warn)?">([\s\S]*?)<\/aside>|<table[^>]*>([\s\S]*?)<\/table>|<div class="gd-pcap">([\s\S]*?)<\/div><\/div>/g;
  for (const m of html.matchAll(re)) {
    if (m[1] !== undefined) out.push({ t: 'h2', text: plain(m[1]) });
    else if (m[2] !== undefined) out.push({ t: 'h3', text: plain(m[2]) });
    else if (m[3] !== undefined) out.push({ t: 'p', text: plain(m[3]) });
    else if (m[4] !== undefined) out.push({ t: 'ul', items: [...m[4].matchAll(/<li>([\s\S]*?)<\/li>/g)].map((x) => plain(x[1]!)) });
    else if (m[6] !== undefined) out.push({ t: 'ol', start: Number(m[5] ?? 1), items: [...m[6].matchAll(/<div class="gd-t">([\s\S]*?)<\/div><\/li>/g)].map((x) => plain(x[1]!)) });
    else if (m[7] !== undefined) out.push({ t: 'ol', start: 1, items: [...m[7].matchAll(/<span>([\s\S]*?)<\/span><em>([\s\S]*?)<\/em>/g)].map((x) => `${plain(x[1]!)}: ${plain(x[2]!)}`) });
    else if (m[8] !== undefined) {
      const img = /<img src="([^"]*)" alt="([^"]*)"/.exec(m[8]);
      const cap = /<figcaption>([\s\S]*?)<\/figcaption>/.exec(m[8]);
      if (img) out.push({ t: 'img', src: plain(img[1]!), alt: plain(img[2]!), caption: cap ? plain(cap[1]!) : null, phone: m[0].includes('gd-fig--phone') });
    } else if (m[10] !== undefined) {
      const lbl = /<span class="gd-lbl">([\s\S]*?)<\/span>/.exec(m[10]);
      out.push({ t: 'box', label: lbl ? plain(lbl[1]!) : null, text: plain(m[10].replace(/<span class="gd-lbl">[\s\S]*?<\/span>/, '')), warn: !!m[9] });
    } else if (m[11] !== undefined) {
      const rows = [...m[11].matchAll(/<tr>([\s\S]*?)<\/tr>/g)].map((x) => x[1]!);
      const head = rows[0] && rows[0].includes('<th') ? cells(rows.shift()!, 'th') : [];
      out.push({ t: 'table', head, rows: rows.map((r) => cells(r, 'td')) });
    } else if (m[12] !== undefined) out.push({ t: 'p', text: plain(m[12]) });
  }
  return out;
}
