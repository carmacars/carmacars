'use client';
import { useEffect, useRef, useState } from 'react';
import { Viewer, type ViewerApi } from './Viewer';
import { lensDo, lensRead, type LensFrame } from './client';

// Lens live view (REQ-1097): the page a live visitor has open, now. Staff only. Starting it tells the visitor's browser (it
// asks every 8 seconds) to send a masked frame every 2 seconds; it stops 10 minutes later, or when this closes. Every start is
// written to the audit log. Nothing a visitor types is in the picture.
const FRAME_MS = 2000, RENEW_MS = 5 * 60_000, SLOW_MS = 20_000;

/** Why a watch can stay empty: Lens never shows these pages, or the visitor's tab is not on screen. */
export const NO_PICTURE = 'No picture yet. The visitor may be on a page Lens never shows (booking, request, contact, sign-in), have the tab hidden, or have left the site. It keeps trying while this is open.';

export function WatchLive({ session, who, onClose }: { session: string; who: string; onClose: () => void }) {
  const [html, setHtml] = useState<string | null>(null);
  const [pos, setPos] = useState<LensFrame['pos'] | null>(null);
  const [state, setState] = useState<'start' | 'waiting' | 'live' | 'ended'>('start');
  const [err, setErr] = useState('');
  const [slow, setSlow] = useState(false);
  const since = useRef(-1);
  const api = useRef<ViewerApi | null>(null);
  useEffect(() => {
    let alive = true;
    let timer: ReturnType<typeof setInterval> | undefined, renew: ReturnType<typeof setInterval> | undefined;
    const poll = async () => {
      try {
        const f = await lensRead<LensFrame>('lens_frame', { session, since: since.current });
        if (!alive) return;
        // one watch row per visitor: another staff member who stops watching ends it for everyone. While this is open it asks again,
        // and the server refuses with the reason when the visitor has left
        if (!f.watching) { since.current = -1; setState('waiting'); await lensDo('lens_watch', { session }); return; }
        if (f.waiting || f.seq === undefined) { setState('waiting'); return; }
        if (f.html) { since.current = f.seq; setHtml(f.html); }
        if (f.pos) setPos(f.pos);
        setState(f.stale ? 'waiting' : 'live');
      } catch (e) { if (alive) setErr(e instanceof Error ? e.message : 'Could not load'); }
    };
    lensDo('lens_watch', { session }).then(() => {
      if (!alive) return;
      setState('waiting');
      void poll();
      timer = setInterval(() => void poll(), FRAME_MS);
      renew = setInterval(() => void lensDo('lens_watch', { session }).catch(() => undefined), RENEW_MS);
    }).catch((e: unknown) => { if (alive) setErr(e instanceof Error ? e.message : 'That did not work'); });
    return () => { alive = false; if (timer) clearInterval(timer); if (renew) clearInterval(renew); void lensDo('lens_unwatch', { session }).catch(() => undefined); };
  }, [session]);
  // REQ-1245: no picture after 20 seconds is said in words, with the reasons it happens, instead of "Connecting" for ever
  useEffect(() => {
    if (html) return;
    const t = setTimeout(() => setSlow(true), SLOW_MS);
    return () => clearTimeout(t);
  }, [html]);
  const ready = (a: ViewerApi) => { api.current = a; if (pos) a.win?.scrollTo(pos.sx, pos.sy); };
  useEffect(() => { if (pos) api.current?.win?.scrollTo(pos.sx, pos.sy); }, [pos, html]);
  return (
    <div className="lens-watch" data-testid="lens-watch">
      <div className="lens-watch__head">
        <b>{who}</b>
        <span className={`lens-dot lens-dot--${state}`} role="status">{state === 'live' ? 'Live' : state === 'ended' ? 'Stopped' : 'Connecting'}</span>
        <button type="button" className="btn btn--quiet btn--sm" onClick={onClose}>Stop watching</button>
      </div>
      {err ? <p className="pt-note" role="alert">{err}</p>
        : html && pos ? (
          <Viewer html={html} vw={pos.vw} height={pos.vh} follow={pos.cx} onReady={ready} label={`Live page of ${who}`}>
            {() => <span className="lens-cursor" style={{ transform: `translate(${pos.cx}px, ${pos.cy}px)` }} aria-hidden />}
          </Viewer>)
          : <p className="vs-empty" data-testid="lens-watch-wait">{state === 'ended' ? 'The watch ended.' : slow ? NO_PICTURE : 'Connecting to the visitor’s page. This takes up to 10 seconds.'}</p>}
    </div>
  );
}
