'use client';
import { useId, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { FieldInput, convert, type Field } from '@/features/admin/Act';
import { saveSupplierQuote } from '@/server/actions/ops-uploads';
import { WhyDisabled } from '@/components/WhyDisabled';
import { fillRead, missing, quoteAccepted, quoteFields, quotePayload, readAnswer, readQuote, startVals, withSupplier, type FormCtx, type Quote, type QuoteRead, type Val, type Vals } from './quote';

// REQ-1340 (7555): one supplier quote, typed or read from a PDF, a photo or pasted text. Plain code reads the text first; the
// vision model is asked only when code finds no price. The person checks the fields and saves; the quote stays unverified until
// it is confirmed in the comparison. The app draws the same form (carmacars-native, clients/claims/SupplierQuoteForm.tsx).
const today = () => new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Toronto' }).format(new Date());

export function SupplierQuoteForm({ ctx, day, quote = null, item = null, email = null }: { ctx: FormCtx; /** today, read by the page: the first picture is the same on the server and in the browser */ day: string; quote?: Quote | null; item?: string | null; email?: { id: string; body: string; from: string; supplier_id: string | null } | null }) {
  const router = useRouter();
  const idp = useId().replace(/:/g, '');
  const first = email ? readQuote(email.body, { today: day, suppliers: ctx.suppliers }) : null;
  const [text, setText] = useState(email?.body ?? '');
  const [vals, setVals] = useState<Vals>(() => {
    const v = startVals(quote, item);
    return first ? fillRead(email?.supplier_id ? withSupplier(v, email.supplier_id, ctx) : v, first, ctx, new Set(email?.supplier_id ? ['supplier_id'] : [])) : v;
  });
  const [asked, setAsked] = useState<string[]>(quote?.asked ?? []);
  const [errs, setErrs] = useState<Record<string, string>>({});
  const [problems, setProblems] = useState<string[]>(first?.problems ?? []);
  const [file, setFile] = useState<File | null>(null);
  const [source, setSource] = useState(email ? 'email' : 'manual');
  const [reading, setReading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const touched = useRef(new Set<string>());
  const rctx = () => ({ today: today(), suppliers: ctx.suppliers });

  const set = (k: string, v: Val) => { touched.current.add(k); setVals((x) => (k === 'supplier_id' ? withSupplier(x, String(v), ctx) : { ...x, [k]: v })); };
  const take = (r: QuoteRead, from: string) => { setVals((x) => fillRead(x, r, ctx, touched.current)); setProblems(r.problems); setSource((s) => (s === 'email' ? s : from)); };

  async function pick(f: File | undefined) {
    if (!f) return;
    setErr(null); setReading(true); setProblems([]);
    try {
      const { askVision, imageJpeg, openPdf, pageJpeg, pdfLines } = await import('@/features/tolls/pdf');
      let image: string;
      let kept: File;
      if (f.type === 'application/pdf' || /\.pdf$/i.test(f.name)) {
        const doc = await openPdf(await f.arrayBuffer());
        const t = await pdfLines(doc, 10);
        setFile(f);
        const words = t.lines.map((l) => l.text).join('\n');
        const r = readQuote(words, rctx());
        if (t.chars >= 80) setText(words.slice(0, 20000));
        // several prices are a table for the person, not something the model reads better
        if (quoteAccepted(r) || r.problems.some((p) => p.startsWith('Several'))) { take(r, 'file'); return; }
        image = await pageJpeg(doc, 1); kept = f;
      } else {
        const { toStandardImage } = await import('@/features/uploads/standard-image');
        const blob = await toStandardImage(f);
        kept = new File([blob], 'quote.jpg', { type: 'image/jpeg' });
        image = (await imageJpeg(blob, 1600)).dataUrl;
      }
      setFile(kept);
      const a = await askVision('quote_read', image);
      if (a.ok) take(readAnswer(a.data, rctx()), 'file'); else { setSource('file'); setProblems([`Not read: ${a.message} Type the details.`]); }
    } catch { setErr('That file could not be opened. Use a PDF, JPEG or PNG.'); } finally { setReading(false); }
  }

  const fields = quoteFields(vals, ctx);
  const empty = missing(vals);
  async function save() {
    const out: Record<string, unknown> = {}; const e: Record<string, string> = {};
    for (const f of fields) { const r = convert(f as Field, vals[f.name] ?? ''); if (r.err) e[f.name] = r.err; else out[f.name] = r.v; }
    setErrs(e); setErr(null);
    if (Object.keys(e).length) { setErr('Check the fields marked above.'); return; }
    setSaving(true);
    const fd = new FormData();
    fd.set('quote', JSON.stringify({ ...quotePayload(out, asked, vals), ...(quote ? { id: quote.id } : { source_text: text || null, ...(email ? { inbound_email_id: email.id } : {}) }) }));
    fd.set('source', source);
    if (file) fd.set('file', file);
    const r = await saveSupplierQuote(fd);
    setSaving(false);
    if (!r.ok) { setErr(r.message); return; }
    router.push('/admin/supplier-quotes' + (vals.item_id === 'new' && !vals.requested ? '?tab=other' : ''));
  }

  return (
    <form className="stack" noValidate onSubmit={(e) => { e.preventDefault(); void save(); }} data-testid="quote-form">
      {!quote && <section className="pt-card adm-card stack" aria-labelledby={`${idp}-r`}>
        <h2 className="d4" id={`${idp}-r`}>Read it from</h2>
        <div className="row"><label className="btn btn--ghost btn--sm">{reading ? 'Reading' : file ? 'Another file' : 'PDF or photo'}
          <input className="vh" type="file" accept="application/pdf,image/*" disabled={reading || saving} data-testid="quote-file" onChange={(e) => { void pick(e.target.files?.[0]); e.target.value = ''; }} /></label>
          {file && <span className="small">{file.name}</span>}</div>
        <div className="field"><label className="label" htmlFor={`${idp}-t`}>Or the text of the email or chat</label>
          <textarea className="input adm-textarea" id={`${idp}-t`} rows={5} maxLength={20000} value={text} onChange={(e) => setText(e.target.value)} data-testid="quote-text" /></div>
        <div className="row"><button className="btn btn--ghost btn--sm" type="button" disabled={!text.trim() || reading} aria-describedby={`why-${idp}-read`} onClick={() => take(readQuote(text, rctx()), 'text')} data-testid="quote-read">Read the text</button>
          <WhyDisabled id={`why-${idp}-read`} why={text.trim() ? null : 'Paste the text first'} /></div>
      </section>}
      <section className="pt-card adm-card stack" aria-labelledby={`${idp}-f`}>
        <h2 className="d4" id={`${idp}-f`}>{quote ? 'Change the quote' : 'Check it, then save'}</h2>
        {problems.length > 0 && <ul className="small adm-late" role="status" data-testid="quote-problems">{problems.map((p) => <li key={p}>{p}</li>)}</ul>}
        <div className="adm-fields">{fields.map((f) => <FieldInput key={f.name} f={f as Field} idp={idp} value={vals[f.name] ?? ''} set={(v) => set(f.name, v)} err={errs[f.name]} />)}</div>
        {empty.length > 0 && <fieldset className="ui-group"><legend className="label">Asked, no answer yet</legend>
          <div className="row">{empty.map(([k, l]) => <label className="check" key={k}><input type="checkbox" checked={asked.includes(k)} onChange={(e) => setAsked((a) => (e.target.checked ? [...a, k] : a.filter((x) => x !== k)))} data-testid={`quote-asked-${k}`} /> <span>{l}</span></label>)}</div>
        </fieldset>}
        {err && <p className="alert alert--error" role="alert"><span>{err}</span></p>}
        <div className="row"><button className="btn btn--primary btn--sm" type="submit" disabled={saving || reading} aria-busy={saving || undefined} data-testid="quote-save">{saving ? 'Saving' : 'Save the quote'}</button></div>
      </section>
    </form>);
}
