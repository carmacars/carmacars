'use client';
import { useEffect, useRef, useState } from 'react';
import { staffDo, staffRead } from '@/server/actions/staff-tools';
import { IMAGE_MAX_BYTES, IMAGE_SIZES, bigEnough, drawSocialImage, type ImageFormat, type ImageKit } from './image';

// Social rethink (5780, REQ-615): "Social pictures" for a car: the feed (4:5) and story (9:16) pictures designed for social
// media from one of its real approved photos. The only pictures a social photo post may use. Admin, Fleet, customer service, Sales.
type Img = { id: string; path: string; format: ImageFormat; bytes: number; at: string };
type Kit = ImageKit & { vehicle: string; photos: string[]; images: Img[]; budget?: { spent_microusd: number; budget_microusd: number; over: boolean } };
const WORDS: Record<ImageFormat, string> = { feed: 'Feed picture (4:5)', story: 'Story picture (9:16)' };

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((res, rej) => { const i = new Image(); i.decoding = 'async'; i.onload = () => res(i); i.onerror = () => rej(new Error('The photo could not be loaded')); i.src = src; });
}

export function SocialPictures({ vehicle }: { vehicle: string }) {
  const [kit, setKit] = useState<Kit | null>(null);
  const [photo, setPhoto] = useState(0);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [tick, setTick] = useState(0);
  const alive = useRef(true);
  useEffect(() => () => { alive.current = false; }, []);
  useEffect(() => { let on = true; void staffRead<Kit>('social_video_kit', { vehicle }).then((r) => { if (on && r.ok) setKit(r.data); }); return () => { on = false; }; }, [vehicle, tick]);
  if (!kit) return null;
  const make = async (fmt: ImageFormat) => {
    setBusy(true); setMsg(null);
    try {
      const img = await loadImage(`/api/social/video?vehicle=${vehicle}&photo=${photo}`);
      if (!bigEnough(img.naturalWidth, fmt)) throw new Error('This photo is too small for a social picture: choose a larger one.');
      const o = IMAGE_SIZES[fmt];
      const canvas = document.createElement('canvas'); canvas.width = o.w; canvas.height = o.h;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('This browser cannot draw the picture.');
      drawSocialImage(ctx, img, { w: img.naturalWidth, h: img.naturalHeight }, kit, fmt);
      const blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, 'image/jpeg', 0.88));
      if (!blob || blob.size > IMAGE_MAX_BYTES) throw new Error('The picture could not be made.');
      const fd = new FormData();
      fd.set('vehicle', vehicle); fd.set('format', fmt); fd.set('file', new File([blob], 'picture.jpg', { type: 'image/jpeg' }));
      const r = await fetch('/api/social/image', { method: 'POST', body: fd });
      const j = (await r.json().catch(() => ({}))) as { ok?: boolean; message?: string };
      if (!r.ok || !j.ok) throw new Error(j.message ?? 'The picture was not saved.');
      if (alive.current) { setMsg({ ok: true, text: `${WORDS[fmt]} saved. Posts for this car use it when approved.` }); setTick((n) => n + 1); }
    } catch (e) { if (alive.current) setMsg({ ok: false, text: e instanceof Error ? e.message : 'The picture could not be made.' }); }
    finally { if (alive.current) setBusy(false); }
  };
  /** An image made in Gemini from this car's real photos (Admin > Gemini studio flow): accepted only in the feed or story shape. */
  const paste = async (file: File) => {
    setBusy(true); setMsg(null);
    try {
      const url = URL.createObjectURL(file);
      const img = await loadImage(url).finally(() => URL.revokeObjectURL(url));
      const ratio = img.naturalWidth / img.naturalHeight;
      const fmt: ImageFormat | null = Math.abs(ratio - 4 / 5) < 0.02 ? 'feed' : Math.abs(ratio - 9 / 16) < 0.02 ? 'story' : null;
      if (!fmt) throw new Error('Ask Gemini for 4:5 (feed) or 9:16 (story): this picture has another shape.');
      if (!bigEnough(img.naturalWidth, fmt)) throw new Error('This picture is too small: at least 760 pixels wide.');
      const fd = new FormData();
      fd.set('vehicle', vehicle); fd.set('format', fmt); fd.set('file', file);
      const r = await fetch('/api/social/image', { method: 'POST', body: fd });
      const j = (await r.json().catch(() => ({}))) as { ok?: boolean; message?: string };
      if (!r.ok || !j.ok) throw new Error(j.message ?? 'The picture was not saved.');
      if (alive.current) { setMsg({ ok: true, text: `${WORDS[fmt]} saved from Gemini.` }); setTick((n) => n + 1); }
    } catch (e) { if (alive.current) setMsg({ ok: false, text: e instanceof Error ? e.message : 'The picture could not be saved.' }); }
    finally { if (alive.current) setBusy(false); }
  };
  const remove = (id: string) => { void staffDo<Kit>('social_image_remove', { id }).then((r) => { if (r.ok) setKit(r.data); else setMsg({ ok: false, text: r.message }); }); };
  return (
    <section className="stack" data-testid="social-pictures" aria-labelledby={`sp-${vehicle}`}>
      <h3 className="d4" id={`sp-${vehicle}`}>Social pictures</h3>
      <p className="small muted">Pictures made for social media from one of this car&apos;s real approved photos: the right shape for the feed or a story, {kit.brand} at the top, the car and the call to action at the bottom.</p>
      {kit.photos.length === 0 ? <p className="small">Approve a photo of the car first.</p> : (
        <div className="row" style={{ gap: '0.5rem', alignItems: 'center', flexWrap: 'wrap' }}>
          <label className="small">Photo{' '}
            <select className="select" style={{ width: 'auto', maxWidth: '100%' }} value={photo} onChange={(e) => setPhoto(Number(e.target.value))} disabled={busy}>
              {kit.photos.map((_, i) => <option key={i} value={i}>{i === 0 ? 'Cover photo' : `Photo ${i + 1}`}</option>)}
            </select>
          </label>
          <button className="btn btn--primary btn--sm" type="button" disabled={busy} onClick={() => void make('feed')} data-testid="social-picture-feed">{busy ? 'Making…' : 'Make feed picture'}</button>
          <button className="btn btn--primary btn--sm" type="button" disabled={busy} onClick={() => void make('story')} data-testid="social-picture-story">Make story picture</button>
        </div>)}
      <label className="btn btn--ghost btn--sm" data-testid="social-picture-paste">Add a picture made in Gemini (4:5 or 9:16, from the car&apos;s real photos)
        <input type="file" accept="image/jpeg,image/png" hidden disabled={busy} onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void paste(f); }} />
      </label>
      {kit.budget && <p className="small muted" data-testid="social-ai-budget">AI spend this month: ${(kit.budget.spent_microusd / 1e6).toFixed(2)} of ${(kit.budget.budget_microusd / 1e6).toFixed(0)}{kit.budget.over ? '. The budget is used up: no paid AI runs until next month.' : '.'}</p>}
      {msg && <p className={`alert ${msg.ok ? 'alert--ok' : 'alert--error'}`} role={msg.ok ? 'status' : 'alert'}><span>{msg.text}</span></p>}
      {kit.images.length > 0 && <ul className="row" style={{ gap: '0.75rem', flexWrap: 'wrap', alignItems: 'flex-start' }} data-testid="social-picture-list">{kit.images.map((i) => (
        <li key={i.id} className="stack" style={{ gap: '0.25rem', width: 120 }}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={`/api/social/image?vehicle=${vehicle}&image=${i.id}`} alt={WORDS[i.format]} width={120} height={i.format === 'feed' ? 150 : 213} loading="lazy" style={{ borderRadius: 'var(--r-1)', background: 'var(--black)' }} />
          <span className="small">{WORDS[i.format]}</span>
          <span className="row" style={{ gap: '0.25rem' }}>
            <a className="btn btn--ghost btn--sm" href={`/api/social/image?vehicle=${vehicle}&image=${i.id}&download=1`} download>Download</a>
            <button className="btn btn--ghost btn--sm" type="button" onClick={() => remove(i.id)}>Remove</button>
          </span>
        </li>))}</ul>}
    </section>
  );
}
