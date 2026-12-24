'use client';
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';

// Lens: draws a masked page copy as a picture. A sandboxed frame without scripts (it may only be reached from here, to scroll
// it and draw on it), scaled to the width available, with the reveal effects turned off so nothing stays invisible.
const STILL = '<style>*,*::before,*::after{animation:none!important;transition:none!important;caret-color:transparent!important}.fx-rv,.fx-rv.is-in{opacity:1!important;transform:none!important}html{scroll-behavior:auto!important}</style>';
const withStill = (html: string) => (html.includes('</head>') ? html.replace('</head>', `${STILL}</head>`) : STILL + html);

export interface ViewerApi { win: Window | null; doc: Document | null; scale: number }
/** `height` is the page's drawn height in pixels: the viewport (a replay, scrolled inside) or the whole page (a heat map). */
export function Viewer({ html, vw, height, onReady, children, label }: { html: string; vw: number; height: number; onReady?: (a: ViewerApi) => void; children?: (scale: number) => ReactNode; label: string }) {
  const box = useRef<HTMLDivElement>(null);
  const frame = useRef<HTMLIFrameElement>(null);
  const [scale, setScale] = useState(1);
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const fit = () => setScale(Math.min(1, el.clientWidth / vw));
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    return () => ro.disconnect();
  }, [vw]);
  useEffect(() => {
    const f = frame.current;
    if (!f) return;
    const ready = () => onReady?.({ win: f.contentWindow, doc: f.contentDocument, scale });
    f.addEventListener('load', ready);
    // REQ-1245: the frame may have finished loading before this listener was added (a small copy loads at once): the copy is
    // there when the frame's own address is the copy's (about:srcdoc), not the empty page every frame starts as
    const d = f.contentDocument;
    if (d && d.readyState === 'complete' && f.contentWindow?.location.href === 'about:srcdoc') ready();
    return () => f.removeEventListener('load', ready);
  }, [html, onReady, scale]);
  return (
    <div className="lens-view" ref={box} style={{ height: Math.round(height * scale) }} data-testid="lens-viewer">
      <div className="lens-view__stage" style={{ width: vw, height, transform: `scale(${scale})` }}>
        <iframe ref={frame} title={label} sandbox="allow-same-origin" srcDoc={withStill(html)} width={vw} height={height} className="lens-view__frame" tabIndex={-1} />
        {children?.(scale)}
      </div>
    </div>
  );
}
