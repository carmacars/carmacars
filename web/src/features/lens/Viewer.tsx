'use client';
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { pinVh } from './model';

// Lens: draws a masked page copy as a picture. A sandboxed frame without scripts (it may only be reached from here, to scroll
// it and draw on it), scaled to the width available, with the reveal effects and the skipped drawing of far sections turned off so nothing stays blank.
const STILL = '<style>*,*::before,*::after{animation:none!important;transition:none!important;caret-color:transparent!important;content-visibility:visible!important}.fx-rv,.fx-rv.is-in{opacity:1!important;transform:none!important}html{scroll-behavior:auto!important}</style>';
const withStill = (html: string) => (html.includes('</head>') ? html.replace('</head>', `${STILL}</head>`) : STILL + html);

/** Every screen-height unit of the copy's styles as pixels of the visitor's screen. */
function pinScreenHeight(doc: Document, h: number) {
  const fix = (s: CSSStyleDeclaration) => { const t = s.cssText, n = pinVh(t, h); if (n !== t) s.cssText = n; };
  const walk = (rules: CSSRuleList) => { for (const r of Array.from(rules)) { if ('style' in r) fix(r.style as CSSStyleDeclaration); if ('cssRules' in r) walk(r.cssRules as CSSRuleList); } };
  for (const s of Array.from(doc.styleSheets)) { try { walk(s.cssRules); } catch { /* another site's sheet is not readable */ } }
  for (const e of Array.from(doc.querySelectorAll<HTMLElement>('[style*="vh"]'))) fix(e.style);
}

export interface ViewerApi { win: Window | null; doc: Document | null; scale: number }
/** `height` is the page's drawn height in pixels: the viewport (a replay, scrolled inside) or the whole page (a heat map). */
/** On a phone a computer's page fitted to the width is about 250 px wide: nobody can read it. There it is drawn no smaller than this,
 *  and its box slides sideways, following the visitor's pointer (REQ-1245). */
const MIN_SCALE = 0.55;
/** `screenH`: the height of the visitor's screen, when the whole page is drawn: a part as tall as the screen (100vh) keeps that height,
 *  it does not grow to the height of the page. */
export function Viewer({ html, vw, height, follow, screenH, onReady, children, label }: { html: string; vw: number; height: number; follow?: number; screenH?: number; onReady?: (a: ViewerApi) => void; children?: (scale: number) => ReactNode; label: string }) {
  const box = useRef<HTMLDivElement>(null);
  const frame = useRef<HTMLIFrameElement>(null);
  const [scale, setScale] = useState(1);
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const fit = () => setScale(Math.min(1, Math.max(el.clientWidth / vw, MIN_SCALE)));
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    return () => ro.disconnect();
  }, [vw]);
  useEffect(() => {
    const f = frame.current;
    if (!f) return;
    const ready = () => { if (screenH && f.contentDocument) pinScreenHeight(f.contentDocument, screenH); onReady?.({ win: f.contentWindow, doc: f.contentDocument, scale }); };
    f.addEventListener('load', ready);
    // REQ-1245: the frame may have finished loading before this listener was added (a small copy loads at once): the copy is
    // there when the frame's own address is the copy's (about:srcdoc), not the empty page every frame starts as
    const d = f.contentDocument;
    if (d && d.readyState === 'complete' && f.contentWindow?.location.href === 'about:srcdoc') ready();
    return () => f.removeEventListener('load', ready);
  }, [html, onReady, scale, screenH]);
  useEffect(() => { const el = box.current; if (el && follow !== undefined && el.scrollWidth > el.clientWidth + 1) el.scrollLeft = follow * scale - el.clientWidth / 2; }, [follow, scale]);
  return (
    <div className="lens-view" ref={box} style={{ height: Math.round(height * scale) }} data-testid="lens-viewer">
      <div style={{ width: Math.floor(vw * scale), height: 1 }} aria-hidden />
      <div className="lens-view__stage" style={{ width: vw, height, transform: `scale(${scale})` }}>
        <iframe ref={frame} title={label} sandbox="allow-same-origin" srcDoc={withStill(html)} width={vw} height={height} className="lens-view__frame" tabIndex={-1} />
        {children?.(scale)}
      </div>
    </div>
  );
}
