// Lens in the app (REQ-1096, REQ-1097): the page copy, replay cursor, heat map and live view are drawn by the app inside a
// WebView, from one small page built here (the website draws the same with Viewer.tsx, Player.tsx and Heatmaps.tsx). The copy
// goes into a sandboxed frame without scripts; only the script below runs, and it only moves a cursor, scrolls the frame and
// draws on a canvas. No imports: the app reads this file as it is.
export interface WebDocOpts {
  html: string;
  /** the width and height the visitor's window had; the picture is scaled to the screen's width */
  vw: number; vh: number;
  /** the height of the stage: the window (replay, live) or the whole page (heat map) */
  height: number;
  /** a heat map's data and the layer drawn */
  heat?: { cells: Array<{ x: number; y: number; n: number; r: number; d: number }>; depth: number[] } | null;
  layer?: 'clicks' | 'rage' | 'dead' | 'scroll';
  base: string;
}

const STILL = '<style>*,*::before,*::after{animation:none!important;transition:none!important}.fx-rv,.fx-rv.is-in{opacity:1!important;transform:none!important}</style>';
const esc = (s: string) => JSON.stringify(s).replace(/</g, '\\u003c').replace(/[\u2028\u2029]/g, '');

const SCRIPT = `
(function(){
  var C=CFG, F=document.getElementById('f'), S=document.getElementById('s'), K=document.getElementById('k'), pend=null, scale=1;
  function fit(){ scale=Math.min(1,innerWidth/C.vw); S.style.transform='scale('+scale+')'; document.body.style.height=Math.round(C.height*scale)+'px'; }
  function heat(doc,h,layer){
    var o=doc.getElementById('lens-heat'); if(o) o.remove();
    var c=doc.createElement('canvas'); c.id='lens-heat'; c.width=C.vw; c.height=C.height;
    c.setAttribute('style','position:absolute;left:0;top:0;width:'+C.vw+'px;height:'+C.height+'px;pointer-events:none;z-index:2147483647');
    doc.documentElement.appendChild(c); var g=c.getContext('2d'); if(!g) return;
    if(layer==='scroll'){ h.depth.forEach(function(p,i){ var y0=i/10*C.height,y1=(i+1)/10*C.height; g.fillStyle='rgba(185,28,28,'+(0.12+(1-p/100)*0.55).toFixed(2)+')'; g.fillRect(0,y0,C.vw,y1-y0); g.fillStyle='#fff'; g.font='bold 18px sans-serif'; g.fillText(p+'% reach '+(i+1)*10+'%',12,y0+26); }); return; }
    var cells=h.cells.filter(function(x){return layer==='clicks'?true:layer==='rage'?x.r>0:x.d>0;});
    var val=function(x){return layer==='clicks'?x.n:layer==='rage'?x.r:x.d;}; var max=1; cells.forEach(function(x){max=Math.max(max,val(x));});
    var rad=Math.max(18,Math.round(C.vw/40)); var rgb=layer==='clicks'?'220,38,38':layer==='rage'?'0,0,0':'37,99,235';
    cells.forEach(function(x){ var px=x.x/1000*C.vw,a=0.18+0.62*(val(x)/max),gr=g.createRadialGradient(px,x.y,0,px,x.y,rad); gr.addColorStop(0,'rgba('+rgb+','+a.toFixed(2)+')'); gr.addColorStop(1,'rgba('+rgb+',0)'); g.fillStyle=gr; g.fillRect(px-rad,x.y-rad,rad*2,rad*2); });
  }
  F.onload=function(){ try{ if(C.heat) heat(F.contentDocument,C.heat,C.layer); if(pend!=null) F.contentWindow.scrollTo(0,pend); }catch(e){} };
  window.lensSet=function(s){ try{
    if(s.html!=null){ pend=s.sy||0; F.srcdoc=s.html; }
    if(s.sy!=null&&F.contentWindow){ pend=s.sy; F.contentWindow.scrollTo(0,s.sy); }
    if(s.cx!=null){ K.style.display='block'; K.style.transform='translate('+s.cx+'px,'+s.cy+'px)'; }
    if(s.heat&&F.contentDocument){ C.heat=s.heat; heat(F.contentDocument,s.heat,s.layer); }
  }catch(e){} };
  addEventListener('resize',fit); fit(); F.srcdoc=C.html;
})();`;

/** One complete page for a WebView: a sandboxed frame of the copy at the visitor's window size, scaled to fit, a cursor, and
 *  window.lensSet({ html?, sy?, cx?, cy?, heat?, layer? }) for the app to move things. */
export function webDoc(o: WebDocOpts): string {
  const html = o.html.includes('</head>') ? o.html.replace('</head>', `${STILL}</head>`) : STILL + o.html;
  const cfg = `{html:${esc(html)},vw:${Math.round(o.vw)},vh:${Math.round(o.vh)},height:${Math.round(o.height)},heat:${o.heat ? JSON.stringify(o.heat).replace(/</g, '\\u003c') : 'null'},layer:${esc(o.layer ?? 'clicks')}}`;
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><base href="${o.base.replace(/"/g, '')}/">
<style>html,body{margin:0;background:#fff;overflow-x:hidden}#s{position:absolute;left:0;top:0;transform-origin:0 0;width:${Math.round(o.vw)}px;height:${Math.round(o.height)}px}#f{border:0;display:block;width:${Math.round(o.vw)}px;height:${Math.round(o.height)}px;pointer-events:none}
#k{display:none;position:absolute;left:0;top:0;width:18px;height:18px;margin:-2px 0 0 -2px;border-radius:50% 50% 50% 0;background:#dc2626;border:2px solid #fff;box-shadow:0 2px 8px rgba(0,0,0,.4)}</style></head>
<body><div id="s"><iframe id="f" sandbox="allow-same-origin" title="Page copy"></iframe><span id="k"></span></div>
<script>var CFG=${cfg};${SCRIPT}</script></body></html>`;
}
