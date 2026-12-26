// Mirrors web/src/features/seo/SeoAdmin.tsx
import { useState } from 'react';
import { View } from 'react-native';
import { Button, Check, Field, Small } from '@/ui/kit';
import { Status, useCall, type Say } from './_ui';
import type { ClientComp } from '../types';

function useRun(reload: () => void) {
  const { busy, fn } = useCall();
  const [res, setRes] = useState<Say>(null);
  const run = async (action: string, p: Record<string, unknown>, paths: string[], ok: string) => {
    const r = await fn('settings.seoAct', { action, p, paths });
    setRes(r.ok ? { ok: true, text: ok } : { ok: false, text: r.message });
    if (r.ok) reload();
  };
  return { pending: busy, res, run };
}

interface PageRow { slug: string; kind: string; name: string; path: string; is_active: boolean; locked: string[]; source: string; status: string;
  copy: { seo_title?: string; meta_description?: string; h1?: string; intro?: string; sections?: Array<{ heading: string; body: string }>; faq?: Array<{ question: string; answer: string }> };
  facts: Record<string, unknown>; match: Record<string, unknown> }

export const PageEditor: ClientComp<{ p: PageRow }> = ({ p: props, ctx }) => {
  const p = props.p;
  const { pending, res, run } = useRun(ctx.reload);
  const c = p.copy;
  const [v, setV] = useState({ seo_title: c.seo_title ?? '', meta_description: c.meta_description ?? '', h1: c.h1 ?? '', intro: c.intro ?? '',
    sections: (c.sections ?? []).map((s) => `## ${s.heading}\n${s.body}`).join('\n\n'), faq: (c.faq ?? []).map((q) => `${q.question} | ${q.answer}`).join('\n'),
    facts: JSON.stringify(p.facts, null, 1), active: p.is_active });
  const save = () => {
    const sections = v.sections.split(/^## /m).map((x) => x.trim()).filter(Boolean).map((x) => { const i = x.indexOf('\n'); return { heading: (i < 0 ? x : x.slice(0, i)).trim(), body: i < 0 ? '' : x.slice(i + 1).trim() }; });
    const faq = v.faq.split('\n').map((x) => x.split('|')).filter((x) => x[0]?.trim() && x[1]?.trim()).map(([q, a]) => ({ question: q!.trim(), answer: a!.trim() }));
    let facts: unknown;
    try { facts = JSON.parse(v.facts); } catch { void run('seo_page_save', { slug: '' }, [], ''); return; }
    void run('seo_page_save', { slug: p.slug, is_active: v.active, facts, copy: { seo_title: v.seo_title, meta_description: v.meta_description, h1: v.h1, intro: v.intro, sections, faq } }, [p.path, '/car-rental'], 'Saved. Edited fields are locked.');
  };
  const T = (k: 'seo_title' | 'meta_description' | 'h1' | 'intro' | 'sections' | 'faq' | 'facts', label: string, rows = 1, hint?: string) => (
    <Field label={`${label}${p.locked.includes(k) ? ' (locked)' : ''}`} help={hint} multiline={rows > 1} value={v[k]} onChangeText={(t) => setV({ ...v, [k]: t })} style={rows > 1 ? { minHeight: 24 * rows } : undefined} />);
  return (
    <View testID={`page-editor-${p.slug}`}>
      <Small>Text may use tokens such as {'{{minAge}}'} or {'{{tollFee}}'}, filled from settings. Prices of cars are shown by the page itself: never type them.</Small>
      {T('seo_title', 'Search title (60 characters at most)')}{T('meta_description', 'Search description (155 at most)', 2)}{T('h1', 'Heading')}
      {T('intro', 'Introduction', 4)}{T('sections', 'Sections', 10, 'Each section starts with "## " and its heading, then its text.')}{T('faq', 'Questions', 5, 'One a line: question | answer.')}
      {T('facts', 'Facts the writer may use (JSON)', 6, 'Places, roads, transit, rules. A change here has the page written again (locked fields are kept).')}
      <Check sw label="Shown on the site" on={v.active} onChange={(on) => setV({ ...v, active: on })} />
      <Button label="Save" busy={pending} onPress={save} testID={`page-save-${p.slug}`} />
      <Button label="Write again" variant="outline" disabled={pending} onPress={() => void run('seo_page_save', { slug: p.slug, regenerate: true }, [p.path], 'Asked for: a new version is written within minutes. Locked fields are kept.')} />
      {p.locked.length > 0 ? <Button label="Unlock all and write again" variant="outline" disabled={pending} onPress={() => void run('seo_page_save', { slug: p.slug, regenerate: true, unlock: true }, [p.path], 'Unlocked and asked for a new version.')} /> : null}
      <Status s={res} />
    </View>
  );
};

interface ArticleRow { slug: string; path: string; title: string; seo_title: string | null; description: string; summary: string | null; body_md: string;
  faq: Array<{ question: string; answer: string }>; author_name: string | null; is_published: boolean; brief: string | null; locked: string[]; source: string; status: string }

export const ArticleEditor: ClientComp<{ a: ArticleRow }> = ({ p, ctx }) => {
  const a = p.a;
  const { pending, res, run } = useRun(ctx.reload);
  const [v, setV] = useState({ title: a.title, seo_title: a.seo_title ?? '', description: a.description, summary: a.summary ?? '', body_md: a.body_md,
    faq: a.faq.map((q) => `${q.question} | ${q.answer}`).join('\n'), author_name: a.author_name ?? '', brief: a.brief ?? '', published: a.is_published });
  const T = (k: keyof Omit<typeof v, 'published'>, label: string, rows = 1, hint?: string) => (
    <Field label={`${label}${a.locked.includes(k) ? ' (locked)' : ''}`} help={hint} multiline={rows > 1} value={v[k]} onChangeText={(t) => setV({ ...v, [k]: t })} style={rows > 1 ? { minHeight: 24 * rows } : undefined} />);
  const save = () => void run('article_save', { slug: a.slug, title: v.title, seo_title: v.seo_title, description: v.description, summary: v.summary, body_md: v.body_md,
    faq: v.faq.split('\n').map((x) => x.split('|')).filter((x) => x[0]?.trim() && x[1]?.trim()).map(([q, x]) => ({ question: q!.trim(), answer: x!.trim() })),
    author_name: v.author_name, brief: v.brief, is_published: v.published }, [a.path, '/guides'], 'Saved. Edited fields are locked.');
  return (
    <View testID={`article-editor-${a.slug}`}>
      {T('title', 'Title')}{T('seo_title', 'Search title (60 at most; empty: the title)')}{T('description', 'Search description (160 at most)', 2)}{T('summary', 'Summary under the title', 2)}
      {T('body_md', 'Article (Markdown)', 18, 'Sections start with "## ". Fees and rules as tokens, for example {{tollFee}} or {{minAge}}, so they follow the settings.')}
      {T('faq', 'Questions', 5, 'One a line: question | answer.')}{T('author_name', 'Author (empty: the CarmaCars team)')}
      {T('brief', 'Brief for the writer', 3, 'What a rewrite must cover, and the facts it may use. Numbers it may write must be here or in the current article.')}
      <Check sw label="Published" on={v.published} onChange={(on) => setV({ ...v, published: on })} />
      <Button label="Save" busy={pending} onPress={save} />
      <Button label="Write again" variant="outline" disabled={pending} onPress={() => void run('article_save', { slug: a.slug, regenerate: true, brief: v.brief }, [a.path], 'Asked for: a new version is written within minutes and published when it passes the checks.')} />
      <Status s={res} />
    </View>
  );
};
