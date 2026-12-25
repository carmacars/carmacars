'use client';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Viewer, type ViewerApi } from './Viewer';
import { stateAt } from './model';
import { lensRead, type LensCopy, type LensRecording } from './client';
import { SkeletonLines } from '@/components/Skeleton';

// Lens replay (REQ-1096): the masked page with the visitor's cursor, scroll and clicks played back from the track
// ([milliseconds, 0 move | 1 scroll | 2 click, a, b]). A light replay: the page is as it was after it loaded, not every change.
const SPEEDS = [1, 2, 4];

export function Player({ view, onOpen }: { view: number; onOpen: (view: number) => void }) {
  const [st, setSt] = useState<{ rec: LensRecording | null; copy: LensCopy | null; err: string }>({ rec: null, copy: null, err: '' });
  const { rec, copy, err } = st;
  const [t, setT] = useState(0);
  const [playOn, setPlay] = useState(true);
  const [speed, setSpeed] = useState(1);
  const api = useRef<ViewerApi | null>(null);
  useEffect(() => {
    let live = true;
    Promise.all([lensRead<LensRecording>('lens_recording', { view }), lensRead<LensCopy>('lens_snapshot', { view })])
      .then(([r, c]) => { if (live) setSt({ rec: r, copy: c, err: '' }); }).catch((e: unknown) => { if (live) setSt({ rec: null, copy: null, err: e instanceof Error ? e.message : 'Could not load' }); });
    return () => { live = false; };
  }, [view]);
  const end = useMemo(() => (rec?.track.length ? rec.track[rec.track.length - 1]![0]! + 1500 : 3000), [rec]);
  const play = playOn && t < end;
  useEffect(() => {
    if (!play || !rec) return;
    let last = performance.now(), raf = 0;
    const tick = (now: number) => {
      const d = (now - last) * speed;
      last = now;
      setT((x) => Math.min(end, x + d));
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [play, rec, speed, end]);
  const s = useMemo(() => (rec ? stateAt(rec.track, t) : { cx: 0, cy: 0, sy: 0 }), [rec, t]);
  useEffect(() => { api.current?.win?.scrollTo(0, s.sy); }, [s.sy]);
  const ready = useCallback((a: ViewerApi) => { api.current = a; a.win?.scrollTo(0, s.sy); }, [s.sy]);
  if (err) return <p className="pt-note" role="alert">{err}</p>;
  if (!rec || !copy) return <SkeletonLines />;
  if (!copy.html) return <p className="vs-empty">This copy is no longer kept.</p>;
  const clicks = rec.track.filter((e) => e[1] === 2 && e[0]! <= t && t - e[0]! < 700);
  return (
    <div className="lens-player" data-testid="lens-player">
      <Viewer html={copy.html} vw={rec.vw} height={rec.vh} follow={s.cx} onReady={ready} label={`Replay of ${rec.path}`}>
        {() => <>
          <span className="lens-cursor" style={{ transform: `translate(${s.cx}px, ${s.cy}px)` }} aria-hidden />
          {clicks.map((c) => <span key={c[0]} className="lens-ripple" style={{ left: c[2], top: c[3] }} aria-hidden />)}
        </>}
      </Viewer>
      <div className="lens-bar">
        <button type="button" className="btn btn--sm" onClick={() => { if (t >= end) { setT(0); setPlay(true); } else setPlay((p) => !p); }} data-testid="lens-play">{play ? 'Pause' : t >= end ? 'Replay' : 'Play'}</button>
        <input type="range" min={0} max={end} value={Math.min(t, end)} onChange={(e) => { setT(Number(e.target.value)); setPlay(false); }} aria-label="Position" className="lens-range" />
        <button type="button" className="btn btn--quiet btn--sm" onClick={() => setSpeed(SPEEDS[(SPEEDS.indexOf(speed) + 1) % SPEEDS.length]!)} aria-label="Speed">{speed}x</button>
      </div>
      {rec.others.length > 1 && (
        <p className="small lens-steps">{rec.others.map((o) => <button type="button" key={o.view} className={`lens-step${o.view === view ? ' is-on' : ''}`} onClick={() => onOpen(o.view)}>{o.label ?? o.path}{o.rage + o.dead ? ' !' : ''}</button>)}</p>
      )}
    </div>
  );
}
