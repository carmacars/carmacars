// Mirrors features/guides/GuideEditor.tsx: publish, the chapters, the Markdown editor with the preview the readers will see
// (the website's own renderer, features/guides/markdown.ts, drawn natively in GuideMarkdown.tsx), version history,
// screenshots and the stored PDF (picked on the phone, sent through portal.upload).
import { newestFirst } from '@/ui/clients/common/rules';
import { useMemo, useState } from 'react';
import { Alert, Pressable, Text, View } from 'react-native';

import { Button, Card, Check, Field, H3, Notice, Row, Small } from '@/ui/kit';
import { color, font, radius, space, type } from '@/theme';
import { fileBlob, photoProblem, takePhoto } from '@/native';
import type { ClientComp } from '../types';
import { Choice, Disclosure, MsgLine, failText, pickPdf, useBusy, usePeopleFn, usePeopleUpload, type Msg } from './bits';
import { GuideBlocks } from './GuideMarkdown';
import { render } from '../../../../../../web/src/features/guides/markdown.ts';
import { whenToronto } from './rules';

interface EditorSection { id: string; kind: 'start' | 'chapter' | 'reference'; slug: string; sort_order: number; title: string; blurb: string | null; body_md: string; is_hidden: boolean; draft_version: number; published_version: number | null; published_at: string | null; changed: boolean; updated_at: string; updated_by_name: string | null;
  history: Array<{ version: number; published: boolean; title: string; saved_at: string; saved_by_name: string | null; chars: number }>; auto_updated_at?: string | null; auto_update_reason?: string | null; can_revert?: boolean }
interface EditorGuide { portal: string; title: string; version: number; published_at: string | null; published_by_name: string | null; sections: EditorSection[]; pdf: { generated_at: string; source: string; bytes: number; guide_version: number | null } | null; images: Array<{ id: string; url: string; alt: string | null; created_at: string }> }
const when = (iso: string | null) => (iso ? whenToronto(iso) : '');
const KIND: Record<string, string> = { start: 'Start page', chapter: 'Chapter', reference: 'Quick reference' };
const HELP: Array<[string, string]> = [
  ['## Task title', 'A task: listed under its chapter in the contents, found by search'],
  ['1. Press **Save**.', 'Numbered steps; **bold** is a button or label as it reads on the screen'],
  ['`carmacars.ca/owner`', 'An address'],
  ['![What it shows](url "phone")', 'A screenshot; after steps it sits beside them (phone) or below (desktop). Add pins: 1 40 20 (number, % from left, % from top)'],
  ['> Tip: text', 'A box. Also Good to know, Note, Watch out, Important'],
  ['| A | B |', 'A table: a header row, then | --- | --- |, then the rows'],
  [':::flow', 'Stages in a row: lines of Title | what happens, then :::'],
  [':::phones', 'Phone screens side by side: lines of 1. caption ![](url "phone"), then :::']];

export const GuideEditor: ClientComp<{ g: EditorGuide; portal: string; initial: string | null }> = ({ p: { g, portal, initial }, ctx }) => {
  const fn = usePeopleFn();
  const { busy, run } = useBusy();
  const [sel, setSel] = useState<string>(initial && g.sections.some((s) => s.id === initial) ? initial : g.sections[0]?.id ?? 'new');
  const [pub, setPub] = useState<Msg>(null);
  const [mv, setMv] = useState<string>('');
  const changed = g.sections.filter((s) => s.changed).length;
  const cur = g.sections.find((s) => s.id === sel) ?? null;
  const publish = () => void run(async () => {
    setPub(null);
    const r = await fn<{ version: number }>('publishGuide', { portal });
    if (!r.ok) { setPub({ ok: false, text: r.message }); return; }
    setPub({ ok: true, text: `Published as version ${r.data.version}.` }); ctx.reload();
  });
  const move = (id: string, dir: 'up' | 'down') => void run(async () => { setMv(''); const r = await fn('moveGuideSection', { portal, id, dir }); if (!r.ok) setMv(failText(r)); else ctx.reload(); });
  return (
    <View testID="guide-editor">
      <Card>
        <H3>Publish</H3>
        <Small>{g.version ? `Version ${g.version}, published ${when(g.published_at)}${g.published_by_name ? ` by ${g.published_by_name}` : ''}` : 'Not published yet'}</Small>
        <Small style={{ marginVertical: space.sm }}>{changed ? `${changed} section${changed === 1 ? ' has' : 's have'} changes readers do not see yet.` : 'Readers see every saved change.'} Publishing renders every chapter once and puts it in front of the portal's people at once.</Small>
        <MsgLine m={pub} />
        <Button label={busy ? 'Publishing' : `Publish version ${g.version + 1}`} onPress={publish} busy={busy} testID="guide-publish" />
      </Card>
      <Card>
        <Row style={{ justifyContent: 'space-between', flexWrap: 'wrap' }}><H3>Chapters</H3><Button label="Add a chapter" variant="outline" onPress={() => setSel('new')} testID="guide-add" /></Row>
        {mv ? <Notice tone="bad">{mv}</Notice> : null}
        <View testID="guide-sections">
          {g.sections.map((s) => (
            <View key={s.id} style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm, padding: space.sm, marginBottom: space.sm, borderWidth: 1, borderColor: color.line, borderRadius: radius.md, backgroundColor: s.id === sel ? color.field : color.white }}>
              <Pressable testID={`guide-section-${s.slug}`} accessibilityRole="button" accessibilityState={{ selected: s.id === sel }} style={{ flex: 1, minHeight: 48, justifyContent: 'center' }} onPress={() => setSel(s.id)}>
                <Text style={[type.body, { fontFamily: font.semi }]}>{s.title}</Text>
                {s.auto_updated_at ? <View testID="guide-auto-updated"><Small>Changed automatically on {when(s.auto_updated_at)}</Small></View> : null}
                <Small>{KIND[s.kind]}{s.is_hidden ? ', hidden' : ''}{s.changed ? ', changes not published' : s.published_version ? ', published' : ', not published'}</Small>
              </Pressable>
              {s.kind === 'chapter' ? <Row style={{ gap: space.xs }}><Button label="↑" variant="outline" size="sm" style={{ marginBottom: 0 }} disabled={busy} onPress={() => move(s.id, 'up')} hint={`Move ${s.title} up`} /><Button label="↓" variant="outline" size="sm" style={{ marginBottom: 0 }} disabled={busy} onPress={() => move(s.id, 'down')} hint={`Move ${s.title} down`} /></Row> : null}
            </View>))}
        </View>
        <Small>Moving a chapter changes the published guide at once; text changes wait for Publish.</Small>
      </Card>
      {cur?.can_revert ? <AutoPanel key={`au-${cur.id}:${cur.auto_updated_at ?? ''}`} portal={portal} s={cur} onDone={ctx.reload} /> : null}
      {sel === 'new'
        ? <SectionForm key="new" portal={portal} section={null} after={g.sections.filter((s) => s.kind !== 'reference').at(-1)?.id ?? null} onSaved={(id) => { setSel(id); ctx.reload(); }} />
        : cur ? <SectionForm key={`${cur.id}:${cur.draft_version}`} portal={portal} section={cur} onSaved={ctx.reload} onDeleted={() => { setSel(g.sections[0]?.id ?? 'new'); ctx.reload(); }} /> : null}
      <ImageTools portal={portal} images={g.images} sections={g.sections} reload={ctx.reload} />
      <PdfCard portal={portal} g={g} reload={ctx.reload} />
      <Card>
        <H3>How to write it</H3>
        {HELP.map(([k, v]) => <View key={k} style={{ marginBottom: space.xs }}><Text style={[type.small, { fontFamily: font.semi }]}>{k}</Text><Small>{v}</Small></View>)}
      </Card>
    </View>
  );
};

function SectionForm({ portal, section, after, onSaved, onDeleted }: { portal: string; section: EditorSection | null; after?: string | null; onSaved: (id: string) => void; onDeleted?: () => void }) {
  const fn = usePeopleFn();
  const { busy, run } = useBusy();
  const [title, setTitle] = useState(section?.title ?? '');
  const [blurb, setBlurb] = useState(section?.blurb ?? '');
  const [body, setBody] = useState(section?.body_md ?? '');
  const [hidden, setHidden] = useState(section?.is_hidden ?? false);
  const [save, setSave] = useState<{ ok: boolean; text: string } | null>(null);
  const [preview, setPreview] = useState(true);
  const out = useMemo(() => render(body, { idPrefix: section?.slug ?? 'new' }), [body, section?.slug]);
  const dirty = !section || title !== section.title || (blurb || '') !== (section.blurb || '') || body !== section.body_md || hidden !== section.is_hidden;
  const doSave = () => void run(async () => {
    const r = await fn<{ id: string }>('saveGuideSection', { id: section?.id, portal, kind: section?.kind ?? 'chapter', title, blurb, body_md: body, is_hidden: hidden, after: after ?? undefined });
    if (!r.ok) { setSave({ ok: false, text: r.message }); return; }
    setSave({ ok: true, text: 'Saved. Publish to show it to readers.' }); onSaved(r.data.id);
  });
  const del = () => section && Alert.alert('Delete this chapter? It was never published.', undefined, [{ text: 'Cancel', style: 'cancel' }, { text: 'Delete', style: 'destructive', onPress: () => void run(async () => {
    const r = await fn('deleteGuideSection', { portal, id: section.id });
    if (!r.ok) setSave({ ok: false, text: r.message }); else onDeleted?.();
  }) }]);
  const back = (v: number, published: boolean) => void run(async () => {
    const r = await fn<{ title: string; blurb: string | null; body_md: string }>('guideVersion', { section: section!.id, version: v, published });
    if (!r.ok) { setSave({ ok: false, text: r.message }); return; }
    setTitle(r.data.title); setBlurb(r.data.blurb ?? ''); setBody(r.data.body_md);
  });
  return (
    <Card testID="guide-section-form">
      <H3>{section ? `${KIND[section.kind]}: ${section.title}` : 'New chapter'}</H3>
      {section ? <Small style={{ marginBottom: space.sm }}>Draft {section.draft_version}{section.published_version ? `, published ${section.published_version}` : ''}{section.updated_by_name ? `, saved by ${section.updated_by_name}` : ''}</Small> : null}
      <Field label="Title" value={title} onChangeText={setTitle} maxLength={120} testID="guide-title" />
      <Field label="Line in the contents (optional)" value={blurb} onChangeText={setBlurb} maxLength={300} />
      <Field label="Text" value={body} onChangeText={setBody} multiline spellCheck style={{ minHeight: 320, fontFamily: font.mono }} testID="guide-body" />
      {out.warnings.length > 0 ? <View accessibilityRole="alert">{out.warnings.map((w) => <Small key={w} style={{ color: color.red }}>{w}</Small>)}</View> : null}
      <Check label="Hidden (not in the published guide)" on={hidden} onChange={setHidden} />
      <MsgLine m={save} />
      <Button label={busy ? 'Saving' : 'Save the draft'} onPress={doSave} busy={busy} disabled={!dirty} hint={!dirty ? 'Edit the guide text first' : undefined} testID="guide-save" />
      <Button label={preview ? 'Hide the preview' : 'Show the preview'} variant="ghost" onPress={() => setPreview(!preview)} />
      {section && !section.published_at && section.kind === 'chapter' ? <Button label="Delete" variant="outline" onPress={del} disabled={busy} /> : null}
      {preview ? (
        <View testID="guide-preview" accessibilityLabel="Preview" style={{ borderWidth: 1, borderStyle: 'dashed', borderColor: color.quiet, padding: space.md, marginVertical: space.md }}>
          <Text style={[type.eyebrow, { marginBottom: space.xs }]}>Preview</Text>
          <Text style={[type.h2, { marginTop: 0, marginBottom: space.sm }]}>{title || 'Untitled'}</Text>
          <GuideBlocks md={body} />
        </View>) : null}
      {section && section.history.length > 0 ? (
        <Disclosure title={`Earlier versions (${section.history.length})`}>
          {newestFirst(section.history, 'saved_at').map((h) => (
            <View key={`${h.version}-${h.published}`} style={{ marginBottom: space.sm }}>
              <Small>{h.published ? 'Published' : 'Draft'} {h.version}, {when(h.saved_at)}{h.saved_by_name ? ` by ${h.saved_by_name}` : ''} ({h.chars} characters)</Small>
              <Button label="Put this text back in the editor" variant="ghost" disabled={busy} onPress={() => back(h.version, h.published)} />
            </View>))}
          <Small>Putting a text back fills the editor; save it to keep it.</Small>
        </Disclosure>) : null}
    </Card>
  );
}

const toBase64 = (b: Blob): Promise<string> => new Promise((res, rej) => { const r = new FileReader(); r.onloadend = () => res(String(r.result).split(',')[1] ?? ''); r.onerror = () => rej(new Error('read')); r.readAsDataURL(b); });

function ImageTools({ portal, images, sections, reload }: { portal: string; images: EditorGuide['images']; sections: EditorSection[]; reload: () => void }) {
  const fn = usePeopleFn();
  const { busy, run } = useBusy();
  const [frame, setFrame] = useState<'desktop' | 'phone'>('desktop');
  const [alt, setAlt] = useState('');
  const [replaces, setReplaces] = useState('');
  const [res, setRes] = useState<{ ok: boolean; text: string; line?: string } | null>(null);
  const used = [...new Set(sections.flatMap((s) => [...s.body_md.matchAll(/!\[[^\]]*\]\(([^)\s"]+)/g)].map((m) => m[1]!)))].sort();
  const upload = () => void run(async () => {
    setRes(null);
    const t = await takePhoto({ library: true });
    if (!t.ok) { const w = photoProblem(t); if (w) setRes({ ok: false, text: w }); return; }
    const data = await toBase64(await fileBlob(t.shot.uri));
    const r = await fn<{ url: string; markdown: string; sections_changed: number }>('uploadGuideImage', { portal, data, type: t.shot.type, name: t.shot.name, frame, alt, replaces, width: t.shot.width, height: t.shot.height });
    if (!r.ok) { setRes({ ok: false, text: r.message }); return; }
    setRes({ ok: true, text: `Uploaded${r.data.sections_changed ? `, and ${r.data.sections_changed} draft${r.data.sections_changed === 1 ? '' : 's'} now show it` : ''}. Paste this line into a chapter:`, line: r.data.markdown });
    if (r.data.sections_changed) reload();
  });
  return (
    <Card>
      <H3>Screenshots</H3>
      <Small style={{ marginBottom: space.sm }}>Upload a screenshot (JPEG or PNG). You get the line to paste into a chapter. To change a screenshot everywhere it is shown, choose it under "Replaces": every draft that shows it then shows the new one (publish to show readers).</Small>
      <Choice label="Shown as" value={frame} onChange={setFrame} options={[{ v: 'desktop', l: 'A computer screen' }, { v: 'phone', l: 'A phone screen' }]} />
      <Field label="What it shows (read aloud to screen reader users)" value={alt} onChangeText={setAlt} />
      <Choice label="Replaces (optional)" value={replaces} onChange={setReplaces} options={[{ v: '', l: 'Nothing, a new screenshot' }, ...used.map((u) => ({ v: u, l: u.split('/').pop() ?? u }))]} />
      {res ? <Notice tone={res.ok ? 'ok' : 'bad'}>{res.text}</Notice> : null}
      {res?.line ? <Field label="Line to paste" value={res.line} editable={false} selectTextOnFocus testID="guide-image-line" /> : null}
      <Button label={busy ? 'Uploading' : 'Upload'} variant="outline" onPress={upload} busy={busy} testID="guide-image-upload" />
      {images.length > 0 ? <Disclosure title={`Uploaded before (${images.length})`}>{images.map((i) => <Small key={i.id}>{i.url}{i.alt ? ` (${i.alt})` : ''}</Small>)}</Disclosure> : null}
    </Card>
  );
}

function PdfCard({ portal, g, reload }: { portal: string; g: EditorGuide; reload: () => void }) {
  const up = usePeopleUpload();
  const { busy, run } = useBusy();
  const [res, setRes] = useState<Msg>(null);
  const store = () => void run(async () => {
    setRes(null);
    const f = await pickPdf(15 * 1024 * 1024, 'The PDF must be under 15 MB.');
    if (!f) return;
    if (typeof f === 'string') { setRes({ ok: false, text: f }); return; }
    const r = await up('uploadGuidePdf', { portal, version: String(g.version) }, f);
    if (!r.ok) { setRes({ ok: false, text: r.message }); return; }
    setRes({ ok: true, text: 'Stored. The guide now offers this PDF.' }); reload();
  });
  const stale = g.pdf && g.published_at && new Date(g.published_at) > new Date(g.pdf.generated_at);
  return (
    <Card>
      <H3>PDF</H3>
      <View testID="guide-pdf-status"><Small>{g.pdf ? `The stored PDF is from ${when(g.pdf.generated_at)} (${g.pdf.source === 'committed' ? 'the October 2026 edition' : g.pdf.source === 'generated' ? `printed from version ${g.pdf.guide_version}` : 'uploaded by an Admin'}, ${(g.pdf.bytes / 1e6).toFixed(1)} MB).${stale ? ' The published guide is newer: the guide page says so and offers "Print or save as PDF".' : ''}` : 'No PDF is stored for this guide yet.'}</Small></View>
      <Small style={{ marginVertical: space.sm }}>To store a PDF of the guide as it is now, open the guide on the website, use "Print or save as PDF" and upload the file here.</Small>
      <Button label={busy ? 'Uploading' : 'Store this PDF'} variant="outline" busy={busy} onPress={store} />
      <MsgLine m={res} />
    </Card>
  );
}

function AutoPanel({ portal, s, onDone }: { portal: string; s: EditorSection; onDone: () => void }) {
  const fn = usePeopleFn();
  const { busy, run } = useBusy();
  const [err, setErr] = useState('');
  return (
    <Card testID="guide-auto-panel">
      <H3>Changed automatically on {when(s.auto_updated_at ?? null)}</H3>
      <Small style={{ marginVertical: space.sm }}>{s.auto_update_reason ? `${s.auto_update_reason}. ` : ''}The text was rewritten from the portal's own labels and menu, checked, and published. Read it in the draft below. Not right? Revert brings back the text it replaced and publishes it at once.</Small>
      {err ? <Notice tone="bad">{err}</Notice> : null}
      <Button label={busy ? 'Reverting' : 'Revert'} variant="outline" busy={busy} testID="guide-auto-revert" onPress={() => void run(async () => { const r = await fn('revertGuideAuto', { portal, section: s.id }); if (!r.ok) setErr(failText(r)); else onDone(); })} />
    </Card>
  );
}
