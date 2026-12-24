'use client';
import { useEffect, useRef, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { openPdf, drawPage, type PdfDoc } from '@/features/tolls/pdf';
import { detectBoxes, type PageText } from '@/features/company-documents/pdf-detect';
import { BOX_LABEL, fitBox, layoutProblems, parseLayout, serializeLayout, type Box, type BoxKind } from '@/features/company-documents/pdf-layout';
import { companyDocumentLayout } from '@/server/actions/company-documents';

// REQ-738: a PDF to sign. The page shows the uploaded PDF; the places to sign are boxes on it. "Find the places to sign" reads
// the text of each page (pdf.js, in this browser) and puts a box at each Signature, Initials, Printed name and Date label;
// every box can be moved, resized, given to another signer, removed, and more can be added. Read only (`readOnly`), the
// signer sees the same pages with the boxes of the whole document, theirs in colour.
const COLORS = ['#1a56db', '#b45309', '#047857', '#9333ea', '#be123c'];
const KINDS: BoxKind[] = ['signature', 'initials', 'name', 'date'];
const SIZE: Record<BoxKind, [number, number]> = { signature: [0.3, 0.05], initials: [0.1, 0.03], name: [0.25, 0.022], date: [0.17, 0.022] };

export function PdfLayoutEditor({ document: documentId, version, signers, initial, readOnly = false, mine }: {
  document: string; version: string; signers: Array<{ name: string; role_label: string }>; initial: string; readOnly?: boolean; mine?: number;
}) {
  const router = useRouter();
  const [doc, setDoc] = useState<PdfDoc | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [boxes, setBoxes] = useState<Box[]>(() => parseLayout(initial));
  const [sel, setSel] = useState<number | null>(null);
  const [who, setWho] = useState(0);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, run] = useTransition();
  useEffect(() => {
    let live = true;
    fetch(`/admin/company-documents/source/${version}`, { cache: 'no-store' })
      .then((r) => { if (!r.ok) throw new Error('The PDF could not be opened.'); return r.arrayBuffer(); })
      .then((b) => openPdf(b)).then((d) => { if (live) setDoc(d); }).catch((e: Error) => live && setErr(e.message));
    return () => { live = false; };
  }, [version]);

  const detect = async () => {
    if (!doc) return;
    setMsg(null);
    const pages: PageText[] = [];
    for (let n = 1; n <= doc.numPages; n++) {
      const pg = await doc.getPage(n); const vp = pg.getViewport({ scale: 1 }); const tc = await pg.getTextContent();
      pages.push({ page: n, width: vp.width, height: vp.height, items: (tc.items as Array<{ str?: string; transform?: number[]; width?: number; height?: number }>).filter((i) => i.str && i.transform)
        .map((i) => ({ str: i.str!, x: i.transform![4]!, y: i.transform![5]!, w: i.width ?? 0, h: Math.abs(i.height ?? i.transform![3] ?? 10) || 10 })) });
    }
    const found = detectBoxes(pages, signers.length);
    setBoxes(found); setSel(null);
    setMsg({ ok: found.length > 0, text: found.length ? `Found ${found.length} places. Move, resize, add or remove any of them, then save.` : 'No labels such as Signature or Date were found (a scanned PDF has no text). Add the boxes by hand.' });
  };
  // a PDF with no boxes yet: look for the places to sign as soon as it opens, so upload is one step
  const auto = useRef(false);
  useEffect(() => { if (doc && !readOnly && !boxes.length && !auto.current) { auto.current = true; void detect(); } }, [doc]); // eslint-disable-line react-hooks/exhaustive-deps
  const add = (page: number, kind: BoxKind) => { const [w, h] = SIZE[kind]; setBoxes((b) => { setSel(b.length); return [...b, fitBox({ kind, page, x: 0.1, y: 0.1, w, h, signer: who })]; }); };
  const patch = (i: number, p: Partial<Box>) => setBoxes((b) => b.map((x, n) => (n === i ? fitBox({ ...x, ...p }) : x)));
  const problems = layoutProblems(boxes, signers.length);
  const save = (send: boolean) => run(async () => {
    setMsg(null);
    const r = await companyDocumentLayout(documentId, version, serializeLayout(boxes), send);
    if (!r.ok) { setMsg({ ok: false, text: r.message }); return; }
    setMsg({ ok: true, text: r.data.sent ? 'Saved and sent: each signer is asked to sign.' : 'Boxes saved.' });
    router.refresh();
  });
  if (err) return <p className="error" role="alert">{err}</p>;
  if (!doc) return <p className="small muted" role="status">Opening the PDF…</p>;
  return (
    <div className="stack" data-testid="pdf-layout">
      {!readOnly && (<>
        <p className="adm-actions">
          <button type="button" className="btn btn--primary btn--sm" onClick={detect} data-testid="pdf-detect">Find the places to sign</button>
          <label className="field" style={{ flexDirection: 'row', gap: 'var(--s-2)', alignItems: 'center' }}><span className="label">Add for</span>
            <select className="select" value={who} onChange={(e) => setWho(Number(e.target.value))} data-testid="pdf-who">{signers.map((s, i) => <option key={i} value={i}>{s.name}</option>)}</select></label>
        </p>
        {sel !== null && boxes[sel] && (
          <div className="row" style={{ gap: 'var(--s-2)', flexWrap: 'wrap', alignItems: 'center' }} data-testid="pdf-selected">
            <select className="select" aria-label="Box type" value={boxes[sel]!.kind} onChange={(e) => patch(sel, { kind: e.target.value as BoxKind })}>{KINDS.map((k) => <option key={k} value={k}>{BOX_LABEL[k]}</option>)}</select>
            <select className="select" aria-label="Signer" value={boxes[sel]!.signer} onChange={(e) => patch(sel, { signer: Number(e.target.value) })}>{signers.map((s, i) => <option key={i} value={i}>{s.name}</option>)}</select>
            <button type="button" className="btn btn--ghost btn--sm" onClick={() => { setBoxes((b) => b.filter((_, n) => n !== sel)); setSel(null); }} data-testid="pdf-remove">Remove this box</button>
          </div>)}
      </>)}
      <div className="stack">{Array.from({ length: doc.numPages }, (_, n) => (
        <Page key={n} doc={doc} n={n + 1} boxes={boxes} signers={signers} sel={sel} readOnly={readOnly} mine={mine} onSelect={setSel} onPatch={patch}
          onAdd={readOnly ? undefined : (k) => add(n + 1, k)} />))}</div>
      {!readOnly && (<>
        {problems.length > 0 && <p className="small muted" role="status" data-testid="pdf-problems">{problems.join(' ')}</p>}
        <p className="adm-actions">
          <button type="button" className="btn btn--ghost btn--sm" disabled={pending} onClick={() => save(false)} data-testid="pdf-save">Save the boxes</button>
          <button type="button" className="btn btn--primary btn--sm" disabled={pending || problems.length > 0} title={problems.length > 0 ? 'Fix what the layout check lists first' : undefined} aria-busy={pending || undefined} onClick={() => save(true)} data-testid="pdf-send">{pending ? 'Working' : 'Save and send for signing'}</button>
        </p>
        {msg && <p className={msg.ok ? 'small' : 'error'} role={msg.ok ? 'status' : 'alert'} data-testid="pdf-msg">{msg.text}</p>}
      </>)}
    </div>
  );
}

function Page({ doc, n, boxes, signers, sel, readOnly, mine, onSelect, onPatch, onAdd }: {
  doc: PdfDoc; n: number; boxes: Box[]; signers: Array<{ name: string }>; sel: number | null; readOnly: boolean; mine?: number;
  onSelect: (i: number | null) => void; onPatch: (i: number, p: Partial<Box>) => void; onAdd?: (k: BoxKind) => void;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const wrap = useRef<HTMLDivElement>(null);
  useEffect(() => { if (canvas.current) void drawPage(doc, n, canvas.current, 900, true); }, [doc, n]);
  const drag = (i: number, mode: 'move' | 'size') => (e: React.PointerEvent) => {
    if (readOnly) return;
    e.preventDefault(); e.stopPropagation(); onSelect(i);
    const r = wrap.current!.getBoundingClientRect(); const b = boxes[i]!; const sx = e.clientX, sy = e.clientY;
    const move = (m: PointerEvent) => { const dx = (m.clientX - sx) / r.width, dy = (m.clientY - sy) / r.height;
      onPatch(i, mode === 'move' ? { x: b.x + dx, y: b.y + dy } : { w: b.w + dx, h: b.h + dy }); };
    const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); };
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up);
  };
  return (
    <div className="stack" style={{ gap: 'var(--s-1)' }}>
      <div ref={wrap} style={{ position: 'relative', width: '100%', border: '1px solid var(--grey-200)', touchAction: readOnly ? 'auto' : 'pan-y' }} onPointerDown={() => onSelect(null)}>
        <canvas ref={canvas} style={{ width: '100%', height: 'auto', display: 'block' }} aria-label={`Page ${n}`} />
        {boxes.map((b, i) => b.page !== n ? null : (
          <div key={i} role="button" tabIndex={readOnly ? -1 : 0} aria-label={`${BOX_LABEL[b.kind]} for ${signers[b.signer]?.name ?? 'a signer'}`} data-testid="pdf-box"
            onPointerDown={drag(i, 'move')} onKeyDown={(e) => { if (!readOnly && e.key === 'Delete') onSelect(null); }}
            style={{ position: 'absolute', left: `${b.x * 100}%`, top: `${b.y * 100}%`, width: `${b.w * 100}%`, height: `${b.h * 100}%`, boxSizing: 'border-box',
              border: `2px ${sel === i ? 'solid' : 'dashed'} ${COLORS[b.signer % COLORS.length]}`, background: `${COLORS[b.signer % COLORS.length]}${mine === undefined || mine === b.signer ? '26' : '0d'}`,
              cursor: readOnly ? 'default' : 'move', fontSize: 11, lineHeight: 1.1, color: COLORS[b.signer % COLORS.length], overflow: 'hidden', userSelect: 'none' }}>
            <span style={{ padding: 2, display: 'block' }}>{BOX_LABEL[b.kind]}, {signers[b.signer]?.name}</span>
            {!readOnly && sel === i && <span onPointerDown={drag(i, 'size')} aria-label="Resize" style={{ position: 'absolute', right: 0, bottom: 0, width: 14, height: 14, background: COLORS[b.signer % COLORS.length], cursor: 'nwse-resize' }} />}
          </div>))}
      </div>
      {onAdd && <p className="adm-actions small">Page {n}: add {KINDS.map((k) => <button key={k} type="button" className="btn btn--ghost btn--sm" onClick={() => onAdd(k)}>{BOX_LABEL[k]}</button>)}</p>}
    </div>
  );
}
