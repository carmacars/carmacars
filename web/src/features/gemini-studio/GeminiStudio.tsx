'use client';
import './gemini-studio.css';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from '@/components/Link';
import { Card } from '@/features/admin/ui';
import type { MarketingStudioItem, StudioItem, StudioSource } from './studio';
import { CarBar, CarItems } from '@/components/portal-ui/SortedList';

// REQ-743: the Gemini studio screen. Per view: copy each image (in the words' numbering) and the words into the Gemini app,
// then paste the image Gemini made here (Ctrl or Cmd+V on the paste box, or choose the file).
type Car = { vehicleId: string; car: string; slug: string | null; items: StudioItem[] };
/** One image to make: a listing view (kind view) or a Marketplace and social copy (kind marketing, 5741). */
type Job = { kind: 'view' | 'marketing'; id: string; testId: string; label: string; car: string; prompt: string; sources: StudioSource[]; refused: string | null };
const fromView = (it: StudioItem): Job => ({ kind: 'view', id: it.photoId, testId: `gs-view-${it.shot}`, label: it.label, car: it.car, prompt: it.prompt, sources: it.sources, refused: it.refused });
const fromCopy = (it: MarketingStudioItem): Job => ({ kind: 'marketing', id: it.copyId, testId: 'gs-copy', label: it.label, car: it.car, prompt: it.prompt, sources: it.sources, refused: it.note && /^Refused|could not be read/.test(it.note) ? it.note : null });
type State = { kind: 'idle' | 'busy' | 'done' | 'error'; text: string };

const srcUrl = (s: StudioSource) => `/api/admin/gemini-studio/source?bucket=${encodeURIComponent(s.bucket)}&path=${encodeURIComponent(s.path)}`;

/** The clipboard takes PNG only: any picture is drawn once and copied as PNG. */
async function copyImage(s: StudioSource): Promise<void> {
  const r = await fetch(srcUrl(s), { cache: 'no-store' });
  if (!r.ok) throw new Error(`the image could not be read (${r.status})`);
  const bmp = await createImageBitmap(await r.blob());
  const c = document.createElement('canvas');
  c.width = bmp.width; c.height = bmp.height;
  c.getContext('2d')!.drawImage(bmp, 0, 0);
  const png = await new Promise<Blob>((ok, no) => c.toBlob((b) => (b ? ok(b) : no(new Error('the image could not be copied'))), 'image/png'));
  await navigator.clipboard.write([new ClipboardItem({ 'image/png': png })]);
}

/** REQ-841: every source of a view in one labelled picture ("Image 1" to "Image 6", the words' numbering): one copy and one paste in Gemini, not six. */
async function copyAll(list: StudioSource[]): Promise<void> {
  const bmps = await Promise.all(list.map(async (s) => {
    const r = await fetch(srcUrl(s), { cache: 'no-store' });
    if (!r.ok) throw new Error(`the image could not be read (${r.status})`);
    return createImageBitmap(await r.blob());
  }));
  const cols = bmps.length > 4 ? 3 : 2, W = 768, H = 576, T = 56;
  const c = document.createElement('canvas');
  c.width = cols * W; c.height = Math.ceil(bmps.length / cols) * H;
  const g = c.getContext('2d')!;
  g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
  bmps.forEach((b, i) => {
    const x = (i % cols) * W, y = Math.floor(i / cols) * H, k = Math.min((W - 8) / b.width, (H - T - 4) / b.height);
    g.drawImage(b, x + (W - b.width * k) / 2, y + T + (H - T - 4 - b.height * k) / 2, b.width * k, b.height * k);
    g.fillStyle = '#000'; g.font = 'bold 44px sans-serif'; g.fillText(`Image ${i + 1}`, x + 12, y + 44);
    g.strokeStyle = '#999'; g.lineWidth = 4; g.strokeRect(x + 2, y + 2, W - 4, H - 4);
  });
  const png = await new Promise<Blob>((ok, no) => c.toBlob((b) => (b ? ok(b) : no(new Error('the image could not be copied'))), 'image/png'));
  await navigator.clipboard.write([new ClipboardItem({ 'image/png': png })]);
}

function View({ it, onDone }: { it: Job; onDone: () => void }) {
  const [st, setSt] = useState<State>({ kind: 'idle', text: '' });
  const [preview, setPreview] = useState<string | null>(null);
  const say = (kind: State['kind'], text: string) => setSt({ kind, text });
  const send = async (file: File | Blob) => {
    if (!/^image\/(png|jpeg)$/.test(file.type)) return say('error', 'Paste a PNG or JPEG image.');
    setPreview(URL.createObjectURL(file));
    say('busy', 'Saving the image...');
    const fd = new FormData();
    fd.set(it.kind === 'view' ? 'photo' : 'copy', it.id);
    fd.set('image', file);
    const r = await fetch('/api/admin/gemini-studio/paste', { method: 'POST', body: fd }).catch(() => null);
    const j = (await r?.json().catch(() => null)) as { ok?: boolean; message?: string } | null;
    if (!r?.ok || !j?.ok) return say('error', j?.message ?? 'The image could not be saved. Try again.');
    say('done', it.kind === 'view' ? 'Saved. The site puts it on the backdrop and publishes it within a few minutes.' : 'Saved. It shows in the car\'s Marketplace and social photos within a few minutes.');
    onDone();
  };
  return (
    <li className="gs-view" data-testid={it.testId}>
      <div className="gs-view__head"><strong>{it.label}</strong>{it.refused ? <span className="gs-note">Last paste refused: {it.refused}</span> : null}</div>
      <div className="gs-actions">
        <button type="button" className="btn btn--sm" data-testid="gs-copy-all"
          onClick={() => copyAll(it.sources).then(() => say('idle', 'All images copied as one picture. Paste it into Gemini, then paste the words.'), (e: unknown) => say('error', `Not copied: ${e instanceof Error ? e.message : 'error'}`))}>
          Copy all images in one picture
        </button>
        {it.sources.map((s) => (
          <button key={s.path} type="button" className="btn btn--ghost btn--sm" data-testid="gs-copy-image"
            onClick={() => copyImage(s).then(() => say('idle', `${s.label.split(':')[0]} copied. Paste it into Gemini.`), (e: unknown) => say('error', `Not copied: ${e instanceof Error ? e.message : 'error'}`))}>
            Copy {s.label}
          </button>
        ))}
        <button type="button" className="btn btn--sm" data-testid="gs-copy-words"
          onClick={() => navigator.clipboard.writeText(it.prompt).then(() => say('idle', 'The words are copied. Paste them into Gemini after the images.'), () => say('error', 'The words could not be copied.'))}>
          Copy the words
        </button>
      </div>
      <details className="gs-words"><summary>Show the words</summary><p>{it.prompt}</p></details>
      <div className="gs-paste adm-empty" tabIndex={0} role="button" data-testid="gs-paste" aria-label={`Paste the image Gemini made: ${it.car}, ${it.label}`}
        onPaste={(e) => { const f = [...e.clipboardData.items].find((x) => x.type.startsWith('image/'))?.getAsFile(); if (f) { e.preventDefault(); void send(f); } else say('error', 'The clipboard holds no image. Use Copy image in Gemini first.'); }}>
        {/* eslint-disable-next-line @next/next/no-img-element -- a blob of the paste, not a site image */}
        {preview ? <img src={preview} alt={`The pasted ${it.label}`} className="gs-preview" /> : <span>Click here, then paste the image Gemini made (Cmd+V or Ctrl+V)</span>}
      </div>
      <label className="gs-file">Or choose the file <input type="file" accept="image/png,image/jpeg" onChange={(e) => { const f = e.target.files?.[0]; if (f) void send(f); }} /></label>
      {st.text ? <p className={st.kind === 'error' ? 'alert alert--error' : 'gs-note'} role="status">{st.text}</p> : null}
    </li>
  );
}

function groupCopies(items: readonly MarketingStudioItem[]) {
  const out: Array<{ vehicleId: string; car: string; slug: string | null; items: MarketingStudioItem[] }> = [];
  for (const it of items) {
    const last = out[out.length - 1];
    if (last && last.vehicleId === it.vehicleId) last.items.push(it); else out.push({ vehicleId: it.vehicleId, car: it.car, slug: it.slug, items: [it] });
  }
  return out;
}

export function GeminiStudio({ cars, copies, rules }: { cars: Car[]; copies: MarketingStudioItem[]; /** REQ-841: studio.ts STUDIO_RULES */ rules: readonly string[] }) {
  const router = useRouter();
  const [fill, setFill] = useState<string>('');
  const queue = async () => {
    setFill('Queuing...');
    const r = await fetch('/api/admin/gemini-studio/fill', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ cars: 3 }) }).catch(() => null);
    const j = (await r?.json().catch(() => null)) as { ok?: boolean; cars?: number; queued?: number; message?: string } | null;
    setFill(j?.ok ? `${j.queued ?? 0} views of ${j.cars ?? 0} cars queued. They show here within a few minutes.` : j?.message ?? 'Could not queue the cars.');
    router.refresh();
  };
  return (
    <div className="gs">
      <div className="gs-actions">
        <button type="button" className="btn btn--primary" data-testid="gs-fill" onClick={queue}>Queue the next 3 cars</button>
        <button type="button" className="btn btn--ghost" onClick={() => router.refresh()}>Refresh the list</button>
        {fill ? <span className="gs-note" role="status">{fill}</span> : null}
      </div>
      <details open data-testid="gs-rules">
        <summary className="gs-section">The rules for every view</summary>
        <ol className="gs-note">{rules.map((r) => <li key={r}>{r}</li>)}</ol>
      </details>
      {cars.length === 0 ? <p className="adm-empty">No view is waiting for an image. Queue the next cars to start.</p> : <><CarBar rows={cars} /><CarItems rows={cars}>{(c) => (
        <Card key={c.vehicleId} title={c.car} aside={c.slug ? <Link className="link" href={`/cars/${c.slug}`}>Car page</Link> : undefined} testId="gs-car">
          <ol className="gs-views">{c.items.map((it) => <View key={it.photoId} it={fromView(it)} onDone={() => setTimeout(() => router.refresh(), 1500)} />)}</ol>
        </Card>
      )}</CarItems></>}
      <h2 className="gs-section">Marketplace and social photos</h2>
      <p className="gs-note">Each copy of a car&apos;s marketing set that needs a new place or a person.</p>
      {copies.length === 0 ? <p className="adm-empty">No Marketplace or social copy is waiting for an image.</p> : <><CarBar rows={groupCopies(copies)} /><CarItems rows={groupCopies(copies)}>{(c) => (
        <Card key={c.vehicleId} title={c.car} aside={c.slug ? <Link className="link" href={`/cars/${c.slug}`}>Car page</Link> : undefined} testId="gs-copies">
          <ol className="gs-views">{c.items.map((it) => <View key={it.copyId} it={fromCopy(it)} onDone={() => setTimeout(() => router.refresh(), 1500)} />)}</ol>
        </Card>
      )}</CarItems></>}
    </div>
  );
}
