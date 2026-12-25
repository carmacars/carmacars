// Mirrors web/src/features/gemini-studio/GeminiStudio.tsx
import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { Image } from 'expo-image';
import { color, radius, space, type } from '@/theme';
import type { ClientComp } from '../types';
import { Appear, Button, Card, H2, H3, Notice, P, Row, Small, Wrap } from '@/ui/kit';
import * as Clipboard from 'expo-clipboard';
import { ImageFormat, PaintStyle, Skia } from '@shopify/react-native-skia';
import { useAct } from '../act';
import { font as skFont } from './_social';
import { Disclosure, pickPhoto, useCopy, useFetchFile, useSend } from './_ui';
import { CarList } from '../common/car-filter';

// REQ-743: the Gemini studio screen. Per view: copy each image (in the words' numbering) and the words into the Gemini app,
// then paste the image Gemini made here (the app takes the file from the photo library).
interface Source { bucket: string; path: string; label: string }
interface StudioItem { photoId: string; vehicleId: string; shot: string; label: string; car: string; slug: string | null; prompt: string; sources: Source[]; refused: string | null }
interface MarketingItem { copyId: string; vehicleId: string; label: string; car: string; slug: string | null; prompt: string; sources: Source[]; note: string | null }
type Car = { vehicleId: string; car: string; slug: string | null; items: StudioItem[] };
type Job = { kind: 'view' | 'marketing'; id: string; testId: string; label: string; car: string; prompt: string; sources: Source[]; refused: string | null };
const fromView = (it: StudioItem): Job => ({ kind: 'view', id: it.photoId, testId: `gs-view-${it.shot}`, label: it.label, car: it.car, prompt: it.prompt, sources: it.sources, refused: it.refused });
const fromCopy = (it: MarketingItem): Job => ({ kind: 'marketing', id: it.copyId, testId: 'gs-copy', label: it.label, car: it.car, prompt: it.prompt, sources: it.sources, refused: it.note && /^Refused|could not be read/.test(it.note) ? it.note : null });
type State = { kind: 'idle' | 'busy' | 'done' | 'error'; text: string };

/** REQ-841: every source of a view in one labelled picture ("Image 1" on, the words' numbering), as the website's copyAll. */
function sheetOf(pictures: string[]): string {
  const imgs = pictures.map((b) => Skia.Image.MakeImageFromEncoded(Skia.Data.fromBase64(b)));
  const cols = imgs.length > 4 ? 3 : 2, W = 768, H = 576, T = 56;
  const surface = Skia.Surface.MakeOffscreen(cols * W, Math.ceil(imgs.length / cols) * H);
  if (!surface) throw new Error('this phone cannot draw the picture');
  const g = surface.getCanvas();
  g.drawColor(Skia.Color(color.white));
  const ink = Skia.Paint(); ink.setColor(Skia.Color(color.ink));
  const edge = Skia.Paint(); edge.setColor(Skia.Color(color.line)); edge.setStyle(PaintStyle.Stroke); edge.setStrokeWidth(4);
  const label = skFont('700', 44);
  imgs.forEach((b, i) => {
    if (!b) throw new Error('an image could not be read');
    const x = (i % cols) * W, y = Math.floor(i / cols) * H, k = Math.min((W - 8) / b.width(), (H - T - 4) / b.height());
    g.drawImageRect(b, Skia.XYWHRect(0, 0, b.width(), b.height()), Skia.XYWHRect(x + (W - b.width() * k) / 2, y + T + (H - T - 4 - b.height() * k) / 2, b.width() * k, b.height() * k), Skia.Paint());
    g.drawText(`Image ${i + 1}`, x + 12, y + 44, ink, label);
    g.drawRect(Skia.XYWHRect(x + 2, y + 2, W - 4, H - 4), edge);
  });
  surface.flush();
  return surface.makeImageSnapshot().encodeToBase64(ImageFormat.PNG, 100);
}

/** The website's copyImage: the picture is fetched through a named step (marketing.geminiSource) and put on the clipboard. */
function useCopyImage() {
  const fetchFile = useFetchFile();
  const read = async (s: Source): Promise<string> => {
    const f = await fetchFile('marketing.geminiSource', { bucket: s.bucket, path: s.path }, `gemini-source-${s.path.replace(/[^A-Za-z0-9]/g, '_').slice(-60)}`);
    if ('problem' in f) throw new Error(f.problem.replace(/\.$/, '').toLowerCase());
    return f.b64;
  };
  return { one: async (s: Source) => Clipboard.setImageAsync(await read(s)), all: async (list: Source[]) => Clipboard.setImageAsync(sheetOf(await Promise.all(list.map(read)))) };
}

function View1({ it, onDone }: { it: Job; onDone: () => void }) {
  const send1 = useSend();
  const copyImage = useCopyImage();
  const [st, setSt] = useState<State>({ kind: 'idle', text: '' });
  const [preview, setPreview] = useState<string | null>(null);
  const [, copy] = useCopy();
  const say = (kind: State['kind'], text: string) => setSt({ kind, text });
  const paste = async () => {
    const f = await pickPhoto();
    if (!f) return;
    if ('problem' in f) return say('error', f.problem);
    if (!/^image\/(png|jpeg)$/.test(f.type)) return say('error', 'Paste a PNG or JPEG image.');
    setPreview(f.uri);
    say('busy', 'Saving the image...');
    const r = await send1<{ message?: string }>('marketing.geminiPaste', { kind: it.kind, id: it.id }, { file: f });
    if (!r.ok) return say('error', r.message || 'The image could not be saved. Try again.');
    say('done', it.kind === 'view' ? 'Saved. The site puts it on the backdrop and publishes it within a few minutes.' : 'Saved. It shows in the car\'s Marketplace and social photos within a few minutes.');
    onDone();
  };
  return (
    <View testID={it.testId} style={{ marginTop: space.md, gap: space.sm }}>
      <Text style={type.label}>{it.label}</Text>
      {it.refused ? <Small>Last paste refused: {it.refused}</Small> : null}
      <Wrap>
        {it.sources.length ? <Button label="Copy all images in one picture" variant="dark" testID="gs-copy-all"
          onPress={() => copyImage.all(it.sources).then(() => say('idle', 'All images copied as one picture. Paste it into Gemini, then paste the words.'), (e: unknown) => say('error', `Not copied: ${e instanceof Error ? e.message : 'error'}`))} /> : null}
        {it.sources.map((s) => <Button key={s.path} label={`Copy ${s.label}`} variant="outline" testID="gs-copy-image"
          onPress={() => copyImage.one(s).then(() => say('idle', `${s.label.split(':')[0]} copied. Paste it into Gemini.`), (e: unknown) => say('error', `Not copied: ${e instanceof Error ? e.message : 'error'}`))} />)}
        <Button label="Copy the words" variant="dark" testID="gs-copy-words" onPress={() => void copy(it.prompt).then((ok) => say(ok ? 'idle' : 'error', ok ? 'The words are copied. Paste them into Gemini after the images.' : 'The words could not be copied.'))} />
      </Wrap>
      <Disclosure title="Show the words"><P>{it.prompt}</P></Disclosure>
      <Pressable testID="gs-paste" accessibilityRole="button" accessibilityLabel={`Paste the image Gemini made: ${it.car}, ${it.label}`} onPress={() => void paste()}
        style={{ borderWidth: 1.5, borderStyle: 'dashed', borderColor: color.line, borderRadius: radius.md, padding: space.lg, alignItems: 'center', backgroundColor: color.field }}>
        {preview ? <Image source={{ uri: preview }} accessibilityLabel={`The pasted ${it.label}`} style={{ width: '100%', aspectRatio: 4 / 3 }} contentFit="contain" />
          : <Text style={[type.body, { textAlign: 'center' }]}>Tap here, then choose the image Gemini made</Text>}
      </Pressable>
      {st.text ? (st.kind === 'error' ? <Notice tone="bad">{st.text}</Notice> : <Small>{st.text}</Small>) : null}
    </View>
  );
}

function groupCopies(items: readonly MarketingItem[]) {
  const out: Array<{ vehicleId: string; car: string; slug: string | null; items: MarketingItem[] }> = [];
  for (const it of items) {
    const last = out[out.length - 1];
    if (last && last.vehicleId === it.vehicleId) last.items.push(it); else out.push({ vehicleId: it.vehicleId, car: it.car, slug: it.slug, items: [it] });
  }
  return out;
}

export const GeminiStudio: ClientComp<{ cars: Car[]; copies: MarketingItem[]; rules?: string[] }> = ({ p, ctx }) => {
  const act = useAct();
  const [fill, setFill] = useState('');
  const [busy, setBusy] = useState(false);
  const queue = async () => {
    setFill('Queuing...'); setBusy(true);
    const r = await act<{ ok?: boolean; cars?: number; queued?: number; message?: string }>('fn', 'marketing.geminiFill', {});
    setBusy(false);
    const j = r.ok ? r.data : null;
    setFill(j?.ok ? `${j.queued ?? 0} views of ${j.cars ?? 0} cars queued. They show here within a few minutes.` : j?.message ?? (r.ok ? 'Could not queue the cars.' : r.message));
    ctx.reload();
  };
  const carLink = (slug: string | null) => (slug ? <Pressable accessibilityRole="link" onPress={() => ctx.open(`/cars/${slug}`)} hitSlop={8}><Text style={[type.small, { color: color.red }]}>Car page</Text></Pressable> : null);
  return (
    <View style={{ gap: space.md }}>
      <Wrap>
        <Button label="Queue the next 3 cars" busy={busy} onPress={() => void queue()} testID="gs-fill" />
        <Button label="Refresh the list" variant="outline" onPress={() => ctx.reload()} />
      </Wrap>
      {fill ? <Small>{fill}</Small> : null}
      {p.rules?.length ? <Disclosure title="The rules for every view" testID="gs-rules">{p.rules.map((r, i) => <Small key={r}>{`${i + 1}. ${r}`}</Small>)}</Disclosure> : null}
      {p.cars.length === 0 ? <Small>No view is waiting for an image. Queue the next cars to start.</Small> : <CarList rows={p.cars}>{(c) => (
        <Appear key={c.vehicleId}><Card testID="gs-car"><Row style={{ justifyContent: 'space-between' }}><H3 style={{ flexShrink: 1 }}>{c.car}</H3>{carLink(c.slug)}</Row>
          {c.items.map((it) => <View1 key={it.photoId} it={fromView(it)} onDone={() => setTimeout(() => ctx.reload(), 1500)} />)}</Card></Appear>)}</CarList>}
      <H2>Marketplace and social photos</H2>
      <Small>Each copy of a car&apos;s marketing set that needs a new place or a person.</Small>
      {p.copies.length === 0 ? <Small>No Marketplace or social copy is waiting for an image.</Small> : <CarList rows={groupCopies(p.copies)}>{(c) => (
        <Appear key={c.vehicleId}><Card testID="gs-copies"><Row style={{ justifyContent: 'space-between' }}><H3 style={{ flexShrink: 1 }}>{c.car}</H3>{carLink(c.slug)}</Row>
          {c.items.map((it) => <View1 key={it.copyId} it={fromCopy(it)} onDone={() => setTimeout(() => ctx.reload(), 1500)} />)}</Card></Appear>)}</CarList>}
    </View>
  );
};
