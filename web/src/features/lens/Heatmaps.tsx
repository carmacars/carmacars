'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Viewer, type ViewerApi } from './Viewer';
import { DEVICE_WORDS, lensRead, pageName, type LensCopy, type LensHeat, type LensPageRow } from './client';
import { heatRadius } from './model';
import { SkeletonLines } from '@/components/Skeleton';

// Lens heat maps (REQ-1096): where people click and how far down they read, drawn over the masked copy of the page, for one
// page and one kind of screen (the layout decides, so a phone and a computer never share a map).
type Layer = 'clicks' | 'rage' | 'dead' | 'scroll';
const LAYERS: Array<[Layer, string]> = [['clicks', 'Clicks'], ['rage', 'Rage clicks'], ['dead', 'Dead clicks'], ['scroll', 'How far they read']];

export function drawHeat(doc: Document, h: LensHeat, vw: number, height: number, layer: Layer) {
  doc.getElementById('lens-heat')?.remove();
  const c = doc.createElement('canvas');
  c.id = 'lens-heat'; c.width = vw; c.height = height;
  c.setAttribute('style', `position:absolute;left:0;top:0;width:${vw}px;height:${height}px;pointer-events:none;z-index:2147483647`);
  doc.documentElement.appendChild(c);
  const g = c.getContext('2d');
  if (!g) return;
  if (layer === 'scroll') {
    h.depth.forEach((pct, i) => {
      const y0 = (i / 10) * height, y1 = ((i + 1) / 10) * height;
      g.fillStyle = `rgba(185,28,28,${(0.12 + (1 - pct / 100) * 0.55).toFixed(2)})`;
      g.fillRect(0, y0, vw, y1 - y0);
      g.fillStyle = '#fff'; g.font = 'bold 18px sans-serif';
      g.fillText(`${pct}% reach ${(i + 1) * 10}%`, 12, y0 + 26);
    });
    return;
  }
  const cells = h.cells.filter((x) => (layer === 'clicks' ? true : layer === 'rage' ? x.r > 0 : x.d > 0));
  const max = Math.max(1, ...cells.map((x) => (layer === 'clicks' ? x.n : layer === 'rage' ? x.r : x.d)));
  const rad = heatRadius(vw);
  for (const x of cells) {
    const n = layer === 'clicks' ? x.n : layer === 'rage' ? x.r : x.d;
    const px = (x.x / 1000) * vw, a = 0.18 + 0.62 * (n / max);
    const gr = g.createRadialGradient(px, x.y, 0, px, x.y, rad);
    const rgb = layer === 'clicks' ? '220,38,38' : layer === 'rage' ? '0,0,0' : '37,99,235';
    gr.addColorStop(0, `rgba(${rgb},${a.toFixed(2)})`);
    gr.addColorStop(1, `rgba(${rgb},0)`);
    g.fillStyle = gr;
    g.fillRect(px - rad, x.y - rad, rad * 2, rad * 2);
  }
}

export function Heatmaps({ pages, startPath, startDevice, days }: { pages: LensPageRow[]; startPath?: string; startDevice?: LensPageRow['device']; days: number }) {
  const first = pages.find((p) => p.path === startPath && p.device === startDevice) ?? pages.find((p) => p.has_copy) ?? pages[0];
  const [key, setKey] = useState(first ? `${first.path}|${first.device}` : '');
  const [layer, setLayer] = useState<Layer>('clicks');
  const [st, setSt] = useState<{ k: string; heat: LensHeat | null; copy: LensCopy | null; err: string }>({ k: '', heat: null, copy: null, err: '' });
  const api = useRef<ViewerApi | null>(null);
  const [path, device] = key.split('|') as [string, LensPageRow['device']];
  useEffect(() => {
    if (!path) return;
    let live = true;
    const k = `${path}|${device}|${days}`;
    Promise.all([lensRead<LensHeat>('lens_heatmap', { path, device, days }), lensRead<LensCopy>('lens_snapshot', { path, device })])
      .then(([h, c]) => { if (live) setSt({ k, heat: h, copy: c, err: '' }); }).catch((e: unknown) => { if (live) setSt({ k, heat: null, copy: null, err: e instanceof Error ? e.message : 'Could not load' }); });
    return () => { live = false; };
  }, [path, device, days]);
  const cur = st.k === `${path}|${device}|${days}` ? st : null;
  const heat = cur?.heat ?? null, copy = cur?.copy ?? null, err = cur?.err ?? '';
  const vw = copy?.vw ?? 1280;
  const height = Math.max(heat?.doc_h ?? 0, copy?.doc_h ?? 0, copy?.vh ?? 600);
  const paint = useCallback((a: ViewerApi) => { api.current = a; if (a.doc && heat) drawHeat(a.doc, heat, vw, height, layer); }, [heat, vw, height, layer]);
  useEffect(() => { if (api.current?.doc && heat) drawHeat(api.current.doc, heat, vw, height, layer); }, [heat, vw, height, layer]);
  if (!pages.length) return <p className="vs-empty">No page views kept yet for this period.</p>;
  return (
    <div className="lens-heat" data-testid="lens-heatmaps">
      <div className="lens-filters">
        <label className="small lens-field"><span>Page</span>
          <select className="select" value={key} onChange={(e) => setKey(e.target.value)} data-testid="lens-page-pick">
            {pages.map((p) => <option key={`${p.path}|${p.device}`} value={`${p.path}|${p.device}`}>{pageName(p)} ({p.views})</option>)}
          </select></label>
        <div className="lens-seg" role="group" aria-label="Show">
          {LAYERS.map(([k, label]) => <button type="button" key={k} className={`lens-seg__b${layer === k ? ' is-on' : ''}`} aria-pressed={layer === k} onClick={() => setLayer(k)}>{label}</button>)}
        </div>
      </div>
      {err ? <p className="pt-note" role="alert">{err}</p> : !heat || !copy ? <SkeletonLines /> : (
        <>
          <p className="vs-stats"><span><b>{heat.views}</b> views</span><span><b>{heat.clicks}</b> clicks</span><span><b>{heat.rage}</b> rage</span><span><b>{heat.dead}</b> dead</span><span>{DEVICE_WORDS[heat.device]}</span></p>
          {layer !== 'scroll' && (layer === 'clicks' ? heat.clicks : layer === 'rage' ? heat.rage : heat.dead) === 0 && <p className="vs-empty" data-testid="lens-no-clicks">No {layer === 'clicks' ? 'clicks' : layer === 'rage' ? 'rage clicks' : 'dead clicks'} were recorded on this page in the last {days} days.</p>}
          {copy.html ? <Viewer html={copy.html} vw={vw} height={height} screenH={copy.vh ?? undefined} onReady={paint} label={`Heat map of ${heat.path}`} />
            : <p className="vs-empty" data-testid="lens-no-copy">No copy of this page yet. One is taken the next time a visitor opens it.</p>}
          {heat.targets.length > 0 && (
            <ul className="lens-targets" aria-label="Most clicked">
              {heat.targets.map((t) => <li key={t.sel}><code>{t.sel}</code><b>{t.n}</b>{t.r > 0 && <span className="lens-chip lens-chip--r">{t.r} rage</span>}{t.d > 0 && <span className="lens-chip lens-chip--d">{t.d} dead</span>}</li>)}
            </ul>)}
        </>)}
    </div>
  );
}
