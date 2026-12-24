'use client';
import { useEffect, useRef, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { openPdf, drawPage, pageJpeg, askVision, type PdfDoc } from '@/features/tolls/pdf';
import { FIELD_KINDS, SOURCES, detectFields, fieldName, toItems, visionFields, type Field, type FieldKind, type FieldSource, type PageSize } from '@/features/partner-agreements/model';
import { partnerAgreementSave } from '@/server/actions/partner-agreements';
import { WhyDisabled } from '@/components/WhyDisabled';

// Admin > Company documents > a partner rental agreement (REQ-157, migration 5280): the partner's PDF page by page with the
// fields to sign, initial, date and fill drawn on it. The fields are found when the PDF opens (its text layer; a scan: the
// vision model, page by page), and the Admin moves a field by dragging it (finger or mouse) or with the arrow keys, resizes
// it from its corner, adds, removes and relabels fields, chooses the partner and what it applies to, then saves. Nothing
// is read by the server from the browser but the fields: the PDF itself is the one stored.
export interface PartnerState {
  owner_id: string | null; applies_to: 'all_cars' | 'chosen_bookings'; active: boolean; fields: Field[]; pages: PageSize[];
  detected_by: 'text' | 'vision' | 'none'; stale: boolean; bookings: string[]; counts: { open: number; signed: number };
}
export interface PartnerOption { id: string; name: string; kind: string; cars: number }

const MAX_SCAN_PAGES = 12;
let seq = 0;
const newId = () => `n${Date.now().toString(36)}${(seq++).toString(36)}`;

function PageCanvas({ doc, n, width }: { doc: PdfDoc; n: number; width: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    if (ref.current && width > 0) void drawPage(doc, n, ref.current, Math.round(width * Math.min(2, window.devicePixelRatio || 1)));
  }, [doc, n, width]);
  return <canvas ref={ref} className="pa-canvas" aria-hidden="true" />;
}

export function PartnerFields({ document: docId, version, saved, partners }: { document: string; version: string; saved: PartnerState | null; partners: PartnerOption[] }) {
  const router = useRouter();
  const [doc, setDoc] = useState<PdfDoc | null>(null);
  const [pages, setPages] = useState<PageSize[]>(saved?.pages ?? []);
  const [fields, setFields] = useState<Field[]>(saved && !saved.stale ? saved.fields : []);
  const [by, setBy] = useState<PartnerState['detected_by']>(saved?.detected_by ?? 'none');
  const [owner, setOwner] = useState(saved?.owner_id ?? '');
  const [applies, setApplies] = useState<PartnerState['applies_to']>(saved?.applies_to ?? 'all_cars');
  const [active, setActive] = useState(saved?.active ?? false);
  const [bookings, setBookings] = useState((saved?.bookings ?? []).join(', '));
  const [sel, setSel] = useState<string | null>(null);
  const [status, setStatus] = useState<string>('Opening the PDF');
  const [err, setErr] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [width, setWidth] = useState(0);
  const [addPage, setAddPage] = useState(1);
  const [pending, run] = useTransition();
  const wrap = useRef<HTMLDivElement>(null);
  const drag = useRef<{ id: string; mode: 'move' | 'size'; x0: number; y0: number; f: Field; rect: DOMRect } | null>(null);

  // the width the pages are drawn at: the column's, at most 900 pixels
  useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const fit = () => setWidth(Math.min(900, el.clientWidth));
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const detect = async (d: PdfDoc) => {
    setErr(null);
    setStatus('Finding the fields');
    const read: Array<{ items: ReturnType<typeof toItems>; size: PageSize }> = [];
    let chars = 0;
    for (let n = 1; n <= Math.min(d.numPages, 60); n++) {
      const p = await d.getPage(n);
      const vp = p.getViewport({ scale: 1 });
      const items = toItems((await p.getTextContent()).items as Array<{ str?: string; transform?: number[]; width?: number; height?: number }>);
      chars += items.reduce((k, i) => k + i.str.trim().length, 0);
      read.push({ items, size: { w: vp.width, h: vp.height } });
    }
    setPages(read.map((r) => r.size));
    if (chars > 20) {
      const found = detectFields(read);
      setFields(found); setBy('text');
      setStatus(found.length ? `Found ${found.length} field${found.length > 1 ? 's' : ''} in the text. Check each one, move it if needed, then save.` : 'No field found in the text. Add the fields below.');
      return;
    }
    // a scan: the vision model reads each page (the server checks the Admin and today's allowance)
    const out: Field[] = [];
    for (let n = 1; n <= Math.min(d.numPages, MAX_SCAN_PAGES); n++) {
      setStatus(`A scanned PDF: reading page ${n} of ${Math.min(d.numPages, MAX_SCAN_PAGES)} with the vision model`);
      const r = await askVision('agreement_fields', await pageJpeg(d, n, 1600));
      if (!r.ok) { setErr(`${r.message} Add the fields by hand.`); break; }
      out.push(...visionFields(r.data, n));
    }
    const ids = out.map((f, i) => ({ ...f, id: `f${i + 1}` }));
    setFields(ids); setBy(ids.length ? 'vision' : 'none');
    setStatus(ids.length ? `Found ${ids.length} field${ids.length > 1 ? 's' : ''} on the scan. Check each one, move it if needed, then save.` : 'No field found on the scan. Add the fields below.');
  };

  useEffect(() => {
    let live = true;
    (async () => {
      try {
        const res = await fetch(`/admin/partner-agreements/pdf/${version}`, { cache: 'no-store' });
        if (!res.ok) throw new Error(res.status === 404 ? 'The PDF is not there.' : `The PDF did not open (${res.status}).`);
        const d = await openPdf(await res.arrayBuffer());
        if (!live) return;
        setDoc(d);
        if (!saved || saved.stale || !saved.pages.length) await detect(d);
        else setStatus(`${saved.fields.length} field${saved.fields.length === 1 ? '' : 's'} saved. Drag a field to move it; select one to change it.`);
      } catch (e) { if (live) { setErr(e instanceof Error ? e.message : 'The PDF did not open.'); setStatus(''); } }
    })();
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [version]);

  const patch = (id: string, p: Partial<Field>) => setFields((xs) => xs.map((f) => (f.id === id ? { ...f, ...p } : f)));
  const within = (f: Field): Field => {
    const w = Math.max(0.01, Math.min(1, f.w)), h = Math.max(0.006, Math.min(1, f.h));
    return { ...f, w, h, x: Math.max(0, Math.min(1 - w, f.x)), y: Math.max(0, Math.min(1 - h, f.y)) };
  };
  const down = (e: React.PointerEvent, f: Field, mode: 'move' | 'size') => {
    e.stopPropagation();
    const page = (e.currentTarget as HTMLElement).closest('.pa-page') as HTMLElement | null;
    if (!page) return;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    drag.current = { id: f.id, mode, x0: e.clientX, y0: e.clientY, f, rect: page.getBoundingClientRect() };
    setSel(f.id);
  };
  const move = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    const dx = (e.clientX - d.x0) / d.rect.width, dy = (e.clientY - d.y0) / d.rect.height;
    const next = d.mode === 'move' ? { ...d.f, x: d.f.x + dx, y: d.f.y + dy } : { ...d.f, w: d.f.w + dx, h: d.f.h + dy };
    patch(d.id, within(next));
  };
  const up = () => { drag.current = null; };
  const key = (e: React.KeyboardEvent, f: Field) => {
    const step = e.shiftKey ? 0.02 : 0.004;
    const k: Record<string, Partial<Field>> = { ArrowLeft: { x: f.x - step }, ArrowRight: { x: f.x + step }, ArrowUp: { y: f.y - step }, ArrowDown: { y: f.y + step } };
    if (k[e.key]) { e.preventDefault(); patch(f.id, within({ ...f, ...k[e.key] })); }
    if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); setFields((xs) => xs.filter((x) => x.id !== f.id)); setSel(null); }
  };
  const add = (kind: FieldKind) => {
    const f: Field = within({ id: newId(), kind, page: Math.min(Math.max(1, addPage), Math.max(1, pages.length)), x: 0.3, y: 0.45, w: kind === 'initials' ? 0.1 : 0.3, h: kind === 'signature' ? 0.04 : 0.025,
      ...(kind === 'text' ? { source: 'fixed' as FieldSource } : {}) });
    setFields((xs) => [...xs, f]); setSel(f.id);
  };
  const save = () => run(async () => {
    setMsg(null);
    const r = await partnerAgreementSave({ document: docId, owner: owner || null, applies_to: applies, active, fields, detected_by: by,
      bookings: bookings.split(/[\s,;]+/).filter(Boolean) });
    if (!r.ok) { setMsg({ ok: false, text: r.message }); return; }
    setMsg({ ok: true, text: r.data.active ? `Saved: ${r.data.fields} fields. Bookings it applies to now sign it with our agreement.` : `Saved: ${r.data.fields} fields. Turn on "Use for bookings" when it is ready.` });
    router.refresh();
  });

  const cur = fields.find((f) => f.id === sel) ?? null;
  const noSig = !fields.some((f) => f.kind === 'signature');
  const why = !doc ? 'The PDF is still opening' : active && !owner ? 'Choose the partner first' : active && noSig ? 'Place a signature field first' : null;
  return (
    <div className="stack" data-testid="pa-editor">
      {saved?.stale && <p className="alert alert--warn" role="note"><span>A new version of the PDF is uploaded: the fields were found again on it. Check them and save.</span></p>}
      <p className="small" role="status" data-testid="pa-status">{status}</p>
      {err && <p className="alert alert--error" role="alert" data-testid="pa-error"><span>{err}</span></p>}

      <div className="adm-grid adm-grid--2">
        <label className="field"><span className="label">Partner</span>
          <select className="input" value={owner} onChange={(e) => setOwner(e.target.value)} data-testid="pa-owner">
            <option value="">Choose the partner</option>
            {partners.map((p) => <option key={p.id} value={p.id}>{p.name}{p.kind === 'partner' ? ' (partner company)' : ''}, {p.cars} car{p.cars === 1 ? '' : 's'}</option>)}
          </select></label>
        <fieldset className="field"><legend className="label">Applies to</legend>
          <label className="check"><input type="radio" name="pa-applies" checked={applies === 'all_cars'} onChange={() => setApplies('all_cars')} data-testid="pa-applies-all" /><span>Every booking of this partner&apos;s cars</span></label>
          <label className="check"><input type="radio" name="pa-applies" checked={applies === 'chosen_bookings'} onChange={() => setApplies('chosen_bookings')} data-testid="pa-applies-chosen" /><span>Only the bookings I choose</span></label>
        </fieldset>
      </div>
      <label className="field"><span className="label">{applies === 'chosen_bookings' ? 'Bookings (numbers, separated by commas)' : 'Also these bookings (optional; numbers, separated by commas)'}</span>
        <input className="input" value={bookings} onChange={(e) => setBookings(e.target.value)} placeholder="CC-10001, CC-10002" data-testid="pa-bookings" /></label>

      <div className="row pa-tools" style={{ flexWrap: 'wrap', gap: 'var(--s-2)', alignItems: 'end' }}>
        <label className="field" style={{ margin: 0 }}><span className="label">Add on page</span>
          <select className="input" value={addPage} onChange={(e) => setAddPage(Number(e.target.value))} data-testid="pa-add-page">
            {pages.map((_, i) => <option key={i} value={i + 1}>{i + 1}</option>)}</select></label>
        {FIELD_KINDS.map((k) => <button key={k.kind} type="button" className="btn btn--ghost btn--sm" disabled={!pages.length} aria-describedby="why-pa-add" onClick={() => add(k.kind)} data-testid={`pa-add-${k.kind}`}>Add {k.label.toLowerCase()}</button>)}
        <WhyDisabled id="why-pa-add" why={!pages.length ? 'The PDF is still opening' : null} />
        <button type="button" className="btn btn--quiet btn--sm" disabled={!doc || pending} aria-describedby="why-pa-detect" onClick={() => doc && void detect(doc)} data-testid="pa-detect">Find the fields again</button>
        <WhyDisabled id="why-pa-detect" why={!doc ? 'The PDF is still opening' : pending ? 'Saving' : null} />
      </div>

      {cur && (
        <div className="pa-panel stack" data-testid="pa-selected" aria-label={`Selected: ${fieldName(cur)}`} role="group">
          <div className="adm-grid adm-grid--2">
            <label className="field"><span className="label">Kind</span>
              <select className="input" value={cur.kind} onChange={(e) => patch(cur.id, { kind: e.target.value as FieldKind, ...(e.target.value === 'text' ? { source: cur.source ?? 'fixed' } : { source: undefined, value: undefined }) })} data-testid="pa-kind">
                {FIELD_KINDS.map((k) => <option key={k.kind} value={k.kind}>{k.label}</option>)}</select></label>
            <label className="field"><span className="label">Label</span>
              <input className="input" maxLength={80} value={cur.label ?? ''} onChange={(e) => patch(cur.id, { label: e.target.value })} data-testid="pa-label" /></label>
            {cur.kind === 'text' && <label className="field"><span className="label">Filled with</span>
              <select className="input" value={cur.source ?? 'fixed'} onChange={(e) => patch(cur.id, { source: e.target.value as FieldSource })} data-testid="pa-source">
                {SOURCES.map((s) => <option key={s.source} value={s.source}>{s.label}</option>)}</select></label>}
            {cur.kind === 'text' && (cur.source ?? 'fixed') === 'fixed' && <label className="field"><span className="label">The text</span>
              <input className="input" maxLength={200} value={cur.value ?? ''} onChange={(e) => patch(cur.id, { value: e.target.value })} data-testid="pa-value" /></label>}
          </div>
          <p className="adm-actions"><button type="button" className="btn btn--quiet btn--sm" onClick={() => { setFields((xs) => xs.filter((x) => x.id !== cur.id)); setSel(null); }} data-testid="pa-remove">Remove this field</button>
            <button type="button" className="btn btn--ghost btn--sm" onClick={() => setSel(null)}>Done</button></p>
        </div>
      )}

      <div ref={wrap} className="pa-pages stack" onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
        {doc && pages.map((_, i) => (
          <div key={i} className="pa-page" data-testid={`pa-page-${i + 1}`} style={{ width: width || undefined }} onClick={() => setSel(null)}>
            <PageCanvas doc={doc} n={i + 1} width={width} />
            {fields.filter((f) => f.page === i + 1).map((f) => (
              <button key={f.id} type="button" className={`pa-field pa-field--${f.kind}${sel === f.id ? ' is-on' : ''}`} data-testid="pa-field" data-kind={f.kind}
                style={{ left: `${f.x * 100}%`, top: `${f.y * 100}%`, width: `${f.w * 100}%`, height: `${f.h * 100}%` }}
                aria-label={`${fieldName(f)}. Arrow keys move it, Delete removes it.`} aria-pressed={sel === f.id}
                onPointerDown={(e) => down(e, f, 'move')} onClick={(e) => { e.stopPropagation(); setSel(f.id); }} onKeyDown={(e) => key(e, f)}>
                <span className="pa-field__label">{f.label || FIELD_KINDS.find((k) => k.kind === f.kind)?.label}</span>
                <span className="pa-field__size" aria-hidden="true" onPointerDown={(e) => down(e, f, 'size')} />
              </button>))}
            <span className="pa-page__n xs muted">Page {i + 1} of {pages.length}</span>
          </div>))}
      </div>

      <label className="check"><input type="checkbox" role="switch" className="switch" checked={active} onChange={(e) => setActive(e.target.checked)} data-testid="pa-active" />
        <span>Use for bookings: the renter signs it with our rental agreement{saved ? ` (${saved.counts.open} waiting, ${saved.counts.signed} signed so far)` : ''}</span></label>
      <p className="adm-actions">
        <button type="button" className="btn btn--primary" disabled={pending || !!why} aria-busy={pending || undefined} aria-describedby="why-pa-save" onClick={save} data-testid="pa-save">{pending ? 'Saving' : 'Save the fields'}</button>
        <WhyDisabled id="why-pa-save" why={why} />
      </p>
      {msg && <p className={msg.ok ? 'small' : 'error'} role={msg.ok ? 'status' : 'alert'} data-testid="pa-msg">{msg.text}</p>}
    </div>
  );
}
