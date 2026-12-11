// Mirrors features/guides/GuideClient.tsx: GuideSeen (the per-device "seen" note: the app has no cookie, the database
// already knows) and GuideTools: "Print or save as PDF" (the phone's print sheet, expo-print, with the guide as published)
// and the search within the guide, with the website's matching (every word in a task or its chapter's title) and its note.
// The guide's own parts are drawn by the screen renderer, so the parts that match are listed under the box.
import { useEffect, useRef, useState } from 'react';
import { Text, View } from 'react-native';
import * as Print from 'expo-print';
import { Button, Field, Row, Small } from '@/ui/kit';
import { color, space, type } from '@/theme';
import { API_URL } from '@/native';
import type { ClientComp } from '../types';
import { usePeopleFn } from './bits';

export const GuideSeen: ClientComp<{ portal: string }> = () => null;

const PATHS: Record<string, string> = { '/account/guide': 'renter', '/owner/guide': 'owner', '/admin/guide': 'admin', '/staff/guide': 'va', '/staff/field/guide': 'field', '/investor/guide': 'investor' };
const portalOf = (path: string) => PATHS[path.replace(/[?#].*$/, '').replace(/\/$/, '')] ?? /^\/admin\/guide\/([a-z]+)/.exec(path)?.[1] ?? 'admin';
const norm = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '');
const ENT: Record<string, string> = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'" };
const text = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/&(amp|lt|gt|quot|#39);/g, (m) => ENT[m] ?? m).replace(/\s+/g, ' ').trim();
type Guide = { title: string; version: number; sections: Array<{ id: string; slug: string; kind: string; title: string; html: string }> };
type Part = { id: string; title: string; section: string };

/** The published sections as the website's search reads them: each task (data-gd-task) with its text, under its chapter. */
function partsOf(g: Guide) {
  return g.sections.map((s) => ({ title: s.title, all: text(s.html),
    tasks: [...s.html.matchAll(/<section class="gd-task" id="([^"]+)" data-gd-task>([\s\S]*?)<\/section>/g)].map((m) => ({ id: m[1]!, title: text(/<h2 class="gd-h2">([\s\S]*?)<\/h2>/.exec(m[2]!)?.[1] ?? ''), body: text(m[2]!) })) }));
}

export const GuideTools: ClientComp<{ mode: 'print' | 'search' }> = ({ p, ctx }) => {
  const fn = usePeopleFn();
  const [q, setQ] = useState('');
  const [note, setNote] = useState('');
  const [hits, setHits] = useState<Part[]>([]);
  const [busy, setBusy] = useState(false);
  const guide = useRef<Guide | null>(null);
  const load = async (): Promise<Guide | null> => {
    if (guide.current) return guide.current;
    const r = await fn<Guide>('guideRead', { portal: portalOf(ctx.path) });
    if (r.ok) guide.current = r.data;
    return guide.current;
  };
  useEffect(() => {
    if (p.mode !== 'search') return;
    const t = setTimeout(() => void (async () => {
      const words = norm(q).split(/\s+/).filter((w) => w.length > 1);
      if (!words.length) { setNote(''); setHits([]); return; }
      const g = await load();
      if (!g) return;
      let n = 0;
      const found: Part[] = [];
      for (const sec of partsOf(g)) {
        const title = norm(sec.title);
        const shown = sec.tasks.filter((t) => words.every((w) => norm(t.body).includes(w) || title.includes(w)));
        const own = sec.tasks.length === 0 && words.every((w) => norm(sec.all).includes(w));
        n += sec.tasks.length ? shown.length : own ? 1 : 0;
        for (const t of shown) found.push({ id: t.id, title: t.title, section: sec.title });
        if (own) found.push({ id: sec.title, title: sec.title, section: '' });
      }
      setHits(found);
      setNote(n ? `${n} ${n === 1 ? 'part matches' : 'parts match'} "${q.trim()}".` : `Nothing in this guide matches "${q.trim()}".`);
    })(), 150);
    return () => clearTimeout(t);
  }, [q, p.mode]); // eslint-disable-line react-hooks/exhaustive-deps

  if (p.mode === 'print') {
    const print = async () => {
      setBusy(true);
      try {
        const g = await load();
        if (!g) return;
        const html = `<html><head><meta charset="utf-8"><base href="${API_URL}/"><style>body{font-family:-apple-system,Helvetica,Arial,sans-serif;color:${color.ink};line-height:1.45;padding:24px}h1{font-size:28px}h2{font-size:20px;margin-top:28px}img{max-width:100%}.gd-n{color:${color.red};font-weight:800;margin-right:8px}.gd-ui{font-weight:700}.gd-url{font-weight:600;color:${color.red}}.gd-box{background:${color.field};border-left:4px solid ${color.black};padding:10px 14px}.gd-box--warn{border-left-color:${color.red}}section{break-inside:avoid}</style></head><body>`
          + `<h1>${g.title.replace(/</g, '&lt;')}</h1>${g.sections.map((s) => `<section><h2>${s.title.replace(/</g, '&lt;')}</h2>${s.html.replace(/src="\//g, `src="${API_URL}/`)}</section>`).join('')}</body></html>`;
        await Print.printAsync({ html });
      } catch { /* the person closed the print sheet */ } finally { setBusy(false); }
    };
    return <Button label="Print or save as PDF" variant="outline" busy={busy} testID="guide-print" onPress={() => void print()} />;
  }
  return (
    <View>
      <Field label="Search this guide" placeholder="Search this guide" value={q} onChangeText={setQ} autoCorrect={false} autoComplete="off" returnKeyType="search" testID="guide-search" />
      {q ? <Row><Button label="Clear" variant="ghost" onPress={() => setQ('')} /></Row> : null}
      <View testID="guide-search-note" accessibilityLiveRegion="polite"><Small>{note}</Small></View>
      {hits.length ? <View style={{ marginTop: space.sm }}>{hits.slice(0, 30).map((h) => (
        <Text key={h.id} style={[type.body, { marginBottom: space.xs }]}>{h.section ? <Text style={{ color: color.muted }}>{h.section}: </Text> : null}{h.title}</Text>))}</View> : null}
    </View>
  );
};
